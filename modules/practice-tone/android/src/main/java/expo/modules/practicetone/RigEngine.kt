package expo.modules.practicetone

// C++ 엔진(RigEngine.hpp)을 Kotlin에서 쓰는 껍데기.
// load·start·restart·pause·stop·녹음 준비와 끝은 모듈의 한 줄(queue)에서만, set·meter·startRecording은 아무 스레드에서나
class RigEngine {
  private val lock = Any()
  private var handle = nativeCreate()

  /** 닫힌 뒤에는 아무것도 하지 않음 */
  private inline fun <T> use(closed: T, block: (Long) -> T): T = synchronized(lock) { if (handle == 0L) closed else block(handle) }

  fun loadNam(slot: Int, path: String?, lite: Boolean): Map<String, Any> {
    val r = nativeLoadNam(handle, slot, path?.toByteArray(), lite)
    if (r[0].isNotEmpty()) return mapOf("ok" to false, "reason" to r[0], "detail" to r[1])
    if (path == null) return mapOf("ok" to true)
    return mapOf("ok" to true, "slimmable" to (r[2] == "1"), "halfRate" to (r[3] == "1"), "rateMismatch" to (r[4] == "1"))
  }

  fun loadIr(path: String?): Map<String, Any> {
    val r = nativeLoadIr(handle, path?.toByteArray())
    return if (path == null) mapOf("ok" to true) else irResult(r)
  }

  fun set(p: RigParams, monitor: Boolean) = use(Unit) {
    nativeSet(it, p.inputGainDb, p.namOn, p.namMix, p.irOn, p.irMix, p.levelDb, monitor, p.channel, p.fx.toDoubleArray())
  }

  /** 실패한 이유 (성공이면 빈 글자) */
  fun start(d: Picked): String =
    nativeStart(handle, d.inputId, d.inputChannels, d.outputId, d.unprocessed, d.mono)

  fun restart(d: Picked): Boolean = nativeRestart(handle, d.inputId, d.inputChannels, d.outputId, d.unprocessed, d.mono)

  /** 🔌 다음에 켤 때 한 번, 이 USB 파일로 직접 연결해 봄 (-1 = 안 함) */
  /** 🧪 (시험판) 원래 방식을 여는 일곱 가지 방법 */
  fun setTrial(n: Int, mic: Int) = use(Unit) { nativeTrial(it, n, mic) }

  fun setDirect(fd: Int, descriptors: ByteArray) = use(Unit) { nativeSetDirect(it, fd, descriptors) }

  /** 직접 연결로 켜져 있는지, 안 됐거나 끊긴 까닭 */
  fun direct(): Direct = use(Direct()) {
    val r = nativeDirect(it)
    Direct(r[0] == "1", r[1], r[2].toInt())
  }

  fun pause() = nativePause(handle)

  fun prepareRecording(path: String, dry: Boolean): Boolean = nativePrepareRecording(handle, path.toByteArray(), dry)

  /** 녹음 끝 (소리는 계속 남) */
  fun finishRecording(): Finished {
    val saved = nativeFinishRecording(handle)
    val s = status()
    return Finished(saved, s.clipped, s.interrupted, s.gap, s.overload)
  }

  fun startRecording() = use(Unit) { nativeStartRecording(it) }

  fun meter(): Map<String, Any>? = use(null) {
    val v = nativeMeter(it)
    mapOf("peak" to v[0], "rms" to v[1], "clip" to (v[2] != 0.0), "channel" to v[3].toInt(), "channels" to v[4].toInt(),
      "howl" to (v[5] != 0.0), "other" to v[6].toInt(),
      "load" to v[7], "overload" to (v[7] >= OVERLOAD), "breaks" to v[8].toInt())
  }

  /** 끊기는 까닭 찾기용 한 줄 (영어) */
  fun health(): String = use("") { nativeHealth(it) }

  /** 🎤 튜너가 생소리를 나눠 듣기 */
  fun tap(on: Boolean) = use(Unit) { nativeTap(it, on) }

  fun readTap(): ByteArray = use(ByteArray(4)) { nativeReadTap(it) }

  fun status(): Status = use(Status()) {
    val v = nativeStatus(it)
    Status(v[0] != 0, v[1] != 0, v[2] != 0, v[3], v[4], v[5] != 0, v[6] != 0)
  }

  /** 끄고 정리. 두 번 불러도 됨 */
  fun stop() {
    if (handle == 0L) return
    nativeStop(handle)
    synchronized(lock) {
      nativeDestroy(handle)
      handle = 0L
    }
  }

  data class Direct(val on: Boolean = false, val why: String = "", val channels: Int = 0)

  data class Status(
    val dead: Boolean = false, val interrupted: Boolean = false, val clipped: Boolean = false,
    val inputId: Int = 0, val outputId: Int = 0, val gap: Boolean = false, val overload: Boolean = false,
  )

  /** saved: 재생할 수 있는 녹음 파일이 만들어졌는지, gap: 파일에 빠진 자리가 있는지 (interrupted는 소리가 오래 0이기만 해도 켜짐),
   *  overload: 계산이 벅차서 끊겼을 수 있음 */
  data class Finished(
    val saved: Boolean = false, val clipped: Boolean = false, val interrupted: Boolean = false, val gap: Boolean = false,
    val overload: Boolean = false,
  )

  companion object {
    /** 계산이 이만큼 벅차면 알려 줌 (RigIo.hpp의 LoadMeter::kHeavy, src/tone/rig.ts의 OVERLOAD_CPU와 같음) */
    private const val OVERLOAD = 0.8

    init {
      System.loadLibrary("practice_tone")
    }

    fun checkIr(path: String): Map<String, Any> = irResult(nativeCheckIr(path.toByteArray()))

    fun checkNam(path: String): Map<String, Any> {
      val r = nativeCheckNam(path.toByteArray())
      if (r[0].isNotEmpty()) return mapOf("ok" to false, "reason" to r[0], "detail" to r[1])
      return mapOf("ok" to true, "slimmable" to (r[2] == "1"), "rate" to r[3].toDouble())
    }

    /** 🎧 녹음에 노래 섞기. 잘 되면 빈 글자, 아니면 까닭 */
    fun mixBacking(take: String, songs: List<String>, parts: List<DoubleArray>, gain: Double, endSec: Double, tmpDir: String): String =
      nativeMixBacking(
        take.toByteArray(), songs.map { it.toByteArray() }.toTypedArray(), parts.toTypedArray(), gain, endSec, tmpDir.toByteArray(),
      )

    private fun irResult(r: Array<String>): Map<String, Any> =
      if (r[0].isNotEmpty()) mapOf("ok" to false, "reason" to r[0])
      else mapOf("ok" to true, "ms" to r[1].toInt(), "channels" to r[2].toInt())

    @JvmStatic external fun nativeDefaults(rate: Int, burst: Int)
    @JvmStatic private external fun nativeCheckIr(path: ByteArray): Array<String>
    @JvmStatic private external fun nativeCheckNam(path: ByteArray): Array<String>
    @JvmStatic private external fun nativeCreate(): Long
    @JvmStatic private external fun nativeDestroy(h: Long)
    @JvmStatic private external fun nativeLoadNam(h: Long, slot: Int, path: ByteArray?, lite: Boolean): Array<String>
    @JvmStatic private external fun nativeLoadIr(h: Long, path: ByteArray?): Array<String>
    @JvmStatic private external fun nativeSet(
      h: Long, gain: Double, namOn: Boolean, namMix: Double, irOn: Boolean, irMix: Double, level: Double, monitor: Boolean, channel: Int,
      fx: DoubleArray,
    )
    /** 🎛 기본 이펙터 설정값 개수 (화면 쪽 코드와 맞는지 확인용) */
    @JvmStatic external fun nativeFxCount(): Int
    @JvmStatic private external fun nativeStart(h: Long, inId: Int, inCh: Int, outId: Int, unprocessed: Boolean, mono: Boolean): String
    @JvmStatic private external fun nativeRestart(h: Long, inId: Int, inCh: Int, outId: Int, unprocessed: Boolean, mono: Boolean): Boolean
    @JvmStatic private external fun nativeStartRecording(h: Long)
    @JvmStatic private external fun nativeSetDirect(h: Long, fd: Int, descriptors: ByteArray)
    @JvmStatic private external fun nativeTrial(h: Long, n: Int, mic: Int)
    @JvmStatic private external fun nativeDirect(h: Long): Array<String>
    @JvmStatic private external fun nativePause(h: Long)
    @JvmStatic private external fun nativePrepareRecording(h: Long, path: ByteArray, dry: Boolean): Boolean
    @JvmStatic private external fun nativeFinishRecording(h: Long): Boolean
    @JvmStatic private external fun nativeStop(h: Long)
    @JvmStatic private external fun nativeMixBacking(
      take: ByteArray, songs: Array<ByteArray>, parts: Array<DoubleArray>, gain: Double, endSec: Double, tmpDir: ByteArray,
    ): String
    // 🎵 노래·메트로놈을 직접 연결로 (PlayerRoute.kt)
    @JvmStatic external fun nativePlayerOpen(rate: Int, format: Int, channels: Int): Int
    @JvmStatic external fun nativePlayerWrite(slot: Int, buffer: java.nio.ByteBuffer, from: Int, bytes: Int): Int
    @JvmStatic external fun nativePlayerSet(slot: Int, playing: Boolean, volume: Float)
    @JvmStatic external fun nativePlayerEnd(slot: Int)
    @JvmStatic external fun nativePlayerPositionUs(slot: Int): Long
    @JvmStatic external fun nativePlayerClose(slot: Int)
    @JvmStatic private external fun nativeTap(h: Long, on: Boolean)
    @JvmStatic private external fun nativeReadTap(h: Long): ByteArray
    @JvmStatic private external fun nativeMeter(h: Long): DoubleArray
    @JvmStatic private external fun nativeHealth(h: Long): String
    @JvmStatic private external fun nativeStatus(h: Long): IntArray
  }
}
