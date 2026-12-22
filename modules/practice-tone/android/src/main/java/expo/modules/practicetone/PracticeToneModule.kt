// 🎸 Rig 네이티브 모듈 (안드로이드): 자바스크립트(src/tone/live.ts)와 Rig 엔진(RigEngine)을 잇는 곳
// 아이폰의 PracticeToneModule.swift와 같은 이름·같은 결과. 다른 점: AUv3(다른 앱 효과)는 애플에만 있음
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
import expo.modules.kotlin.exception.CodedException
import expo.modules.kotlin.exception.Exceptions
import expo.modules.kotlin.modules.Module
import expo.modules.kotlin.modules.ModuleDefinition
import expo.modules.kotlin.records.Field
import expo.modules.kotlin.records.Record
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
}

class OpenConfig : Record {
  @Field val namA: String? = null
  @Field val liteA: Boolean = false
  @Field val namB: String? = null
  @Field val liteB: Boolean = false
  @Field val ir: String? = null
  @Field val params: RigParams = RigParams()
  @Field val record: Boolean = false
}

class ToneException(message: String) : CodedException(message)

class PracticeToneModule : Module() {
  private val executor = Executors.newSingleThreadExecutor { Thread(it, "practice-tone") }
  /** 이 모듈 전용 줄: 불러오기가 오래 걸려도 다른 Expo 모듈을 막지 않고, 켜기·끄기가 겹치지 않음 */
  private val queue = CoroutineScope(SupervisorJob() + executor.asCoroutineDispatcher())
  private val main = Handler(Looper.getMainLooper())
  private val devices by lazy { AudioDevices(appContext.reactContext ?: throw Exceptions.ReactContextLost()) }

  @Volatile private var engine: RigEngine? = null
  @Volatile private var params = RigParams()
  /** 폰 마이크 + 폰 스피커면 내 소리 듣기를 막음 (하울링) */
  @Volatile private var loop = false
  @Volatile private var restarting = false
  private var recording: File? = null
  private var picked: Picked? = null
  private var nextTry = 0L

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

    Function("set") { p: RigParams ->
      params = p
      apply()
    }

    // 🔌 AUv3는 애플에만 있음 (화면에서도 이 칸은 안 보임)
    AsyncFunction("listAudioUnits") { emptyList<Map<String, Any>>() }
    AsyncFunction("loadAu") { id: String? ->
      if (id == null) mapOf("ok" to true) else mapOf("ok" to false, "reason" to "failed", "detail" to "not on Android")
    }
    AsyncFunction("showAuView") { mapOf("ok" to false, "reason" to "none") }

    Function("startRecording") { engine?.startRecording() }

    AsyncFunction("stop") {
      val file = recording
      recording = null
      val s = takeEngine()?.stop() ?: RigEngine.Stopped()
      val result = mutableMapOf<String, Any>("clipped" to s.clipped, "interrupted" to s.interrupted)
      if (file != null) {
        if (s.saved && file.exists()) result["uri"] = Uri.fromFile(file).toString() else file.delete()
      }
      result
    }.runOnQueue(queue)

    AsyncFunction("release") { close() }.runOnQueue(queue)

    OnDestroy {
      queue.launch {
        close()
        executor.shutdown()
      }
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
    val file = if (config.record) {
      val dir = File((appContext.reactContext ?: throw Exceptions.ReactContextLost()).filesDir, "ToneRecordings")
      dir.mkdirs()
      File(dir, "tone-${System.currentTimeMillis()}.m4a")
    } else null
    val e = RigEngine()
    val result = mutableMapOf<String, Any>()
    try {
      path(config.namA)?.let { result["a"] = e.loadNam(0, it, config.liteA) }
      path(config.namB)?.let { result["b"] = e.loadNam(1, it, config.liteB) }
      path(config.ir)?.let { result["ir"] = e.loadIr(it) }
      params = config.params
      e.set(params, false)  // 듣기는 어떤 장치로 열렸는지 본 다음에
      val p = devices.pick()
      val why = e.start(file?.path, p)
      if (why.isNotEmpty()) throw ToneException(why)
      picked = p
    } catch (err: Throwable) {
      e.stop()
      file?.delete()
      throw err
    }
    recording = file
    engine = e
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

  private fun takeEngine(): RigEngine? {
    val e = engine
    engine = null
    picked = null
    main.post { unwatch() }
    return e
  }

  /** 끄고, 만들던 녹음 파일은 지움 */
  private fun close() {
    val file = recording
    recording = null
    takeEngine()?.stop()
    file?.delete()
  }

  // ---------- 켜져 있는 동안 (화면 스레드)

  private fun routeNow(): Map<String, Any> {
    val s = engine?.status() ?: RigEngine.Status()
    return devices.route(s.inputId, s.outputId)
  }

  private val tick = object : Runnable {
    override fun run() {
      val e = engine ?: return
      e.meter()?.let { sendEvent("onMeter", it) }
      // 장치가 빠져서 멈췄으면 다시 연결 (안 되면 1초마다 다시)
      if (e.status().dead && !restarting && SystemClock.elapsedRealtime() >= nextTry) reconnect(force = true)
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
        val e = engine ?: return@launch
        val p = devices.pick()
        if (force || p != picked) {
          e.set(params, false)  // 스피커로 바뀌는 순간 삐- 소리가 나지 않게 잠깐 끔
          e.restart(p)
          picked = p
        }
        val route = routeNow()
        loop = AudioDevices.speakerLoop(route)
        apply()
        sendEvent("onRoute", route)
      } finally {
        nextTry = SystemClock.elapsedRealtime() + 1000
        restarting = false
      }
    }
  }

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
