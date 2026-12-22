// 🎸 Rig 네이티브 모듈: 자바스크립트(src/tone/live.ts)와 아이폰 Rig 엔진(PTToneEngine)을 잇는 곳
// - NAM·IR 파일은 보관함(src/library, 문서 폴더 Library/)이 갖고 있고, 여기엔 주소만 넘어옴
// - 녹음 파일: 문서 폴더(Documents/ToneRecordings/tone-시각.m4a) → 목표에 연결해서 계속 보관
// - 켜져 있는 동안 0.05초마다 onMeter(입력 크기·너무 큰 소리), 장치가 바뀌면 onRoute
import AVFoundation
import ExpoModulesCore

public class PracticeToneModule: Module {
  private let lock = NSLock()
  private var engine: PTToneEngine?
  private var recordURL: URL?
  private var meterTimer: DispatchSourceTimer?
  private var routeObserver: NSObjectProtocol?

  private static func path(_ uri: String?) -> String? {
    guard let uri, !uri.isEmpty else { return nil }
    if let url = URL(string: uri), url.isFileURL { return url.path }
    // 주소에 띄어쓰기·한글이 그대로 들어 있어서 URL로 못 읽는 경우: file:// 떼고 %글자 풀기
    if uri.hasPrefix("file://") {
      let raw = String(uri.dropFirst("file://".count))
      return raw.removingPercentEncoding ?? raw
    }
    return uri.hasPrefix("/") ? uri : nil
  }

  public func definition() -> ModuleDefinition {
    Name("PracticeTone")

    Events("onMeter", "onRoute")

    /// IR 파일 검사 (보관함에 넣기 전에)
    AsyncFunction("checkIr") { (uri: String) -> [String: Any] in
      guard let p = Self.path(uri) else { return ["ok": false, "reason": "notAudio"] }
      return PTToneEngine.checkIr(path: p)
    }

    /// NAM 파일 검사 (보관함에 넣기 전에)
    AsyncFunction("checkNam") { (uri: String) -> [String: Any] in
      guard let p = Self.path(uri) else { return ["ok": false, "reason": "notNam"] }
      return PTToneEngine.checkNam(path: p)
    }

    /// 지금 연결된 입력·출력 (폰 마이크 / 오디오 인터페이스 / 이어폰 …)
    Function("route") { () -> [String: Any] in
      PTToneEngine.currentRoute()
    }

    /// 입력·출력 켜기 + NAM A·B·IR 불러오기. record가 true면 녹음 파일도 준비 (startRecording으로 바로 시작)
    /// config: { namA?, liteA, namB?, liteB, ir?, params, record }
    AsyncFunction("open") { (config: [String: Any]) -> [String: Any] in
      let namA = config["namA"] as? String, namB = config["namB"] as? String, ir = config["ir"] as? String
      let liteA = (config["liteA"] as? NSNumber)?.boolValue ?? false
      let liteB = (config["liteB"] as? NSNumber)?.boolValue ?? false
      let params = config["params"] as? [String: Any] ?? [:]
      let record = (config["record"] as? NSNumber)?.boolValue ?? false
      self.close(deleteRecording: true)
      var url: URL?
      if record {
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
          .appendingPathComponent("ToneRecordings", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        url = dir.appendingPathComponent("tone-\(Int64(Date().timeIntervalSince1970 * 1000)).m4a")
      }
      let e = try PTToneEngine()
      var result: [String: Any] = [:]
      if let p = Self.path(namA) { result["a"] = e.loadNam(slot: 0, path: p, lite: liteA) }
      if let p = Self.path(namB) { result["b"] = e.loadNam(slot: 1, path: p, lite: liteB) }
      if let p = Self.path(ir) { result["ir"] = e.loadIr(path: p) }
      Self.apply(e, params)
      do {
        try e.start(recordPath: url?.path)
      } catch {
        e.stop()
        if let url { try? FileManager.default.removeItem(at: url) }
        throw error
      }
      self.lock.lock()
      self.engine = e
      self.recordURL = url
      self.lock.unlock()
      DispatchQueue.main.async { self.watch() }
      result["route"] = PTToneEngine.currentRoute()
      return result
    }

    /// 켜져 있는 동안 NAM 슬롯(0 = A, 1 = B) 바꾸기 (uri 없음 = 비우기)
    AsyncFunction("loadNam") { (slot: Int, uri: String?, lite: Bool) -> [String: Any] in
      guard let e = self.current() else { return ["ok": false, "reason": "stopped"] }
      return e.loadNam(slot: slot, path: Self.path(uri), lite: lite)
    }

    AsyncFunction("loadIr") { (uri: String?) -> [String: Any] in
      guard let e = self.current() else { return ["ok": false, "reason": "stopped"] }
      return e.loadIr(path: Self.path(uri))
    }

    /// 게인·NAM 섞기·IR·음량·이어폰 듣기·입력 채널 바꾸기 (바로 반영)
    Function("set") { (params: [String: Any]) in
      if let e = self.current() { Self.apply(e, params) }
    }

    Function("startRecording") {
      if let e = self.current() { e.startRecording() }
    }

    /// 끄기. 녹음 중이었으면 파일 주소와 '소리가 너무 컸는지'를 돌려줌
    AsyncFunction("stop") { () -> [String: Any] in
      let (e, url) = self.take()
      let clipped = e?.stop() ?? false
      var result: [String: Any] = ["clipped": clipped, "interrupted": e?.interrupted ?? false]
      if let url, FileManager.default.fileExists(atPath: url.path) { result["uri"] = url.absoluteString }
      return result
    }

    /// 녹음 취소 (만들던 파일은 지움)
    AsyncFunction("release") {
      self.close(deleteRecording: true)
    }

    OnDestroy {
      self.close(deleteRecording: true)
    }
  }

  private static func apply(_ e: PTToneEngine, _ p: [String: Any]) {
    func num(_ k: String, _ d: Double) -> Double { (p[k] as? NSNumber)?.doubleValue ?? d }
    func flag(_ k: String, _ d: Bool) -> Bool { (p[k] as? NSNumber)?.boolValue ?? d }
    e.set(inputGainDb: num("inputGainDb", 0), namOn: flag("namOn", true), namMix: num("namMix", 0),
          irOn: flag("irOn", true), irMix: num("irMix", 1), levelDb: num("levelDb", 0),
          monitor: flag("monitor", false), channel: Int(num("channel", -2)))
  }

  private func current() -> PTToneEngine? {
    lock.lock()
    defer { lock.unlock() }
    return engine
  }

  private func take() -> (PTToneEngine?, URL?) {
    lock.lock()
    let result = (engine, recordURL)
    engine = nil
    recordURL = nil
    lock.unlock()
    DispatchQueue.main.async { self.unwatch() }
    return result
  }

  private func close(deleteRecording: Bool) {
    let (e, url) = take()
    e?.stop()
    if deleteRecording, let url { try? FileManager.default.removeItem(at: url) }
  }

  /// 화면 스레드: 0.05초마다 입력 크기 → onMeter, 장치가 바뀌면 → onRoute
  private func watch() {
    unwatch()
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now() + .milliseconds(50), repeating: .milliseconds(50))
    timer.setEventHandler { [weak self] in
      guard let self, let e = self.current() else { return }
      self.sendEvent("onMeter", e.takeMeter())
    }
    timer.resume()
    meterTimer = timer
    routeObserver = NotificationCenter.default.addObserver(
      forName: AVAudioSession.routeChangeNotification, object: nil, queue: .main
    ) { [weak self] _ in
      guard let self, self.current() != nil else { return }
      // 엔진이 인터페이스를 고르는 시간을 조금 기다렸다가 알려 줌
      DispatchQueue.main.asyncAfter(deadline: .now() + .milliseconds(300)) {
        self.sendEvent("onRoute", PTToneEngine.currentRoute())
      }
    }
  }

  private func unwatch() {
    meterTimer?.cancel()
    meterTimer = nil
    if let o = routeObserver { NotificationCenter.default.removeObserver(o) }
    routeObserver = nil
  }
}
