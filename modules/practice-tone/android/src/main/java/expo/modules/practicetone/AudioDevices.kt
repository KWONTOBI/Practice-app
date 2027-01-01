package expo.modules.practicetone

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Build
import kotlin.math.roundToInt

/** 엔진에 넘길 장치. 번호 0 = 기기가 알아서 (폰 마이크·유선·블루투스) */
data class Picked(
  val inputId: Int, val inputChannels: Int, val outputId: Int, val unprocessed: Boolean,
  /** 채널 하나로 열어도 된다고 장치가 알려 줬는지 */
  val mono: Boolean,
  /** 고른 장치가 바뀌었는지 비교하는 용도 */
  val inputKey: Int, val outputKey: Int,
)

/** 연결된 소리 장치 살피기: 오디오 인터페이스(USB)가 있으면 그것을 먼저 (아이폰과 같은 규칙) */
class AudioDevices(context: Context) {
  val manager = context.getSystemService(Context.AUDIO_SERVICE) as AudioManager

  private fun inputs() = manager.getDevices(AudioManager.GET_DEVICES_INPUTS).toList()
  private fun outputs() = manager.getDevices(AudioManager.GET_DEVICES_OUTPUTS).toList()

  private fun first(list: List<AudioDeviceInfo>, vararg types: String): AudioDeviceInfo? =
    types.firstNotNullOfOrNull { t -> list.firstOrNull { portType(it) == t } }

  // 블루투스 이어폰의 마이크는 쓰지 않음 (소리가 늦고 전화 음질이라서. 아이폰과 같음)
  private fun input() = first(inputs(), "usb", "wired", "builtIn")
  private fun output() = first(outputs(), "usb", "wired", "bluetooth", "builtIn", "receiver")

  fun pick(): Picked {
    val i = input()
    val o = output()
    val inUsb = i != null && portType(i) == "usb"
    // 채널 수를 안 알려 주는 인터페이스도 있음 → 2개로 열어 봄. 안드로이드 녹음은 보통 8채널까지
    val channels = if (inUsb) ((i?.channelCounts?.maxOrNull() ?: 2).coerceIn(1, 8)) else 1
    return Picked(
      inputId = if (inUsb) i?.id ?: 0 else 0,
      inputChannels = channels,
      outputId = if (o != null && portType(o) == "usb") o.id else 0,
      unprocessed = manager.getProperty(AudioManager.PROPERTY_SUPPORT_AUDIO_SOURCE_UNPROCESSED) == "true",
      mono = !inUsb || i?.channelCounts?.contains(1) == true,
      inputKey = i?.id ?: 0, outputKey = o?.id ?: 0,
    )
  }

  /** 안드로이드가 오디오 인터페이스의 입력과 출력을 둘 다 찾았는지 */
  fun usbReady() = inputs().any { portType(it) == "usb" } && outputs().any { portType(it) == "usb" }

  /** 화면에 보여 줄 입력·출력. 엔진이 켜져 있으면 실제로 열린 장치 번호로 */
  fun route(inputId: Int = 0, outputId: Int = 0): Map<String, Any> {
    val i = inputs().firstOrNull { inputId != 0 && it.id == inputId } ?: input()
    val o = outputs().firstOrNull { outputId != 0 && it.id == outputId } ?: output()
    return mapOf(
      "input" to if (i == null) mapOf("type" to "none", "name" to "", "channels" to 0)
      else mapOf(
        "type" to portType(i), "name" to i.productName.toString(),
        "channels" to if (portType(i) == "usb") (i.channelCounts.maxOrNull() ?: 2).coerceIn(1, 8) else 1,
      ),
      "output" to if (o == null) mapOf("type" to "none", "name" to "") else mapOf("type" to portType(o), "name" to o.productName.toString()),
    )
  }

  /** 폰의 미디어 볼륨. 안드로이드는 이어폰·USB마다 따로 기억하고, 원래 방식의 소리에만 걸림 (직접 연결에는 안 걸림) */
  class Volume(val now: Int, val max: Int, val muted: Boolean, /** 실제로 줄어드는 정도. 모르면 null */ val db: Float?, val usb: Boolean) {
    /** 인터페이스로 내는데 폰 볼륨 때문에 거의 안 들릴 만큼 작은지 */
    val quiet get() = usb && max > 0 && (muted || now == 0 || (if (db != null) db <= -30f else now * 4 <= max))
  }

  fun volume(): Volume {
    val o = output()
    val s = AudioManager.STREAM_MUSIC
    val now = manager.getStreamVolume(s)
    val db = if (Build.VERSION.SDK_INT < 28 || o == null) null
    else try { manager.getStreamVolumeDb(s, now, o.type).takeIf { it.isFinite() } } catch (err: Exception) { null }
    return Volume(now, manager.getStreamMaxVolume(s), manager.isStreamMute(s), db, o != null && portType(o) == "usb")
  }

  /** 🧪 (시험판) 폰 마이크 번호. 없으면 0 */
  fun builtInMic(): Int = manager.getDevices(AudioManager.GET_DEVICES_INPUTS).firstOrNull { it.type == AudioDeviceInfo.TYPE_BUILTIN_MIC }?.id ?: 0

  /** 🧪 (시험판) 지금 안드로이드가 노래를 섞어 내보내는 샘플레이트 */
  fun outputRate(): Int = android.media.AudioTrack.getNativeOutputSampleRate(AudioManager.STREAM_MUSIC)

  fun places() = "${place(input())} > ${place(output())}"

  /** 안드로이드가 매긴 장치 번호와 자리 (예: 23@card=1;device=0). 직접 연결 앞뒤로 달라지는지 보려고 */
  private fun place(d: AudioDeviceInfo?) = if (d == null) "-" else "${d.id}${if (Build.VERSION.SDK_INT >= 28 && portType(d) == "usb") "@" + d.address else ""}"

  /** 까닭 찾기용: 폰 볼륨과 소리 상태 (영어) */
  fun volumeText(): String = volume().let { v ->
    ", vol ${v.now}/${v.max}${if (v.muted) " muted" else ""}${v.db?.let { " ${it.roundToInt()}dB" } ?: ""}, mode ${manager.mode}, music ${if (manager.isMusicActive) 1 else 0}, dev ${places()}"
  }

  /** 까닭 찾기용: 인터페이스가 알려 주는 입력의 샘플레이트·채널·형식 (영어, 없으면 빈 글자) */
  fun usbInput(): String {
    val i = input()
    if (i == null || portType(i) != "usb") return ""
    return ", usb ${i.sampleRates.joinToString("/")} ch${i.channelCounts.joinToString("/")} f${i.encodings.joinToString("/")}"
  }

  private fun portType(d: AudioDeviceInfo): String = when (d.type) {
    AudioDeviceInfo.TYPE_BUILTIN_MIC, AudioDeviceInfo.TYPE_BUILTIN_SPEAKER -> "builtIn"
    AudioDeviceInfo.TYPE_BUILTIN_EARPIECE -> "receiver"
    AudioDeviceInfo.TYPE_USB_DEVICE, AudioDeviceInfo.TYPE_USB_ACCESSORY -> "usb"
    AudioDeviceInfo.TYPE_WIRED_HEADSET, AudioDeviceInfo.TYPE_WIRED_HEADPHONES,
    AudioDeviceInfo.TYPE_LINE_ANALOG, AudioDeviceInfo.TYPE_LINE_DIGITAL -> "wired"
    AudioDeviceInfo.TYPE_BLUETOOTH_A2DP, AudioDeviceInfo.TYPE_BLUETOOTH_SCO -> "bluetooth"
    else -> when {
      Build.VERSION.SDK_INT >= 26 && d.type == AudioDeviceInfo.TYPE_USB_HEADSET -> "usb"
      Build.VERSION.SDK_INT >= 30 && d.type == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER_SAFE -> "builtIn"
      Build.VERSION.SDK_INT >= 31 && (d.type == AudioDeviceInfo.TYPE_BLE_HEADSET || d.type == AudioDeviceInfo.TYPE_BLE_SPEAKER) -> "bluetooth"
      else -> "other"
    }
  }

  companion object {
    /** 폰 마이크 + 폰 스피커: 내 소리를 들으면 삐- 소리(하울링)가 남 */
    fun speakerLoop(route: Map<String, Any>): Boolean {
      val i = (route["input"] as Map<*, *>)["type"]
      val o = (route["output"] as Map<*, *>)["type"]
      return i == "builtIn" && (o == "builtIn" || o == "receiver")
    }
  }
}
