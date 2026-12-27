// 🎸 Rig 네이티브 모듈: 자바스크립트(src/tone/live.ts)와 아이폰 Rig 엔진(PTToneEngine)을 잇는 곳
// - NAM·IR 파일은 보관함(src/library, 문서 폴더 Library/)이 갖고 있고, 여기엔 주소만 넘어옴
// - 한 번 켜면(open) 끌 때까지(stop) 계속 소리가 남. 녹음은 켜진 채로 prepareRecording → startRecording → finishRecording
// - 다른 앱을 보는 동안 오래 조용하면 pause, 돌아오면 resume (불러온 것은 그대로)
// - 켜져 있는 동안 화면이 저절로 꺼지지 않게 함. 다른 앱을 보는 동안에도 계속 남 (app.json의 UIBackgroundModes audio)
// - 녹음 파일: 문서 폴더(Documents/ToneRecordings/tone-시각.m4a) → 목표에 연결해서 계속 보관
// - 켜져 있는 동안 0.05초마다 onMeter(입력 크기·너무 큰 소리), 장치가 바뀌면 onRoute
// - 🔌 AUv3: 설치된 효과 목록, 불러오기(엔진이 켜져 있을 때), 효과 화면 띄우기 (노브 설정은 엔진이 파일로 기억)
// - 🎤 튜너는 Rig를 멈추지 않고 엔진이 받은 생소리를 나눠 들음 (tapInput·readInput)
// - 🖥 맥(아이패드 앱을 애플 실리콘 맥에서 돌릴 때): 파일·폴더 고르기, 저장하기 창을 여기서 직접 띄움 (FilePicker.swift)
// - 함수는 모두 이 모듈 전용 줄(queue)에서 차례로: 불러오기가 오래 걸려도 다른 Expo 모듈을 막지 않음
import AudioToolbox
import AVFoundation
import CoreAudioKit  // AUv3 효과 화면 열기(requestViewController)가 여기에 들어 있음
import ExpoModulesCore
import UIKit

public class PracticeToneModule: Module {
  private let lock = NSLock()
  private var engine: PTToneEngine?
  private var recordURL: URL?
  private var meterTimer: DispatchSourceTimer?
  private var meterTick = 0
  private var routeObserver: NSObjectProtocol?
  // 다른 앱을 보는 동안 소리가 끊겼는지 기록 (까닭 찾기용)
  private var awayAt: Date?
  private var awayHeard = 0.0
  private var awayGap = 0.0
  private var lastTick = Date()
  private var awayInfo: [String: Any]?
  private var backTask = UIBackgroundTaskIdentifier.invalid
  /// 화면을 켜 두는 까닭 둘 (화면 스레드에서만 봄)
  private var awakeForRig = false
  private var awakeForTake = false
  /// 맥은 위의 설정만으로는 화면이 꺼질 수 있어서 따로 부탁함
  private var macAwake: NSObjectProtocol?
  private let picker = FilePicker()
  private let queue = DispatchQueue(label: "practice-tone", qos: .userInitiated)
  /// 노래 섞기 전용 줄: 몇 초 걸려도 그동안 Rig를 켜고 끄거나 다시 녹음할 수 있게 따로 둠. 한 번에 하나씩
  private let mixQueue = DispatchQueue(label: "practice-tone-mix", qos: .userInitiated)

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
    }.runOnQueue(queue)

    /// NAM 파일 검사 (보관함에 넣기 전에)
    AsyncFunction("checkNam") { (uri: String) -> [String: Any] in
      guard let p = Self.path(uri) else { return ["ok": false, "reason": "notNam"] }
      return PTToneEngine.checkNam(path: p)
    }.runOnQueue(queue)

    /// 노래로 쓸 수 있는 파일인지 (보관함에 넣기 전에) { ok, reason?: locked(복사 방지) / notSong, detail? }
    AsyncFunction("checkSong") { (uri: String) async -> [String: Any] in
      guard let p = Self.path(uri) else { return ["ok": false, "reason": "notSong", "detail": "bad address"] }
      let asset = AVURLAsset(url: URL(fileURLWithPath: p))
      do {
        let (locked, playable) = try await asset.load(.hasProtectedContent, .isPlayable)
        if locked { return ["ok": false, "reason": "locked"] }
        let tracks = try await asset.loadTracks(withMediaType: .audio)
        if playable && !tracks.isEmpty { return ["ok": true] }
        return ["ok": false, "reason": "notSong", "detail": tracks.isEmpty ? "no audio track" : "not playable"]
      } catch {
        return ["ok": false, "reason": "notSong", "detail": error.localizedDescription]
      }
    }

    /// 🖥 아이패드 앱이 맥에서 돌고 있는지
    Function("onMac") { () -> Bool in
      ProcessInfo.processInfo.isiOSAppOnMac
    }

    /// 🖥 파일 고르기 → [{ name, uri?, problem? }] (취소 = 빈 목록)
    AsyncFunction("pickFiles") { (promise: Promise) in
      guard let top = self.appContext?.utilities?.currentViewController() else { return Self.noScreen(promise) }
      self.picker.open(from: top) { files in
        promise.resolve(files.map { f -> [String: Any] in
          var r: [String: Any] = ["name": f.name]
          if let u = f.url { r["uri"] = u.absoluteString }
          if let why = f.problem { r["problem"] = why }
          return r
        })
      }
    }.runOnQueue(.main)

    /// 🖥 폴더 고르기 → 폴더 주소 (취소 = null)
    AsyncFunction("pickFolder") { (promise: Promise) in
      guard let top = self.appContext?.utilities?.currentViewController() else { return Self.noScreen(promise) }
      self.picker.folder(from: top) { promise.resolve($0?.absoluteString) }
    }.runOnQueue(.main)

    /// 🖥 파일을 어디에 저장할지 고르는 창 → 저장했는지
    AsyncFunction("saveFile") { (uri: String, promise: Promise) in
      guard let top = self.appContext?.utilities?.currentViewController(), let p = Self.path(uri) else { return Self.noScreen(promise) }
      self.picker.save(URL(fileURLWithPath: p), from: top) { promise.resolve($0) }
    }.runOnQueue(.main)

    /// 지금 연결된 입력·출력 (폰 마이크 / 오디오 인터페이스 / 이어폰 …)
    Function("route") { () -> [String: Any] in
      PTToneEngine.currentRoute()
    }

    /// 입력·출력 켜기 + NAM A·B·IR·AUv3 불러오기
    /// config: { namA?, liteA, namB?, liteB, ir?, au?, params }
    AsyncFunction("open") { (config: [String: Any]) -> [String: Any] in
      let namA = config["namA"] as? String, namB = config["namB"] as? String, ir = config["ir"] as? String
      let liteA = (config["liteA"] as? NSNumber)?.boolValue ?? false
      let liteB = (config["liteB"] as? NSNumber)?.boolValue ?? false
      let params = config["params"] as? [String: Any] ?? [:]
      let au = config["au"] as? String
      self.close()
      let e = try PTToneEngine()
      var result: [String: Any] = [:]
      if let p = Self.path(namA) { result["a"] = e.loadNam(slot: 0, path: p, lite: liteA) }
      if let p = Self.path(namB) { result["b"] = e.loadNam(slot: 1, path: p, lite: liteB) }
      if let p = Self.path(ir) { result["ir"] = e.loadIr(path: p) }
      if let au, !au.isEmpty { result["au"] = e.loadAudioUnit(au) }
      Self.apply(e, params)
      do {
        try e.start()
      } catch {
        e.stop()
        throw error
      }
      self.lock.lock()
      self.engine = e
      self.lock.unlock()
      DispatchQueue.main.async { self.watch() }
      result["route"] = PTToneEngine.currentRoute()
      return result
    }.runOnQueue(queue)

    /// 켜져 있는 동안 NAM 슬롯(0 = A, 1 = B) 바꾸기 (uri 없음 = 비우기)
    AsyncFunction("loadNam") { (slot: Int, uri: String?, lite: Bool) -> [String: Any] in
      guard let e = self.current() else { return ["ok": false, "reason": "stopped"] }
      return e.loadNam(slot: slot, path: Self.path(uri), lite: lite)
    }.runOnQueue(queue)

    AsyncFunction("loadIr") { (uri: String?) -> [String: Any] in
      guard let e = self.current() else { return ["ok": false, "reason": "stopped"] }
      return e.loadIr(path: Self.path(uri))
    }.runOnQueue(queue)

    /// 🔌 설치된 AUv3 효과 목록 (애플 기본 효과 빼고)
    AsyncFunction("listAudioUnits") { () -> [[String: Any]] in
      PTToneEngine.audioUnits()
    }.runOnQueue(queue)

    /// 켜져 있는 동안 AUv3 효과 바꾸기 (id 없음 = 비우기). 효과 앱이 뜰 때까지 기다림
    AsyncFunction("loadAu") { (id: String?) -> [String: Any] in
      guard let e = self.current() else { return ["ok": false, "reason": "stopped"] }
      return e.loadAudioUnit(id)
    }.runOnQueue(queue)

    /// 효과 앱의 화면(노브)을 띄움. 닫으면 노브 설정을 기억하고 끝남
    /// { ok, reason?: stopped / none / noView / noScreen }
    AsyncFunction("showAuView") { (promise: Promise) in
      guard let e = self.current(), let au = e.audioUnit else {
        promise.resolve(["ok": false, "reason": self.current() == nil ? "stopped" : "none"] as [String: Any])
        return
      }
      au.requestViewController { vc in
        DispatchQueue.main.async {
          guard let vc else {
            promise.resolve(["ok": false, "reason": "noView"] as [String: Any])
            return
          }
          let shown = self.presentAuView(vc, of: au) {
            self.queue.async { e.saveAudioUnitState() }
            promise.resolve(["ok": true] as [String: Any])
          }
          if !shown { promise.resolve(["ok": false, "reason": "noScreen"] as [String: Any]) }
        }
      }
    }.runOnQueue(.main)

    /// 🎚 내 톤: 효과의 노브 설정을 톤마다 따로 기억·되돌리기·지우기 (Rig가 꺼져 있어도 됨)
    AsyncFunction("keepAuTone") { (id: String, key: String) -> Void in
      PTToneEngine.keepAudioUnit(id, tone: key, engine: self.current())
    }.runOnQueue(queue)

    AsyncFunction("applyAuTone") { (id: String, key: String) -> Void in
      PTToneEngine.useAudioUnit(id, tone: key, engine: self.current())
    }.runOnQueue(queue)

    AsyncFunction("dropAuTone") { (key: String) -> Void in
      PTToneEngine.dropAudioUnit(tone: key)
    }.runOnQueue(queue)

    /// 🎛 기본 이펙터 설정값 개수 (화면 쪽 코드와 맞는지 확인용)
    Function("fxCount") { () -> Int in
      PTToneEngine.fxCount()
    }

    /// 게인·NAM 섞기·IR·이펙터·음량·이어폰 듣기·입력 채널 바꾸기 (바로 반영)
    Function("set") { (params: [String: Any]) in
      if let e = self.current() { Self.apply(e, params) }
    }

    /// 🎤 튜너가 Rig의 생소리를 같이 듣기: 켜고(tapInput) 자주 꺼내 감(readInput = float32 [샘플레이트, 소리…])
    Function("tapInput") { (on: Bool) in
      if let e = self.current() { e.setTap(on) }
    }
    Function("readInput") { () -> Data in
      self.current()?.readTap() ?? Data(count: 4)
    }

    /// 마지막으로 다른 앱을 보고 온 동안의 기록 { away: 나가 있던 초, heard: 소리를 받은 초, gap: 앱이 멈춰 있던 가장 긴 초, problem }
    Function("awayInfo") { () -> [String: Any]? in
      self.lock.lock()
      defer { self.lock.unlock() }
      return self.awayInfo
    }

    /// 앱 버전 (빌드 번호)
    Function("appVersion") { () -> String in
      let info = Bundle.main.infoDictionary
      return "\(info?["CFBundleShortVersionString"] as? String ?? "?") (\(info?["CFBundleVersion"] as? String ?? "?"))"
    }

    OnAppEntersBackground { DispatchQueue.main.async { self.wentAway() } }
    OnAppEntersForeground { DispatchQueue.main.async { self.cameBack() } }

    /// 켜진 채로 녹음 파일 준비 (startRecording으로 바로 시작). dry = 효과를 거치지 않은 소리로
    AsyncFunction("prepareRecording") { (dry: Bool) -> Void in
      guard let e = self.current() else {
        throw NSError(domain: "PracticeTone", code: 5, userInfo: [NSLocalizedDescriptionKey: "stopped"])
      }
      self.finish(e, keep: false)  // 쓰지 않은 준비가 남아 있으면 지움
      let dir = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        .appendingPathComponent("ToneRecordings", isDirectory: true)
      try FileManager.default.createDirectory(at: dir, withIntermediateDirectories: true)
      let url = dir.appendingPathComponent("tone-\(Int64(Date().timeIntervalSince1970 * 1000)).m4a")
      self.setRecordURL(url)
      do {
        try e.prepareRecording(path: url.path, dry: dry)
      } catch {
        self.finish(e, keep: false)
        throw error
      }
    }.runOnQueue(queue)

    Function("startRecording") {
      if let e = self.current() { e.startRecording() }
    }

    /// 녹음 끝 (소리는 계속 남). 파일 주소와 '소리가 너무 컸는지·끊겼는지'를 돌려줌. keep이 false면 파일을 지움
    AsyncFunction("finishRecording") { (keep: Bool) -> [String: Any] in
      self.finish(self.current(), keep: keep)
    }.runOnQueue(queue)

    /// 🎧 녹음에 백킹트랙 섞기 (같은 파일을 바꿔치기함. 실패하면 녹음은 그대로)
    AsyncFunction("mixBacking") { (take: String, songs: [String], parts: [[Double]], gain: Double, endSec: Double) throws -> Void in
      let songPaths = songs.compactMap { Self.path($0) }
      guard let takePath = Self.path(take), songPaths.count == songs.count else {
        throw NSError(domain: "PracticeTone", code: 6, userInfo: [NSLocalizedDescriptionKey: "bad address"])
      }
      let hold = StayAwake("practice-tone-mix")
      defer { hold.end() }
      let why = PTBackingMix.mixTake(takePath, songs: songPaths, parts: parts.map { $0.map { NSNumber(value: $0) } }, gain: gain, endSec: endSec)
      if let why {
        throw NSError(domain: "PracticeTone", code: 6, userInfo: [NSLocalizedDescriptionKey: why])
      }
    }.runOnQueue(mixQueue)

    /// 🎙 녹음하는 동안 화면이 저절로 꺼지지 않게 (꺼지면 폰 녹음기와 노래가 멈춤). Rig가 켜져 있는지와는 따로
    Function("keepAwake") { (on: Bool) in
      DispatchQueue.main.async {
        self.awakeForTake = on
        self.applyAwake()
      }
    }

    /// 잠깐 멈춤 / 다시 이어 감 (다른 앱을 보는 동안 오래 조용할 때). resume은 앱으로 돌아올 때마다 불러서 끊긴 소리도 살림
    AsyncFunction("pause") { () -> Void in
      guard let e = self.current() else { return }
      e.pause()
      self.keepScreenOn(false)
    }.runOnQueue(queue)

    AsyncFunction("resume") { () -> Void in
      guard let e = self.current() else { return }
      self.keepScreenOn(true)
      try e.resume()
    }.runOnQueue(queue)

    /// 끄기 (녹음 중이던 파일은 지움)
    AsyncFunction("stop") {
      self.close()
    }.runOnQueue(queue)

    OnDestroy {
      DispatchQueue.main.async {
        self.awakeForTake = false
        self.applyAwake()
      }
      self.close()
    }
  }

  private static func noScreen(_ promise: Promise) {
    promise.reject("noScreen", "no screen to show the file window")
  }

  private static func apply(_ e: PTToneEngine, _ p: [String: Any]) {
    func num(_ k: String, _ d: Double) -> Double { (p[k] as? NSNumber)?.doubleValue ?? d }
    func flag(_ k: String, _ d: Bool) -> Bool { (p[k] as? NSNumber)?.boolValue ?? d }
    e.set(inputGainDb: num("inputGainDb", 0), namOn: flag("namOn", true), namMix: num("namMix", 0),
          irOn: flag("irOn", true), irMix: num("irMix", 1), levelDb: num("levelDb", 0),
          monitor: flag("monitor", false), channel: Int(num("channel", -2)))
    e.setAudioUnit(on: flag("auOn", true), post: flag("auPost", true))
    e.setFx((p["fx"] as? [Any] ?? []).map { ($0 as? NSNumber) ?? 0 })
  }

  /// 효과 화면을 맨 위 화면에 띄움 (화면 스레드). 아래로 쓸어 닫지 못하게 전체 화면 + '닫기' 단추 → 닫을 때 done
  private func presentAuView(_ vc: UIViewController, of au: AUAudioUnit, done: @escaping () -> Void) -> Bool {
    guard let top = appContext?.utilities?.currentViewController() else { return false }
    let holder = UIViewController()
    holder.view.backgroundColor = .systemBackground
    holder.title = au.audioUnitName ?? "AUv3"
    // 효과가 여러 크기의 화면을 갖고 있으면 지금 화면에 맞는 것을 고르게 함
    let area = top.view.window?.bounds.inset(by: top.view.window?.safeAreaInsets ?? .zero).size ?? top.view.bounds.size
    let config = AUAudioUnitViewConfiguration(width: area.width, height: area.height, hostHasController: false)
    if au.supportedViewConfigurations([config]).contains(0) { au.select(config) }
    holder.addChild(vc)
    vc.view.translatesAutoresizingMaskIntoConstraints = false
    holder.view.addSubview(vc.view)
    let guide = holder.view.safeAreaLayoutGuide
    NSLayoutConstraint.activate([
      vc.view.leadingAnchor.constraint(equalTo: guide.leadingAnchor),
      vc.view.trailingAnchor.constraint(equalTo: guide.trailingAnchor),
      vc.view.topAnchor.constraint(equalTo: guide.topAnchor),
      vc.view.bottomAnchor.constraint(equalTo: guide.bottomAnchor),
    ])
    vc.didMove(toParent: holder)
    let nav = UINavigationController(rootViewController: holder)
    nav.modalPresentationStyle = .fullScreen
    holder.navigationItem.rightBarButtonItem = UIBarButtonItem(
      systemItem: .close,
      primaryAction: UIAction { [weak nav] _ in
        nav?.dismiss(animated: true) {
          vc.willMove(toParent: nil)
          vc.view.removeFromSuperview()
          vc.removeFromParent()
          done()
        }
      })
    top.present(nav, animated: true)
    return true
  }

  private func current() -> PTToneEngine? {
    lock.lock()
    defer { lock.unlock() }
    return engine
  }

  private func setRecordURL(_ url: URL?) {
    lock.lock()
    recordURL = url
    lock.unlock()
  }

  /// 녹음 마무리. keep이면 파일 주소를 돌려주고, 아니면 지움
  @discardableResult
  private func finish(_ e: PTToneEngine?, keep: Bool) -> [String: Any] {
    lock.lock()
    let url = recordURL
    recordURL = nil
    lock.unlock()
    var result: [String: Any] = e?.finishRecording() ?? ["clipped": false, "interrupted": true]
    if let url, FileManager.default.fileExists(atPath: url.path) {
      if keep { result["uri"] = url.absoluteString } else { try? FileManager.default.removeItem(at: url) }
    }
    return result
  }

  private func close() {
    lock.lock()
    let e = engine
    engine = nil
    lock.unlock()
    finish(e, keep: false)
    e?.stop()
    DispatchQueue.main.async { self.unwatch() }
    if e != nil { keepScreenOn(false) }
  }

  private func keepScreenOn(_ on: Bool) {
    DispatchQueue.main.async {
      self.awakeForRig = on
      self.applyAwake()
    }
  }

  /// 화면 스레드에서만: Rig나 녹음 가운데 하나라도 쓰는 중이면 화면을 켜 둠
  private func applyAwake() {
    let on = awakeForRig || awakeForTake
    UIApplication.shared.isIdleTimerDisabled = on
    guard ProcessInfo.processInfo.isiOSAppOnMac else { return }
    if on, macAwake == nil {
      macAwake = ProcessInfo.processInfo.beginActivity(options: [.userInitiated, .idleDisplaySleepDisabled], reason: "playing and recording")
    } else if !on, let a = macAwake {
      ProcessInfo.processInfo.endActivity(a)
      macAwake = nil
    }
  }

  /// 화면 스레드: 0.05초마다 입력 크기 → onMeter, 0.5초마다 멈췄으면 다시 켜기, 장치가 바뀌면 → onRoute
  private func watch() {
    unwatch()
    guard current() != nil else { return }
    awakeForRig = true
    applyAwake()
    let timer = DispatchSource.makeTimerSource(queue: .main)
    timer.schedule(deadline: .now() + .milliseconds(50), repeating: .milliseconds(50))
    timer.setEventHandler { [weak self] in
      guard let self, let e = self.current() else { return }
      self.sendEvent("onMeter", e.takeMeter())
      if self.awayAt != nil {
        self.awayGap = max(self.awayGap, Date().timeIntervalSince(self.lastTick))
        self.lastTick = Date()
      }
      self.meterTick += 1
      if self.meterTick % 10 == 0 { e.keepAlive() }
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

  /// 다른 앱으로 감·화면 잠금 (화면 스레드): 멈춰 있으면 바로 다시 켜고, 그럴 틈을 iOS에 조금 부탁함
  private func wentAway() {
    guard let e = current(), !e.isPaused else { return }
    awayAt = Date()
    lastTick = Date()
    awayGap = 0
    awayHeard = e.heardSeconds
    e.clearProblem()
    endBackTask()
    backTask = UIApplication.shared.beginBackgroundTask(withName: "rig") { [weak self] in self?.endBackTask() }
    e.keepAlive()
    DispatchQueue.main.asyncAfter(deadline: .now() + .seconds(20)) { [weak self] in self?.endBackTask() }
  }

  /// 돌아옴 (화면 스레드): 그동안 소리가 얼마나 났는지 적어 둠
  private func cameBack() {
    endBackTask()
    guard let since = awayAt else { return }
    awayAt = nil
    guard let e = current(), !e.isPaused else { return keepAwayInfo(nil) }  // 일부러 쉰 것은 끊긴 것이 아님
    let now = Date()
    keepAwayInfo([
      "away": now.timeIntervalSince(since),
      "heard": max(0, e.heardSeconds - awayHeard),
      "gap": max(awayGap, now.timeIntervalSince(lastTick)),
      "problem": e.lastProblem,
    ])
  }

  private func keepAwayInfo(_ info: [String: Any]?) {
    lock.lock()
    awayInfo = info
    lock.unlock()
  }

  private func endBackTask() {
    guard backTask != .invalid else { return }
    UIApplication.shared.endBackgroundTask(backTask)
    backTask = .invalid
  }

  private func unwatch() {
    meterTimer?.cancel()
    meterTimer = nil
    if let o = routeObserver { NotificationCenter.default.removeObserver(o) }
    routeObserver = nil
  }
}

/// 다른 앱으로 넘어가도 하던 일을 마칠 때까지 조금 더 깨어 있기 (아이폰이 주는 시간이 끝나면 잠들었다가, 돌아오면 이어서 함)
private final class StayAwake {
  private var id = UIBackgroundTaskIdentifier.invalid

  init(_ name: String) {
    DispatchQueue.main.async {
      self.id = UIApplication.shared.beginBackgroundTask(withName: name) { self.finish() }
    }
  }

  func end() {
    DispatchQueue.main.async { self.finish() }
  }

  private func finish() {
    guard id != .invalid else { return }
    UIApplication.shared.endBackgroundTask(id)
    id = .invalid
  }
}
