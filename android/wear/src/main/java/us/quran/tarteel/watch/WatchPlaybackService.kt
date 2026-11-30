package us.quran.tarteel.watch

import androidx.media3.common.AudioAttributes
import androidx.media3.common.MediaItem
import androidx.media3.common.MediaMetadata
import androidx.media3.common.util.UnstableApi
import androidx.media3.exoplayer.ExoPlayer
import androidx.media3.session.MediaSession
import androidx.media3.session.MediaSessionService
import androidx.media3.ui.WearUnsuitableOutputPlaybackSuppressionResolverListener

@OptIn(UnstableApi::class)
class WatchPlaybackService : MediaSessionService() {
    private var mediaSession: MediaSession? = null

    companion object {
        const val ACTION_PLAY = "us.quran.tarteel.watch.PLAY"
        const val ACTION_PAUSE = "us.quran.tarteel.watch.PAUSE"
        const val ACTION_RESUME = "us.quran.tarteel.watch.RESUME"
        const val EXTRA_PATH = "audioPath"
        const val EXTRA_TITLE = "title"
        const val EXTRA_ARTIST = "artist"
    }

    override fun onCreate() {
        super.onCreate()
        val player = ExoPlayer.Builder(this)
            .setAudioAttributes(AudioAttributes.DEFAULT, true)
            .setSuppressPlaybackOnUnsuitableOutput(true)
            .build()
        player.addListener(WearUnsuitableOutputPlaybackSuppressionResolverListener(this))
        mediaSession = MediaSession.Builder(this, player).build()
    }

    override fun onStartCommand(intent: android.content.Intent?, flags: Int, startId: Int): Int {
        val startResult = super.onStartCommand(intent, flags, startId)
        val player = mediaSession?.player
        when (intent?.action) {
            ACTION_PLAY -> {
                val path = intent.getStringExtra(EXTRA_PATH) ?: return startResult
                val item = MediaItem.Builder()
                    .setUri(android.net.Uri.fromFile(java.io.File(path)))
                    .setMediaMetadata(
                        MediaMetadata.Builder()
                            .setTitle(intent.getStringExtra(EXTRA_TITLE))
                            .setArtist(intent.getStringExtra(EXTRA_ARTIST))
                            .build(),
                    )
                    .build()
                player?.setMediaItem(item)
                player?.prepare()
                player?.play()
            }
            ACTION_PAUSE -> player?.pause()
            ACTION_RESUME -> player?.play()
        }
        return startResult
    }

    override fun onGetSession(controllerInfo: MediaSession.ControllerInfo): MediaSession? = mediaSession

    override fun onDestroy() {
        mediaSession?.run {
            player.release()
            release()
        }
        mediaSession = null
        super.onDestroy()
    }
}
