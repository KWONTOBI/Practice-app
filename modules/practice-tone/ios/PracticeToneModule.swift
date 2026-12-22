// 🎛 톤 네이티브 모듈: 자바스크립트(src/tone/live.ts)와 아이폰 톤 엔진(PTToneEngine)을 잇는 곳
// - IR 파일: 앱 전용 폴더(Application Support/PracticeTone/ir.wav)에 하나만 보관
// - 녹음 파일: 문서 폴더(Documents/ToneRecordings/tone-시각.m4a) → 목표에 연결해서 계속 보관
import AVFoundation
import ExpoModulesCore

public class PracticeToneModule: Module {
  private let lock = NSLock()
  private var engine: PTToneEngine?
  private var recordURL: URL?
  private var clipTimer: DispatchSourceTimer?

  private static var folder: URL {
    FileManager.default.urls(for: .applicationSupportDirectory, in: .userDomainMask)[0]
      .appendingPathComponent("PracticeTone", isDirectory: true)
  }
  private static var irURL: URL { folder.appendingPathComponent("ir.wav") }

  public func definition() -> ModuleDefinition {
    Name("PracticeTone")

    Events("onClip")

    /// 고른 IR 파일을 검사하고, 괜찮으면 보관 (이전 IR은 바뀜)
    AsyncFunction("saveIr") { (uri: String) -> [String: Any] in
      guard let src = URL(string: uri), src.isFileURL else { return ["ok": false, "reason": "notAudio"] }
      let check = PTToneEngine.checkIr(path: src.path)
      guard (check["ok"] as? Bool) == true else { return check }
      let fm = FileManager.default
      try fm.createDirectory(at: Self.folder, withIntermediateDirectories: true)
      if fm.fileExists(atPath: Self.irURL.path) { try fm.removeItem(at: Self.irURL) }
      try fm.copyItem(at: src, to: Self.irURL)
      return check
    }

    AsyncFunction("clearIr") {
      _ = try? FileManager.default.removeItem(at: Self.irURL)
    }

    /// 마이크·이어폰 켜기. record가 true면 녹음 파일도 준비 (startRecording으로 바로 시작)
    AsyncFunction("open") { (mix: Double, levelDb: Double, monitor: Bool, record: Bool) in
      self.close(deleteRecording: true)
      guard FileManager.default.fileExists(atPath: Self.irURL.path) else {
        throw Exception(name: "NoIr", description: "IR 파일이 없어요")
      }
      var url: URL?
      if record {
        let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
          .appendingPathComponent("ToneRecordings", isDirectory: true)
        try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
        url = dir.appendingPathComponent("tone-\(Int64(Date().timeIntervalSince1970 * 1000)).m4a")
      }
      let e = try PTToneEngine(irPath: Self.irURL.path, recordPath: url?.path)
      e.set(mix: mix, levelDb: levelDb, monitor: monitor)
      do {
        try e.start()
      } catch {
        e.stop()
        if let url { try? FileManager.default.removeItem(at: url) }
        throw error
      }
      self.lock.lock()
      self.engine = e
      self.recordURL = url
      self.lock.unlock()
      self.watchClip()
    }.runOnQueue(.main)

    /// 섞는 양·음량·이어폰 듣기 바꾸기 (바로 반영)
    Function("set") { (mix: Double, levelDb: Double, monitor: Bool) in
      if let e = self.current() { e.set(mix: mix, levelDb: levelDb, monitor: monitor) }
    }

    Function("startRecording") {
      if let e = self.current() { e.startRecording() }
    }

    /// 끄기. 녹음 중이었으면 파일 주소와 '소리가 너무 컸는지'를 돌려줌
    AsyncFunction("stop") { () -> [String: Any] in
      let (e, url) = self.take()
      let clipped = e?.stop() ?? false
      var result: [String: Any] = ["clipped": clipped]
      if let url, FileManager.default.fileExists(atPath: url.path) { result["uri"] = url.absoluteString }
      return result
    }.runOnQueue(.main)

    /// 녹음 취소 (만들던 파일은 지움)
    AsyncFunction("release") {
      self.close(deleteRecording: true)
    }.runOnQueue(.main)

    OnDestroy {
      self.close(deleteRecording: true)
    }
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
    clipTimer?.cancel()
    clipTimer = nil
    return result
  }

  private func close(deleteRecording: Bool) {
    let (e, url) = take()
    e?.stop()
    if deleteRecording, let url { try? FileManager.default.removeItem(at: url) }
  }

  /// 0.05초마다 '소리가 너무 컸는지' 확인 → 화면에 경고 (소리는 안 바꿈)
  private func watchClip() {
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now() + .milliseconds(50), repeating: .milliseconds(50))
    timer.setEventHandler { [weak self] in
      guard let self, self.current()?.takeClip() == true else { return }
      self.sendEvent("onClip", [:])
    }
    timer.resume()
    clipTimer = timer
  }
}
