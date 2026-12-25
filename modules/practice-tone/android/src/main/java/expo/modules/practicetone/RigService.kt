package expo.modules.practicetone

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.os.Build
import android.os.IBinder
import android.util.Log

// 🔔 Rig가 켜져 있는 동안 떠 있는 알림. 안드로이드는 이게 있어야 다른 앱을 보는 동안에도 마이크를 쓸 수 있음.
// 소리 계산은 하지 않음 (엔진은 모듈에 있음). 앱이 앞에 있을 때만 켤 수 있어서, 엔진을 켤 때 바로 켜 둠.
class RigService : Service() {
  override fun onBind(intent: Intent?): IBinder? = null

  override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
    try {
      val n = notice(intent?.getStringExtra(TEXT).orEmpty())
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.R) startForeground(ID, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE)
      else startForeground(ID, n)
    } catch (e: Exception) { // 안 되면 앱이 앞에 있을 때만 소리가 남
      Log.w("PracticeTone", "foreground service", e)
      stopSelf()
    }
    return START_NOT_STICKY
  }

  /** 최근 앱 목록에서 앱을 밀어서 없앰 → 소리도 끔 */
  override fun onTaskRemoved(rootIntent: Intent?) {
    onQuit?.invoke()
    stopSelf()
  }

  private fun notice(text: String): Notification {
    val open = packageManager.getLaunchIntentForPackage(packageName)?.let {
      PendingIntent.getActivity(this, 0, it, PendingIntent.FLAG_IMMUTABLE or PendingIntent.FLAG_UPDATE_CURRENT)
    }
    @Suppress("DEPRECATION")
    val b = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      // LOW: 소리·진동 없이 조용히
      getSystemService(NotificationManager::class.java)
        .createNotificationChannel(NotificationChannel(CHANNEL, "Rig", NotificationManager.IMPORTANCE_LOW))
      Notification.Builder(this, CHANNEL)
    } else Notification.Builder(this)
    return b.setSmallIcon(R.drawable.practice_tone_notice).setContentTitle("Rig").setContentText(text)
      .setContentIntent(open).setOngoing(true).build()
  }

  companion object {
    private const val CHANNEL = "rig"
    private const val ID = 7301
    private const val TEXT = "text"

    /** 앱을 밀어서 없앴을 때 엔진 끄기 (모듈이 넣어 둠) */
    @Volatile var onQuit: (() -> Unit)? = null

    fun start(c: Context, text: String) {
      try {
        // startForegroundService는 켜자마자 끄면 앱이 죽을 수 있어서, 앱이 앞에 있을 때 되는 startService로
        c.startService(Intent(c, RigService::class.java).putExtra(TEXT, text))
      } catch (e: Exception) { // 앱이 이미 뒤로 감
        Log.w("PracticeTone", "start service", e)
      }
    }

    fun stop(c: Context) {
      c.stopService(Intent(c, RigService::class.java))
    }
  }
}
