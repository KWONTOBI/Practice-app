package expo.modules.practicetone

import android.content.Context
import android.media.AudioDeviceInfo
import android.media.AudioManager
import android.os.Handler
import android.os.Looper
import androidx.media3.common.C
import androidx.media3.common.PlaybackParameters
import androidx.media3.common.Player
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.exoplayer.Renderer
import androidx.media3.exoplayer.audio.AudioOutput
import androidx.media3.exoplayer.audio.AudioOutputProvider
import androidx.media3.exoplayer.audio.AudioTrackAudioOutputProvider
import androidx.media3.exoplayer.audio.ForwardingAudioOutputProvider
import java.lang.ref.WeakReference
import java.nio.ByteBuffer
import java.nio.ByteOrder

/**
 * 🎵 노래·메트로놈(expo-audio의 재생기 = 구글 ExoPlayer)이 나가는 길을 고름.
 * - 평소: 손대지 않음 (안드로이드가 정한 스피커·이어폰으로)
 * - USB 직접 연결 중: 안드로이드가 그 인터페이스를 못 쓰므로, 재생기의 '소리 나가는 곳'을 우리 엔진으로 바꿔 끼움
 *   (ExoPlayer가 정식으로 마련해 둔 AudioOutputProvider). 속도·구간·반복·크기 조절은 재생기가 하던 그대로
 */
@androidx.annotation.OptIn(UnstableApi::class)
object PlayerRoute {
  private val main = Handler(Looper.getMainLooper())
  /** 화면 스레드에서만 */
  private val players = ArrayList<WeakReference<ExoPlayer>>()
  private var context: Context? = null
  private var direct = false

  fun attach(c: Context, ref: Any?) {
    val player = ref as? ExoPlayer ?: return
    main.post {
      context = c.applicationContext
      players.removeAll { it.get() == null }
      if (players.any { it.get() === player }) return@post
      players.add(WeakReference(player))
      if (direct) switch(player)
    }
  }

  /** true = 우리 엔진으로, false = 안드로이드의 원래 길로 */
  fun use(on: Boolean) = main.post {
    if (direct == on) return@post
    direct = on
    players.forEach { it.get()?.let(::switch) }
  }

  private fun switch(player: ExoPlayer) {
    val c = context ?: return
    try {
      val at = player.currentPosition
      val normal = AudioTrackAudioOutputProvider.Builder(c).build()
      val provider = if (direct) EngineOutputs(c, normal) else normal
      for (i in 0 until player.rendererCount) {
        if (player.getRendererType(i) != C.TRACK_TYPE_AUDIO) continue
        player.createMessage(player.getRenderer(i)).setType(Renderer.MSG_SET_AUDIO_OUTPUT_PROVIDER).setPayload(provider).send()
      }
      // 이미 넣어 둔 소리(최대 0.5초)가 버려지므로, 듣던 자리에서 다시 (막 불러오는 중에도 넣어 뒀을 수 있음 → 안 하면 노래 앞부분이 잘림)
      if (player.playbackState == Player.STATE_READY || player.playbackState == Player.STATE_BUFFERING) {
        player.seekTo(if (at > 0) at - 1 else 1)  // 재생기는 '같은 자리로'를 무시함 → 0.001초 옆으로 갔다가
        player.seekTo(at)
      }
    } catch (_: Exception) {
      // 이미 닫힌 재생기
    }
  }

  /** 재생기가 소리 나갈 곳을 달라고 할 때마다(시작·이동·속도 바꾸기) 엔진의 자리 하나를 내줌. 못 받는 형식이면 원래 길로 */
  private class EngineOutputs(private val context: Context, normal: AudioOutputProvider) : ForwardingAudioOutputProvider(normal) {
    override fun getAudioOutput(config: AudioOutputProvider.OutputConfig): AudioOutput {
      if (!config.isOffload && !config.isTunneling) {
        val channels = Integer.bitCount(config.channelMask)
        val slot = RigEngine.nativePlayerOpen(config.sampleRate, config.encoding, channels)
        if (slot >= 0) return EngineOutput(slot, config.sampleRate, config.audioSessionId.takeIf { it > 0 } ?: session(context))
      }
      return super.getAudioOutput(config)
    }

    private fun session(c: Context) = (c.getSystemService(Context.AUDIO_SERVICE) as AudioManager).generateAudioSessionId()
  }

  /** 엔진의 자리 하나 (PlayerMix.hpp). 재생기 하나의 소리 스레드에서만 부름 */
  private class EngineOutput(private var slot: Int, private val rate: Int, private val session: Int) : AudioOutput {
    private val listeners = ArrayList<AudioOutput.Listener>()
    private var playing = false
    private var volume = 1f
    private var moving = false
    private var last = 0L
    private var copy: ByteBuffer? = null

    private fun set() {
      if (slot >= 0) RigEngine.nativePlayerSet(slot, playing, volume)
    }

    override fun play() {
      playing = true
      set()
    }

    override fun pause() {
      playing = false
      set()
    }

    override fun write(buffer: ByteBuffer, accessUnits: Int, presentationTimeUs: Long): Boolean {
      if (slot < 0) return false
      if (buffer.isDirect) {
        val took = RigEngine.nativePlayerWrite(slot, buffer, buffer.position(), buffer.remaining())
        if (took > 0) buffer.position(buffer.position() + took)
      } else {
        val b = copy?.takeIf { it.capacity() >= buffer.remaining() }
          ?: ByteBuffer.allocateDirect(buffer.remaining()).order(ByteOrder.nativeOrder()).also { copy = it }
        b.clear()
        b.put(buffer.duplicate())
        val took = RigEngine.nativePlayerWrite(slot, b, 0, buffer.remaining())
        if (took > 0) buffer.position(buffer.position() + took)
      }
      return !buffer.hasRemaining()
    }

    override fun stop() {
      if (slot >= 0) RigEngine.nativePlayerEnd(slot)
    }

    /** 재생기는 자리를 옮길 때 비우지 않고 새것을 달라고 함(release) → 할 일 없음 */
    override fun flush() {}

    override fun release() {
      if (slot < 0) return
      last = RigEngine.nativePlayerPositionUs(slot)
      RigEngine.nativePlayerClose(slot)
      slot = -1
      listeners.toList().forEach { it.onReleased() }
    }

    override fun setVolume(v: Float) {
      volume = v
      set()
    }

    override fun getPositionUs(): Long {
      if (slot < 0) return last
      val at = RigEngine.nativePlayerPositionUs(slot)
      if (!moving && at > 0) {
        moving = true
        listeners.toList().forEach { it.onPositionAdvancing(System.currentTimeMillis() - at / 1000) }
      }
      return at
    }

    override fun isOffloadedPlayback() = false
    override fun getAudioSessionId() = session
    override fun getSampleRate() = rate
    override fun getBufferSizeInFrames() = rate / 2L  // PlayerMix::kFill
    override fun getPlaybackParameters(): PlaybackParameters = PlaybackParameters.DEFAULT  // 속도는 소리가 여기 오기 전에 이미 바뀌어 있음
    override fun setPlaybackParameters(p: PlaybackParameters) {}
    override fun isStalled() = false
    override fun addListener(l: AudioOutput.Listener) {
      listeners.add(l)
    }
    override fun removeListener(l: AudioOutput.Listener) {
      listeners.remove(l)
    }
    override fun setOffloadDelayPadding(delay: Int, padding: Int) {}
    override fun setOffloadEndOfStream() {}
    override fun attachAuxEffect(id: Int) {}
    override fun setAuxEffectSendLevel(level: Float) {}
    override fun setPreferredDevice(d: AudioDeviceInfo?) {}
  }
}
