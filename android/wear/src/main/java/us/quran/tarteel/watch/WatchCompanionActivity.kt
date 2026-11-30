package us.quran.tarteel.watch

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.background
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.dp
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.CircularProgressIndicator
import androidx.wear.compose.material3.MaterialTheme
import androidx.wear.compose.material3.Text
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.Wearable
import java.time.Instant
import java.util.UUID
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private const val COMMAND_PATH = "/watch-companions/v1/command"
private const val ACK_PREFERENCES = "watch-command-acks"

private enum class WatchPage { HOME, LIBRARY, PLAYER, REMOTE, OUTPUT }

class WatchCompanionActivity : ComponentActivity() {
    private val store by lazy { WatchLibraryStore(this) }
    private val handler = Handler(Looper.getMainLooper())
    private var page by mutableStateOf(WatchPage.HOME)
    private var savedTracks by mutableStateOf(emptyList<SavedWatchTrack>())
    private var failedTransfers by mutableStateOf(emptyList<FailedWatchTransfer>())
    private var phoneLibrary by mutableStateOf<PhoneLibrarySnapshot?>(null)
    private var phoneConnected by mutableStateOf(false)
    private var selectedTrack by mutableStateOf<SavedWatchTrack?>(null)
    private var localPlaying by mutableStateOf(false)
    private var pendingTransfer by mutableStateOf<String?>(null)
    private var timedOutTransfer by mutableStateOf<String?>(null)
    private var transferStartedAt = 0L
    private var pendingCommandId: String? = null
    private var lastAck by mutableStateOf<JSONObject?>(null)
    private var loading by mutableStateOf(true)
    private val refresh = object : Runnable {
        override fun run() {
            refreshState()
            refreshConnectionState()
            handler.postDelayed(this, 1200)
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            val colors = MaterialTheme.colorScheme.copy(
                primary = Color(0xFF0C6B53),
                primaryDim = Color(0xFF084B3D),
                primaryContainer = Color(0xFFDCEBE3),
                onPrimary = Color.White,
                onPrimaryContainer = Color(0xFF1A1813),
                secondary = Color(0xFF8A6420),
                secondaryDim = Color(0xFF6C4D16),
                secondaryContainer = Color(0xFFF0E2C5),
                onSecondary = Color.White,
                onSecondaryContainer = Color(0xFF1A1813),
                tertiary = Color(0xFF0EA5E9),
                tertiaryDim = Color(0xFF0278AC),
                tertiaryContainer = Color(0xFFD8F0FA),
                onTertiary = Color.White,
                onTertiaryContainer = Color(0xFF18181B),
                surfaceContainerLow = Color(0xFFEFEADD),
                surfaceContainer = Color(0xFFFFFCF6),
                surfaceContainerHigh = Color.White,
                onSurfaceVariant = Color(0xFF6A6558),
                outline = Color(0xFF8A8477),
                outlineVariant = Color(0xFFE3DCCB),
                background = Color(0xFFF6F2E9),
                onBackground = Color(0xFF1A1813),
                onSurface = Color(0xFF1A1813),
                error = Color(0xFFB23A2E),
                errorDim = Color(0xFF882A23),
                errorContainer = Color(0xFFF7DDD9),
                onError = Color.White,
                onErrorContainer = Color(0xFF1A1813),
            )
            MaterialTheme(
                colorScheme = colors,
            ) {
                WatchCompanionScreen(
                    page = page,
                    savedTracks = savedTracks,
                    failedTransfers = failedTransfers,
                    phoneLibrary = phoneLibrary,
                    phoneConnected = phoneConnected,
                    selectedTrack = selectedTrack,
                    pendingTransfer = pendingTransfer,
                    timedOutTransfer = timedOutTransfer,
                    lastAck = lastAck,
                    loading = loading,
                    onNavigate = { page = it },
                    onPlayTrack = { track ->
                        selectedTrack = track
                        page = WatchPage.PLAYER
                        startPlayback(track)
                        localPlaying = true
                    },
                    onTransfer = { trackId ->
                        pendingTransfer = trackId
                        timedOutTransfer = null
                        transferStartedAt = System.currentTimeMillis()
                        sendCommand("transfer-track", trackId = trackId)
                    },
                    onRetry = { trackId ->
                        pendingTransfer = trackId
                        timedOutTransfer = null
                        transferStartedAt = System.currentTimeMillis()
                        sendCommand("transfer-track", trackId = trackId)
                    },
                    onRemoteAction = { action, position ->
                        sendCommand(action, positionSeconds = position)
                    },
                    phonePlaying = lastAck?.optJSONObject("state")?.optString("playback") == "playing",
                    localPlaying = localPlaying,
                    onPause = {
                        serviceAction(WatchPlaybackService.ACTION_PAUSE)
                        localPlaying = false
                    },
                    onResume = {
                        selectedTrack?.let(::startPlayback)
                        localPlaying = true
                    },
                    onRemove = { track ->
                        store.removeTrack(track.trackId)
                        refreshState()
                    },
                    onChooseOutput = {
                        serviceAction(WatchPlaybackService.ACTION_RESUME)
                        localPlaying = true
                    },
                    onOpenBluetooth = {
                        startActivity(Intent(android.provider.Settings.ACTION_BLUETOOTH_SETTINGS))
                    },
                )
            }
        }
    }

    override fun onResume() {
        super.onResume()
        handler.removeCallbacks(refresh)
        handler.post(refresh)
    }

    override fun onPause() {
        handler.removeCallbacks(refresh)
        super.onPause()
    }

    private fun refreshState() {
        savedTracks = store.savedTracks()
        failedTransfers = store.failedTransfers()
        phoneLibrary = store.phoneLibrary()
        lastAck = getSharedPreferences(ACK_PREFERENCES, 0).getString("latest", null)
            ?.let { runCatching { JSONObject(it) }.getOrNull() }
        pendingTransfer?.let { trackId ->
            if (savedTracks.any { it.trackId == trackId }) {
                pendingTransfer = null
                timedOutTransfer = null
            }
            if (failedTransfers.any { it.trackId == trackId }) {
                pendingTransfer = null
                timedOutTransfer = trackId
            }
            if (lastAck?.optString("commandId") == pendingCommandId &&
                lastAck?.optString("result") == "rejected"
            ) {
                pendingTransfer = null
                timedOutTransfer = trackId
            }
            if (System.currentTimeMillis() - transferStartedAt > 180_000) {
                pendingTransfer = null
                timedOutTransfer = trackId
            }
        }
        loading = false
    }

    private fun refreshConnectionState() {
        Wearable.getNodeClient(this).connectedNodes
            .addOnSuccessListener { nodes -> phoneConnected = nodes.isNotEmpty() }
            .addOnFailureListener { phoneConnected = false }
    }

    private fun sendCommand(
        action: String,
        trackId: String? = null,
        positionSeconds: Double? = null,
    ) {
        val sessionId = phoneLibrary?.sessionId ?: run {
            lastAck = JSONObject().put("result", "rejected").put("reason", "unavailable")
            pendingTransfer = null
            return
        }
        val commandId = UUID.randomUUID().toString()
        pendingCommandId = commandId
        val command = JSONObject().apply {
            put("version", 1)
            put("type", "command")
            put("sessionId", sessionId)
            put("commandId", commandId)
            put("issuedAt", Instant.now().toString())
            put("action", action)
            trackId?.let { put("trackId", it) }
            positionSeconds?.let { put("positionSeconds", it.coerceIn(0.0, 86400.0)) }
        }
        Thread {
            runCatching {
                val nodes = Tasks.await(Wearable.getNodeClient(this).connectedNodes, 10, TimeUnit.SECONDS)
                if (nodes.isEmpty()) throw IllegalStateException("Phone unavailable")
                nodes.forEach { node ->
                    Tasks.await(
                        Wearable.getMessageClient(this).sendMessage(
                            node.id,
                            COMMAND_PATH,
                            command.toString().toByteArray(Charsets.UTF_8),
                        ),
                        10,
                        TimeUnit.SECONDS,
                    )
                }
            }.onFailure {
                handler.post {
                    lastAck = JSONObject()
                        .put("commandId", commandId)
                        .put("result", "rejected")
                        .put("reason", "unavailable")
                    if (action == "transfer-track") pendingTransfer = null
                }
            }
        }.start()
    }

    private fun startPlayback(track: SavedWatchTrack) {
        val intent = Intent(this, WatchPlaybackService::class.java)
            .setAction(WatchPlaybackService.ACTION_PLAY)
            .putExtra(WatchPlaybackService.EXTRA_PATH, track.audioFile.absolutePath)
            .putExtra(WatchPlaybackService.EXTRA_TITLE, track.surahName)
            .putExtra(WatchPlaybackService.EXTRA_ARTIST, track.reciterName)
        startService(intent)
    }

    private fun serviceAction(action: String) {
        startService(Intent(this, WatchPlaybackService::class.java).setAction(action))
    }
}

@Composable
private fun WatchCompanionScreen(
    page: WatchPage,
    savedTracks: List<SavedWatchTrack>,
    failedTransfers: List<FailedWatchTransfer>,
    phoneLibrary: PhoneLibrarySnapshot?,
    phoneConnected: Boolean,
    selectedTrack: SavedWatchTrack?,
    pendingTransfer: String?,
    timedOutTransfer: String?,
    lastAck: JSONObject?,
    phonePlaying: Boolean,
    localPlaying: Boolean,
    loading: Boolean,
    onNavigate: (WatchPage) -> Unit,
    onPlayTrack: (SavedWatchTrack) -> Unit,
    onTransfer: (String) -> Unit,
    onRetry: (String) -> Unit,
    onRemoteAction: (String, Double?) -> Unit,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onRemove: (SavedWatchTrack) -> Unit,
    onChooseOutput: () -> Unit,
    onOpenBluetooth: () -> Unit,
) {
    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(MaterialTheme.colorScheme.background)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 12.dp, vertical = 8.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        when (page) {
            WatchPage.HOME -> {
                Text("Open Tarteel", style = MaterialTheme.typography.titleMedium, textAlign = TextAlign.Center)
                Text("Recitation on your wrist", style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
                Text(if (phoneConnected) "Phone connected" else "Phone unavailable", style = MaterialTheme.typography.bodySmall)
                WatchButton("Watch library · ${savedTracks.size}") { onNavigate(WatchPage.LIBRARY) }
                WatchButton("Phone playback") { onNavigate(WatchPage.REMOTE) }
                if (failedTransfers.isNotEmpty()) Text("${failedTransfers.size} transfer failed", color = MaterialTheme.colorScheme.error)
            }
            WatchPage.LIBRARY -> {
                WatchButton("‹ Home") { onNavigate(WatchPage.HOME) }
                Text("Watch library", style = MaterialTheme.typography.titleSmall)
                if (!phoneConnected && phoneLibrary != null) {
                    Text("Phone unavailable · showing the last synced library", textAlign = TextAlign.Center)
                }
                if (loading) CircularProgressIndicator()
                else if (savedTracks.isEmpty() && phoneLibrary == null) {
                    Text("Waiting for phone library. Keep Open Tarteel open on your phone.", textAlign = TextAlign.Center)
                } else if (savedTracks.isEmpty() && phoneLibrary?.tracks.isNullOrEmpty()) {
                    Text("No downloaded recitations yet. Save audio in Open Tarteel on your phone.", textAlign = TextAlign.Center)
                }
                phoneLibrary?.let { snapshot ->
                    if (snapshot.isPartial) Text("Syncing phone library · ${snapshot.receivedPages}/${snapshot.totalPages}")
                    val savedIds = savedTracks.mapTo(mutableSetOf()) { it.trackId }
                    snapshot.tracks.filter { it.trackId !in savedIds }.take(12).forEach { track ->
                        val active = pendingTransfer == track.trackId
                        WatchButton(if (active) "Sending ${track.surahName}…" else "Send ${track.surahName}") {
                            if (!active) onTransfer(track.trackId)
                        }
                    }
                }
                timedOutTransfer?.let { trackId ->
                    val track = phoneLibrary?.tracks?.firstOrNull { it.trackId == trackId }
                    if (track != null) {
                        Text("Transfer interrupted", color = MaterialTheme.colorScheme.error)
                        WatchButton("Retry ${track.surahName}") { onRetry(trackId) }
                    }
                }
                failedTransfers.forEach { failed ->
                    WatchButton(
                        if (failed.watchStatus == "transferring") "Sending ${failed.surahName}…"
                        else "Retry ${failed.surahName}",
                    ) {
                        if (failed.watchStatus != "transferring") onRetry(failed.trackId)
                    }
                    Text("Transfer interrupted", style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.error)
                    if (failed.reason == "storage-full") {
                        Text("Watch storage is full. Remove a track and retry.", textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.error)
                    }
                }
                savedTracks.forEach { track ->
                    WatchButton("${track.surahName} · ${track.reciterName}") { onPlayTrack(track) }
                }
                if (pendingTransfer != null) Text("Waiting for watch confirmation", style = MaterialTheme.typography.bodySmall)
                if (lastAck?.optString("reason") == "storage-full") Text("Watch storage is full. Remove a track and retry.", textAlign = TextAlign.Center, color = MaterialTheme.colorScheme.error)
            }
            WatchPage.PLAYER -> {
                WatchButton("‹ Library") { onNavigate(WatchPage.LIBRARY) }
                Text(selectedTrack?.surahName ?: "Choose a recitation", style = MaterialTheme.typography.titleSmall, textAlign = TextAlign.Center)
                Text(selectedTrack?.reciterName.orEmpty(), style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
                WatchButton(if (localPlaying) "Pause" else "Play") {
                    if (localPlaying) onPause() else onResume()
                }
                WatchButton("Audio output") { onNavigate(WatchPage.OUTPUT) }
                selectedTrack?.let { WatchButton("Remove download") { onRemove(it); onNavigate(WatchPage.LIBRARY) } }
            }
            WatchPage.REMOTE -> {
                WatchButton("‹ Home") { onNavigate(WatchPage.HOME) }
                Text("Phone playback", style = MaterialTheme.typography.titleSmall)
                if (!phoneConnected) Text("Phone unavailable", color = MaterialTheme.colorScheme.error)
                Text("Commands wait for the phone to respond.", style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
                WatchButton("Previous") { onRemoteAction("previous", null) }
                WatchButton(if (phonePlaying) "Pause" else "Play") {
                    onRemoteAction(if (phonePlaying) "pause" else "play", null)
                }
                WatchButton("Next") { onRemoteAction("next", null) }
                lastAck?.let { ack ->
                    Text(
                        if (ack.optString("result") == "rejected") "Phone unavailable · ${ack.optString("reason")}" else "Phone confirmed",
                        color = if (ack.optString("result") == "rejected") MaterialTheme.colorScheme.error else MaterialTheme.colorScheme.primary,
                        textAlign = TextAlign.Center,
                    )
                }
            }
            WatchPage.OUTPUT -> {
                WatchButton("‹ Player") { onNavigate(WatchPage.PLAYER) }
                Text("Audio output", style = MaterialTheme.typography.titleSmall)
                Text("Use the system media output chooser. Playback stays paused until a suitable output is available.", textAlign = TextAlign.Center)
                WatchButton("Choose audio output") { onChooseOutput() }
                WatchButton("Bluetooth settings") { onOpenBluetooth() }
            }
        }
    }
}

@Composable
private fun WatchButton(label: String, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
    ) { Text(label, textAlign = TextAlign.Center) }
}
