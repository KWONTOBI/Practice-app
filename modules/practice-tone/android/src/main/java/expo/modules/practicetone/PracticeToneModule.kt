// 🎸 Rig 네이티브 모듈 (안드로이드): 자바스크립트(src/tone/live.ts)와 Rig 엔진(RigEngine)을 잇는 곳
// 아이폰의 PracticeToneModule.swift와 같은 이름·같은 결과. 다른 점: AUv3(다른 앱 효과)는 애플에만 있음
// - 한 번 켜면(open) 끌 때까지(stop) 계속 소리가 남. 녹음은 켜진 채로 prepareRecording → startRecording → finishRecording
// - 켜져 있는 동안 화면이 저절로 꺼지지 않게 하고, 알림(RigService)을 띄워서 다른 앱을 보는 동안에도 소리가 나게 함
// - 녹음 파일: 앱 문서 폴더(files/ToneRecordings/tone-시각.m4a)
// - 켜져 있는 동안 0.05초마다 onMeter, 장치가 바뀌면 다시 연결하고 onRoute
package expo.modules.practicetone

import android.media.AudioDeviceCallback
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.view.WindowManager
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
import expo.modules.kotlin.sharedobjects.SharedRef
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.asCoroutineDispatcher
import kotlinx.coroutines.launch
import java.io.File
import java.util.concurrent.Executors

class RigParams : Record {
  @Field val inputGainDb: Double = 0.0
  @Field val namOn: Boolean = true
  @Field val namMix: Double = 0.0
  @Field val irOn: Boolean = true
  @Field val irMix: Double = 1.0
  @Field val levelDb: Double = 0.0
  @Field val monitor: Boolean = false
  @Field val channel: Int = -2
  /** 🎛 기본 이펙터 (값 순서는 FxDsp.hpp의 FxParam) */
  @Field val fx: List<Double> = emptyList()
}

class OpenConfig : Record {
  @Field val namA: String? = null
  @Field val liteA: Boolean = false
  @Field val namB: String? = null
  @Field val liteB: Boolean = false
  @Field val ir: String? = null
  @Field val notice: String? = null
  @Field val params: RigParams = RigParams()
}

class ToneException(message: String) : CodedException(message)

class PracticeToneModule : Module() {
  private val executor = Executors.newSingleThreadExecutor { Thread(it, "practice-tone") }
  /** 이 모듈 전용 줄: 불러오기가 오래 걸려도 다른 Expo 모듈을 막지 않고, 켜기·끄기가 겹치지 않음 */
  private val queue = CoroutineScope(SupervisorJob() + executor.asCoroutineDispatcher())
  /** 노래 섞기 전용 줄: 몇 초 걸려도 그동안 Rig를 켜고 끄거나 다시 녹음할 수 있게 따로 둠. 한 번에 하나씩 */
  private val mixer = Executors.newSingleThreadExecutor { Thread(it, "practice-tone-mix") }
  private val mixQueue = CoroutineScope(SupervisorJob() + mixer.asCoroutineDispatcher())
  private val main = Handler(Looper.getMainLooper())
  private val devices by lazy { AudioDevices(appContext.reactContext ?: throw Exceptions.ReactContextLost()) }

  /** 🔌 USB 직접 연결 (시험 중, 처음엔 꺼짐) */
  private val linkLater = lazy { UsbLink(appContext.reactContext ?: throw Exceptions.ReactContextLost()) { reconnect(force = true) } }
  private val link by linkLater

  @Volatile private var engine: RigEngine? = null
  @Volatile private var params = RigParams()
  /** 폰 마이크 + 폰 스피커면 내 소리 듣기를 막음 (하울링) */
  @Volatile private var loop = false
  @Volatile private var restarting = false
  /** 튜너를 쓰는 중이거나, 다른 앱을 보는 동안 오래 조용해서 쉬는 중 */
  @Volatile private var paused = false
  /** 화면을 켜 두는 까닭 둘 (화면 스레드에서만 봄) */
  private var awakeForRig = false
  private var awakeForTake = false
  private var recording: File? = null
  private var picked: Picked? = null
  private var nextTry = 0L
  /** 안드로이드의 원래 방식으로 입출력이 열려 있는지 (queue에서만) */
  private var plain = false
  /** 까닭 찾기용: 직접 연결을 켜기 바로 전 안드로이드의 장치 번호 */
  @Volatile private var before = ""
  /** 시험판은 1부터: 앱을 열면 Rig가 저절로 켜지는데, 말썽일지 모르는 4가 먼저 열리면 다음 것들도 이상하게 들릴 수 있음 */
  private var trial = 1
  @Volatile private var rates = ""

  override fun definition() = ModuleDefinition {
    Name("PracticeTone")

    Events("onMeter", "onRoute")

    AsyncFunction("checkIr") { uri: String ->
      path(uri)?.let { RigEngine.checkIr(it) } ?: mapOf("ok" to false, "reason" to "notAudio")
    }.runOnQueue(queue)

    AsyncFunction("checkNam") { uri: String ->
      path(uri)?.let { RigEngine.checkNam(it) } ?: mapOf("ok" to false, "reason" to "notNam")
    }.runOnQueue(queue)

    Function("route") { routeNow() }

    AsyncFunction("open") { config: OpenConfig -> open(config) }.runOnQueue(queue)

    AsyncFunction("loadNam") { slot: Int, uri: String?, lite: Boolean ->
      engine?.loadNam(slot, path(uri), lite) ?: STOPPED
    }.runOnQueue(queue)

    AsyncFunction("loadIr") { uri: String? ->
      engine?.loadIr(path(uri)) ?: STOPPED
    }.runOnQueue(queue)

    Function("fxCount") { RigEngine.nativeFxCount() }

    Function("set") { p: RigParams ->
      params = p
      apply()
    }

    // 🎤 튜너가 Rig의 생소리를 같이 듣기: 켜고(tapInput) 자주 꺼내 감(readInput = float32 [샘플레이트, 소리…])
    Function("tapInput") { on: Boolean -> engine?.tap(on) }
    Function("readInput") { engine?.readTap() ?: ByteArray(4) }

    /** 앱 버전 (빌드 번호) */
    Function("appVersion") {
      val c = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val p = c.packageManager.getPackageInfo(c.packageName, 0)
      @Suppress("DEPRECATION")
      "${p.versionName} (${p.versionCode})"
    }

    // 🔌 AUv3는 애플에만 있음 (화면에서도 이 칸은 안 보임)
    AsyncFunction("listAudioUnits") { emptyList<Map<String, Any>>() }
    AsyncFunction("loadAu") { id: String? ->
      if (id == null) mapOf("ok" to true) else mapOf("ok" to false, "reason" to "failed", "detail" to "not on Android")
    }
    AsyncFunction("showAuView") { mapOf("ok" to false, "reason" to "none") }

    /** 끊기는 까닭 찾기용 한 줄 (영어). 꺼져 있으면 빈 글자 */
    Function("health") { engine?.health()?.takeIf { it.isNotEmpty() }?.plus(if (link.live) "" else devices.usbInput() + ", out now ${devices.outputRate()}$rates" + devices.volumeText() + (if (before.isEmpty()) "" else ", was $before")) ?: "" }

    // 🔌 USB 직접 연결 (시험 중)
    Function("usbDirect") {
      if (!link.supported) null
      else devices.volume().let { v -> link.view() + mapOf("volume" to v.now, "volumeMax" to v.max, "quiet" to (!link.live && v.quiet)) }
    }
    AsyncFunction("setUsbDirect") { on: Boolean ->
      link.switchTo(on)
      if (engine != null && !paused) reopen(force = true)
    }.runOnQueue(queue)

    // 🧪 (시험판) 원래 방식의 어느 부분이 말썽인지 가려 보기. 앱을 껐다 켜면 1로. ⚠️ 정식으로 낼 때는 지우거나 4로
    AsyncFunction("trial") { n: Int ->
      trial = n
      engine?.setTrial(n, devices.builtInMic())
      if (engine != null && !paused) {
        reopen(force = true)
        Thread.sleep(300)
        rates += " $n:${devices.outputRate()}"
      }
    }.runOnQueue(queue)

    // 🎵 expo-audio 재생기(노래·메트로놈…)를 알려 줌 → 직접 연결 중에는 그 소리도 인터페이스로 나가게 (PlayerRoute.kt)
    Function("attachPlayer") { player: SharedRef<*> ->
      PlayerRoute.attach(appContext.reactContext ?: throw Exceptions.ReactContextLost(), player.ref)
    }

    Function("startRecording") { engine?.startRecording() }

    AsyncFunction("prepareRecording") { dry: Boolean ->
      val e = engine ?: throw ToneException("stopped")
      finish(keep = false)  // 쓰지 않은 준비가 남아 있으면 지움
      val dir = File((appContext.reactContext ?: throw Exceptions.ReactContextLost()).filesDir, "ToneRecordings")
      dir.mkdirs()
      val file = File(dir, "tone-${System.currentTimeMillis()}.m4a")
      if (!e.prepareRecording(file.path, dry)) {
        file.delete()
        throw ToneException("cannot create recording file")
      }
      recording = file
    }.runOnQueue(queue)

    AsyncFunction("finishRecording") { keep: Boolean -> finish(keep) }.runOnQueue(queue)

    // 🎧 녹음에 백킹트랙 섞기 (같은 파일을 바꿔치기함. 실패하면 녹음은 그대로)
    AsyncFunction("mixBacking") { take: String, songs: List<String>, parts: List<List<Double>>, gain: Double, endSec: Double ->
      val context = appContext.reactContext ?: throw Exceptions.ReactContextLost()
      val takePath = path(take) ?: throw ToneException("bad address")
      val songPaths = songs.map { path(it) ?: throw ToneException("bad address") }
      val why = RigEngine.mixBacking(takePath, songPaths, parts.map { it.toDoubleArray() }, gain, endSec, context.cacheDir.path)
      if (why.isNotEmpty()) throw ToneException(why)
    }.runOnQueue(mixQueue)

    // 🎙 녹음하는 동안 화면이 저절로 꺼지지 않게 (꺼지면 폰 녹음기와 노래가 멈춤). Rig가 켜져 있는지와는 따로
    Function("keepAwake") { on: Boolean ->
      main.post {
        awakeForTake = on
        applyAwake()
      }
      Unit
    }

    AsyncFunction("pause") {
      paused = true
      engine?.pause()
      plain = false
      link.release()
      playersBackLater()
      keepScreenOn(false)
    }.runOnQueue(queue)

    AsyncFunction("resume") {
      if (paused) {
        paused = false
        if (engine != null) {
          keepScreenOn(true)
          reopen(force = true)
        }
      }
    }.runOnQueue(queue)

    AsyncFunction("stop") { close() }.runOnQueue(queue)

    OnDestroy {
      main.post {
        awakeForTake = false
        applyAwake()
      }
      queue.launch {
        close()
        if (linkLater.isInitialized()) link.destroy()
        executor.shutdown()
      }
      mixer.shutdown()  // 섞던 것은 마저 하고 끝남
    }
  }

  // ---------- 켜기·끄기 (모두 queue에서)

  private fun open(config: OpenConfig): Map<String, Any> {
    close()
    val m = devices.manager
    RigEngine.nativeDefaults(
      m.getProperty(AudioManager.PROPERTY_OUTPUT_SAMPLE_RATE)?.toIntOrNull() ?: 0,
      m.getProperty(AudioManager.PROPERTY_OUTPUT_FRAMES_PER_BUFFER)?.toIntOrNull() ?: 0,
    )
    val e = RigEngine()
    e.setTrial(trial, devices.builtInMic())
    val result = mutableMapOf<String, Any>()
    try {
      path(config.namA)?.let { result["a"] = e.loadNam(0, it, config.liteA) }
      path(config.namB)?.let { result["b"] = e.loadNam(1, it, config.liteB) }
      path(config.ir)?.let { result["ir"] = e.loadIr(it) }
      params = config.params
      e.set(params, false)  // 듣기는 어떤 장치로 열렸는지 본 다음에
      var p = devices.pick()
      link.offer(e)
      if (link.ready) makeRoom(e)
      var why = e.start(p)
      if (!link.settle(e) && why.isNotEmpty()) {  // 인터페이스를 돌려받은 안드로이드가 번호를 새로 매겼을 수 있음
        p = devices.pick()
        why = e.start(p)
      }
      if (why.isNotEmpty()) throw ToneException(why)
      picked = p
      plain = !link.live
      PlayerRoute.use(link.live)
    } catch (err: Throwable) {
      e.stop()
      link.release()
      playersBackLater()
      throw err
    }
    paused = false
    engine = e
    keepScreenOn(true)
    RigService.onQuit = { queue.launch { close() } }
    appContext.reactContext?.let { RigService.start(it, config.notice ?: "") }
    val route = routeNow()
    loop = AudioDevices.speakerLoop(route)
    apply()
    main.post { watch() }
    result["route"] = route
    return result
  }

  private fun apply() {
    val p = params
    engine?.set(p, p.monitor && !loop)
  }

  /** 녹음 마무리 (소리는 계속 남). keep이면 파일 주소를 돌려주고, 아니면 지움 */
  private fun finish(keep: Boolean): Map<String, Any> {
    val file = recording
    recording = null
    val s = engine?.finishRecording() ?: RigEngine.Finished(interrupted = true, gap = true)
    val result = mutableMapOf<String, Any>("clipped" to s.clipped, "interrupted" to s.interrupted, "gap" to s.gap, "overload" to s.overload)
    if (file != null) {
      if (keep && s.saved && file.exists()) result["uri"] = Uri.fromFile(file).toString() else file.delete()
    }
    return result
  }

  /** 끄고, 만들던 녹음 파일은 지움 */
  private fun close() {
    finish(keep = false)
    val e = engine ?: return
    engine = null
    picked = null
    main.post { unwatch() }
    keepScreenOn(false)
    e.stop()
    plain = false
    link.release()
    playersBackLater()
    RigService.onQuit = null
    appContext.reactContext?.let { RigService.stop(it) }
  }

  private fun keepScreenOn(on: Boolean) = main.post {
    awakeForRig = on
    applyAwake()
  }

  /** 화면 스레드에서만: Rig나 녹음 가운데 하나라도 쓰는 중이면 화면을 켜 둠 */
  private fun applyAwake() {
    val window = appContext.currentActivity?.window ?: return
    if (awakeForRig || awakeForTake) window.addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
    else window.clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON)
  }

  // ---------- 켜져 있는 동안 (화면 스레드)

  private fun routeNow(): Map<String, Any> {
    val s = engine?.status() ?: RigEngine.Status()
    // 직접 연결 중에는 안드로이드가 이 인터페이스를 모를 수 있음 → 우리가 아는 이름으로
    if (link.live) {
      val name = link.name
      return mapOf(
        "input" to mapOf("type" to "usb", "name" to name, "channels" to link.channels),
        "output" to mapOf("type" to "usb", "name" to name),
      )
    }
    return devices.route(s.inputId, s.outputId)
  }

  private val tick = object : Runnable {
    override fun run() {
      val e = engine ?: return
      e.meter()?.let { sendEvent("onMeter", it) }
      // 장치가 빠져서 멈췄으면 다시 연결 (안 되면 1초마다 다시)
      if (e.status().dead && !paused && !restarting && SystemClock.elapsedRealtime() >= nextTry) reconnect(force = true)
      main.postDelayed(this, 50)
    }
  }

  private val changed = Runnable { reconnect(force = false) }

  private val callback = object : AudioDeviceCallback() {
    override fun onAudioDevicesAdded(added: Array<out AudioDeviceInfo>) = later()
    override fun onAudioDevicesRemoved(removed: Array<out AudioDeviceInfo>) = later()
    // 장치 하나를 꽂아도 알림이 여러 번 옴 → 조금 기다렸다가 한 번만
    private fun later() {
      main.removeCallbacks(changed)
      main.postDelayed(changed, 300)
    }
  }

  /** 쓰던 장치가 바뀌었으면(또는 멈췄으면) 입출력을 다시 열고 화면에 알림 */
  private fun reconnect(force: Boolean) {
    restarting = true
    queue.launch {
      try {
        if (!paused) reopen(force)
      } finally {
        nextTry = SystemClock.elapsedRealtime() + 1000
        restarting = false
      }
    }
  }

  /** queue에서만 */
  private fun reopen(force: Boolean) {
    val e = engine ?: return
    var p = devices.pick()
    // 직접 연결로 잘 나는 중이면, 안드로이드 쪽 장치 목록이 바뀌어도 그대로 둠
    if (force || (p != picked && !(link.live && !e.status().dead))) {
      e.set(params, false)  // 스피커로 바뀌는 순간 삐- 소리가 나지 않게 잠깐 끔
      val was = link.live
      link.offer(e)
      if (link.ready && !was) makeRoom(e)
      if (was && !link.ready && link.present) p = giveBack(e)
      e.restart(p)
      link.settle(e)
      picked = p
      plain = !link.live
      PlayerRoute.use(link.live)
    }
    val route = routeNow()
    loop = AudioDevices.speakerLoop(route)
    apply()
    sendEvent("onRoute", route)
  }

  /**
   * 직접 연결을 켜기 바로 전: 노래·메트로놈을 우리 엔진 쪽으로 옮기고, 이 인터페이스로 내던 소리를 안드로이드가 스스로 닫을 때까지 기다림.
   * 안드로이드는 조용해지고 몇 초 뒤에 닫음. 열려 있는 채로 가져가면, 돌려준 뒤에 폰을 껐다 켤 때까지 모든 앱의 소리가 안 날 수 있음.
   * 방금 끝난 소리는 우리가 알 길이 없어서(안드로이드는 '조용함'이라고 답함) 늘 기다림
   */
  private fun makeRoom(e: RigEngine) {
    PlayerRoute.use(true)
    before = devices.places()
    if (plain) e.pause()
    plain = false
    Thread.sleep(QUIET_MS)
  }

  /**
   * 직접 연결을 끔: 엔진을 멈춰 인터페이스를 돌려주고 USB 파일까지 닫은 다음, 안드로이드가 입력·출력을 다 찾을 때까지 기다렸다가 새로 고름.
   * (예전에는 돌려주기 전에 고른 장치로 0.4초 만에 다시 열어서, 입력만 돌아오고 소리는 안 나기도 했음)
   */
  private fun giveBack(e: RigEngine): Picked {
    e.pause()
    link.letGo()
    Thread.sleep(BACK_MS)
    val until = SystemClock.elapsedRealtime() + 2500
    while (!devices.usbReady() && link.present && SystemClock.elapsedRealtime() < until) Thread.sleep(100)
    main.removeCallbacks(changed)
    main.postDelayed(changed, 3000)  // 그보다 더 늦게 돌아오는 폰도 있을 수 있어서 한 번 더 봄
    return devices.pick()
  }

  /** 직접 연결이 끝남: 돌려받은 인터페이스를 안드로이드가 준비할 시간을 준 뒤에 노래·메트로놈을 원래 길로 */
  private fun playersBackLater() = main.postDelayed({ if (!link.live) PlayerRoute.use(false) }, BACK_MS)

  private fun watch() {
    unwatch()
    if (engine == null) return
    main.postDelayed(tick, 50)
    devices.manager.registerAudioDeviceCallback(callback, main)
  }

  private fun unwatch() {
    main.removeCallbacks(tick)
    main.removeCallbacks(changed)
    devices.manager.unregisterAudioDeviceCallback(callback)
  }

  companion object {
    /** 안드로이드가 조용한 소리 길을 닫는 시간(보통 3초)보다 조금 길게. 갤럭시 A17에서는 8초로 해도 끈 뒤 소리가 안 돌아왔음 */
    private const val QUIET_MS = 3500L
    private const val BACK_MS = 1000L
    private val STOPPED = mapOf("ok" to false, "reason" to "stopped")

    /** file:// 주소 → 파일 경로. 띄어쓰기·한글·%가 그대로 든 주소도 */
    private fun path(uri: String?): String? {
      if (uri.isNullOrEmpty()) return null
      if (uri.startsWith("/")) return uri
      if (!uri.startsWith("file://")) return null
      val raw = uri.removePrefix("file://")
      val decoded = Uri.decode(raw)
      return if (!File(decoded).exists() && File(raw).exists()) raw else decoded
    }
  }
}
