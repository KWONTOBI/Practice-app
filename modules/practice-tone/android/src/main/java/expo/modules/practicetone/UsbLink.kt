package expo.modules.practicetone

import android.app.PendingIntent
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.PackageManager
import android.hardware.usb.UsbConstants
import android.hardware.usb.UsbDevice
import android.hardware.usb.UsbDeviceConnection
import android.hardware.usb.UsbManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.os.SystemClock

/**
 * 🔌 USB 직접 연결 (시험 중)의 스위치·허락·USB 파일 여닫기. 소리는 C++(UsbDirect.cpp)이 주고받음.
 * - 처음엔 꺼져 있음. 켜면 안드로이드가 "이 USB 기기를 쓰게 할까요?"를 물어봄 (다시 꽂으면 또 물어볼 수 있음)
 * - offer → 엔진 켜기 → settle 순서로, 모두 모듈의 한 줄(queue)에서만. on·view는 아무 데서나
 */
class UsbLink(private val context: Context, private val onGranted: () -> Unit) {
  private val usb = context.getSystemService(Context.USB_SERVICE) as? UsbManager
  private val prefs = context.getSharedPreferences("practice_tone_usb", Context.MODE_PRIVATE)
  private val main = Handler(Looper.getMainLooper())

  private var current: UsbDeviceConnection? = null
  private var next: UsbDeviceConnection? = null
  private var since = 0L
  private var deaths = 0
  /** 이번에 꽂은 기기에서 이미 물어봤거나, 해 봤는데 안 된 것 (다시 꽂으면 이름이 바뀌어서 다시 해 봄) */
  private var asked: String? = null
  private var failed: String? = null
  private var listening = false

  @Volatile private var state = "off"
  @Volatile private var detail = ""
  @Volatile var name = ""
    private set
  @Volatile var channels = 0
    private set

  val supported = usb != null && context.packageManager.hasSystemFeature(PackageManager.FEATURE_USB_HOST)

  @Volatile var on: Boolean = supported && prefs.getBoolean(ON, false)
    private set

  /** 직접 연결을 쓸지 답한 적이 있는지 (처음 한 번만 물어봄. 스위치를 직접 만져도 답한 것) */
  private val answered get() = on || prefs.getBoolean(ANSWERED, false)

  /** offer에서 USB 파일이 열려서, 이제 엔진을 켜면 직접 연결해 볼 것인지 */
  val ready get() = next != null

  /** 인터페이스가 꽂혀 있는지 */
  val present get() = usb?.deviceList?.values?.any(::isAudio) == true

  /** 이번에 꽂은 뒤로 우리가 빌려 쓴 적이 있는 기기 (다시 꽂으면 이름이 바뀜) */
  @Volatile private var lent: String? = null

  /** 지금 직접 연결로 소리가 나는 중인지 */
  val live get() = state == "on"

  init {
    // 지난번에 켜는 도중 앱이 꺼졌음 → 켤 때마다 꺼지지 않게 스위치를 내림
    if (on && prefs.getBoolean(TRYING, false)) {
      prefs.edit().putBoolean(ON, false).putBoolean(TRYING, false).apply()
      on = false
      detail = "app closed while starting"
    }
  }

  /** 화면에 보여 줄 것. state: off 꺼짐, back 직접 연결을 쓰다가 껐음 (소리 크기를 다시 맞춰야 할 수 있음), idle 아직 안 켬, none 꽂힌 것 없음, ask 허락 기다림, denied 거절, on 연결됨, failed 안 됨 */
  fun view(): Map<String, Any> = mapOf(
    "on" to on, "state" to when {
    on && state == "off" -> "idle"
    !on && state == "off" && lent != null && usb?.deviceList?.containsKey(lent) == true -> "back"
    else -> state
  }, "detail" to detail, "present" to present, "answered" to answered)

  fun switchTo(v: Boolean) {
    on = v && supported
    prefs.edit().putBoolean(ON, on).putBoolean(TRYING, false).putBoolean(ANSWERED, true).apply()
    asked = null
    failed = null
    deaths = 0
    detail = ""
  }

  /** 엔진을 켜기 바로 전: 직접 연결할 수 있으면 USB 파일을 열어서 엔진에 넘김 */
  fun offer(e: RigEngine) {
    // 켠 지 얼마 안 돼 자꾸 끊기면 이 기기는 그만해 봄
    val before = e.direct()
    if (current != null && before.why.isNotEmpty() && before.why != "unplugged") {
      deaths = if (SystemClock.elapsedRealtime() - since < 15_000) deaths + 1 else 1
      if (deaths >= 3) fail(before.why)
    }
    e.setDirect(-1, ByteArray(0))
    if (!on) return
    val m = usb ?: return
    val d = m.deviceList.values.firstOrNull(::isAudio)
    if (d == null) {
      name = ""
      state = "none"
      return
    }
    name = d.productName ?: "USB"
    if (failed == d.deviceName) {
      state = "failed"
      return
    }
    if (!m.hasPermission(d)) {
      if (asked == d.deviceName) {
        if (state != "ask") state = "denied"
        return
      }
      asked = d.deviceName
      state = "ask"
      ask(m, d)
      return
    }
    val c = try { m.openDevice(d) } catch (err: Exception) { null }
    if (c == null || c.rawDescriptors == null) {
      c?.close()
      fail("open")
      return
    }
    prefs.edit().putBoolean(TRYING, true).commit()
    next = c
    e.setDirect(c.fileDescriptor, c.rawDescriptors)
  }

  /** 엔진을 켠 바로 뒤: 됐는지 보고, 안 쓰는 USB 파일을 닫음. 직접 연결을 해 봤는데 안 됐으면 false */
  fun settle(e: RigEngine): Boolean {
    current?.close()
    current = null
    val c = next
    next = null
    if (c == null) {
      if (!on) state = "off"
      else if (state == "on") state = "none"
      return true
    }
    val r = e.direct()
    if (r.on) {
      current = c
      channels = r.channels
      since = SystemClock.elapsedRealtime()
      state = "on"
      detail = ""
      lent = usb?.deviceList?.values?.firstOrNull(::isAudio)?.deviceName
      main.postDelayed({ prefs.edit().putBoolean(TRYING, false).apply() }, 3000)
    } else {
      c.close()
      prefs.edit().putBoolean(TRYING, false).apply()
      fail(r.why)
    }
    return r.on
  }

  /** 직접 연결을 그만두고 엔진을 멈춘 뒤, 다시 켜기 전: 안드로이드가 인터페이스를 온전히 되찾게 USB 파일을 닫음 */
  fun letGo() {
    current?.close()
    current = null
  }

  /** 엔진을 끄거나 쉬게 한 뒤 */
  fun release() {
    prefs.edit().putBoolean(TRYING, false).apply()
    current?.close()
    next?.close()
    current = null
    next = null
    state = "off"
  }

  private fun fail(why: String) {
    failed = usb?.deviceList?.values?.firstOrNull(::isAudio)?.deviceName
    state = "failed"
    detail = why
  }

  private fun isAudio(d: UsbDevice) = (0 until d.interfaceCount).any { d.getInterface(it).interfaceClass == UsbConstants.USB_CLASS_AUDIO }

  private val receiver = object : BroadcastReceiver() {
    override fun onReceive(c: Context, i: Intent) {
      if (i.action != ACTION) return
      if (i.getBooleanExtra(UsbManager.EXTRA_PERMISSION_GRANTED, false)) onGranted() else if (state == "ask") state = "denied"
    }
  }

  private fun ask(m: UsbManager, d: UsbDevice) = main.post {
    try {
      if (!listening) {
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(receiver, IntentFilter(ACTION), Context.RECEIVER_NOT_EXPORTED)
        else context.registerReceiver(receiver, IntentFilter(ACTION))
        listening = true
      }
      // 안드로이드가 답(허락했는지)을 써 넣어야 해서 '고칠 수 있는' 것으로. 우리 앱에게만 오게 함
      val flags = PendingIntent.FLAG_UPDATE_CURRENT or (if (Build.VERSION.SDK_INT >= 31) PendingIntent.FLAG_MUTABLE else 0)
      m.requestPermission(d, PendingIntent.getBroadcast(context, 0, Intent(ACTION).setPackage(context.packageName), flags))
    } catch (err: Exception) {
      state = "failed"
      detail = "ask ${err.javaClass.simpleName}"
    }
  }

  fun destroy() = main.post {
    if (listening) context.unregisterReceiver(receiver)
    listening = false
  }

  companion object {
    private const val ACTION = "com.kwontobi.practiceandpeace.USB_DIRECT"
    private const val ON = "on"
    private const val TRYING = "trying"
    private const val ANSWERED = "answered"
  }
}
