package us.quran.tarteel.watch

import android.content.Intent
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.shape.CircleShape
import androidx.compose.foundation.shape.RoundedCornerShape
import androidx.compose.foundation.border
import androidx.compose.foundation.background
import androidx.compose.foundation.clickable
import androidx.compose.ui.draw.clip
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.runtime.Composable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.geometry.CornerRadius
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.geometry.Size
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.Path
import androidx.compose.ui.graphics.drawscope.DrawScope
import androidx.compose.ui.graphics.drawscope.Stroke
import androidx.compose.ui.graphics.StrokeCap
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.unit.Dp
import androidx.compose.ui.unit.dp

import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
import androidx.wear.compose.material3.Button
import androidx.wear.compose.material3.CircularProgressIndicator
import androidx.wear.compose.material3.ColorScheme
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
    private var transferProgress by mutableStateOf<Float?>(null)
    private var timedOutTransfer by mutableStateOf<String?>(null)
    private var transferStartedAt = 0L
    private var pendingCommandId: String? = null
    private var pendingRemoteCommandId by mutableStateOf<String?>(null)
    private var pendingRemoteStartedAt = 0L
    private var lastRemoteCommandId: String? = null
    private var remoteFailure by mutableStateOf<String?>(null)
    private var lastAck by mutableStateOf<JSONObject?>(null)
    private var phoneState by mutableStateOf<JSONObject?>(null)
    private var themePalette by mutableStateOf("warm")
    private var themeDark by mutableStateOf(false)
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
            MaterialTheme(
                colorScheme = watchColorScheme(themePalette, themeDark),
            ) {
                WatchCompanionScreen(
                    page = page,
                    savedTracks = savedTracks,
                    failedTransfers = failedTransfers,
                    phoneLibrary = phoneLibrary,
                    phoneConnected = phoneConnected,
                    selectedTrack = selectedTrack,
                    pendingTransfer = pendingTransfer,
                    transferProgress = transferProgress,
                    timedOutTransfer = timedOutTransfer,
                    lastAck = lastAck,
                    phoneState = phoneState,
                    remoteFailure = remoteFailure,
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
                    onLocalTrackStep = { delta ->
                        if (savedTracks.isNotEmpty()) {
                            val currentIndex = savedTracks.indexOfFirst {
                                it.trackId == selectedTrack?.trackId
                            }.let { if (it < 0) 0 else it }
                            val nextIndex = (currentIndex + delta + savedTracks.size) % savedTracks.size
                            savedTracks[nextIndex].also {
                                selectedTrack = it
                                startPlayback(it)
                                localPlaying = true
                            }
                        }
                    },
                    phonePlaying = phoneState?.optString("playback") == "playing",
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
        // The phone pushes its own playback state, so the watch mirrors a play
        // on the phone without the user opening a watch screen first.
        phoneState = newestPhoneState()
        readPhoneTheme()
        // Commands run on the phone without any approval step. A reply only
        // sets a short failure note; it never replaces the playback state.
        lastRemoteCommandId?.let { commandId ->
            val ack = lastAck
            if (ack?.optString("commandId") == commandId) {
                remoteFailure = if (ack.optString("result") == "rejected") {
                    "Control failed · ${ack.optString("reason").ifBlank { "unavailable" }}"
                } else {
                    null
                }
                pendingRemoteCommandId = null
            } else if (pendingRemoteCommandId == commandId &&
                System.currentTimeMillis() - pendingRemoteStartedAt > 15_000L
            ) {
                remoteFailure = "Phone did not answer. Check the connection."
                pendingRemoteCommandId = null
            }
        }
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
            if (System.currentTimeMillis() - transferStartedAt > 90_000) {
                pendingTransfer = null
                timedOutTransfer = trackId
            }
        }
        transferProgress = pendingTransfer?.let { trackId -> readTransferProgress(trackId) }
        loading = false
    }

    /** Theme pushed by the phone; the watch follows it instead of a fixed palette. */
    private fun readPhoneTheme() {
        val stored = getSharedPreferences("watch-theme", 0).getString("latest", null)
            ?: return
        val theme = runCatching { JSONObject(stored) }.getOrNull() ?: return
        themePalette = theme.optString("palette").takeIf {
            it in setOf("warm", "classic", "night")
        } ?: "warm"
        themeDark = theme.optBoolean("dark")
    }

    /** Newest of the pushed phone state and the state inside the last reply. */
    private fun newestPhoneState(): JSONObject? {
        val ackState = lastAck?.optJSONObject("state")
        val stored = getSharedPreferences("watch-playback-state", 0)
            .getString("latest", null)
            ?.let { runCatching { JSONObject(it) }.getOrNull() }
        if (stored == null) return ackState
        if (ackState == null) return stored
        return if (stateTimestamp(stored) >= stateTimestamp(ackState)) stored else ackState
    }

    private fun stateTimestamp(state: JSONObject): Long =
        runCatching { Instant.parse(state.optString("sentAt")).toEpochMilli() }.getOrDefault(0L)

    /** Fraction of the running send, from the progress messages of the phone. */
    private fun readTransferProgress(trackId: String): Float? {
        val stored = getSharedPreferences("watch-transfer-progress", 0)
            .getString(trackId, null) ?: return null
        val entry = runCatching { JSONObject(stored) }.getOrNull() ?: return null
        val total = entry.optLong("totalBytes")
        if (total <= 0L) return null
        val sent = entry.optLong("sentBytes")
        return (sent.toDouble() / total.toDouble()).toFloat().coerceIn(0f, 1f)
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
        // Playback remote control must not depend on a downloaded-library page
        // having arrived first. The phone accepts any valid v1 session UUID.
        val sessionId = phoneLibrary?.sessionId ?: getOrCreateCommandSessionId()
        val commandId = UUID.randomUUID().toString()
        pendingCommandId = commandId
        if (action != "transfer-track") {
            pendingRemoteCommandId = commandId
            pendingRemoteStartedAt = System.currentTimeMillis()
            lastRemoteCommandId = commandId
            remoteFailure = null
        }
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
                    if (action == "transfer-track") {
                        pendingTransfer = null
                    } else if (pendingRemoteCommandId == commandId) {
                        pendingRemoteCommandId = null
                        remoteFailure = "Phone is not reachable. Check the connection."
                    }
                }
            }
        }.start()
    }

    private fun getOrCreateCommandSessionId(): String {
        val preferences = getSharedPreferences("watch-command-session", 0)
        return preferences.getString("sessionId", null) ?: UUID.randomUUID().toString().also {
            preferences.edit().putString("sessionId", it).apply()
        }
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
    transferProgress: Float?,
    timedOutTransfer: String?,
    lastAck: JSONObject?,
    phoneState: JSONObject?,
    remoteFailure: String?,
    phonePlaying: Boolean,
    localPlaying: Boolean,
    loading: Boolean,
    onNavigate: (WatchPage) -> Unit,
    onPlayTrack: (SavedWatchTrack) -> Unit,
    onTransfer: (String) -> Unit,
    onRetry: (String) -> Unit,
    onRemoteAction: (String, Double?) -> Unit,
    onLocalTrackStep: (Int) -> Unit,
    onPause: () -> Unit,
    onResume: () -> Unit,
    onRemove: (SavedWatchTrack) -> Unit,
    onChooseOutput: () -> Unit,
    onOpenBluetooth: () -> Unit,
) {
    var menuOpen by remember { mutableStateOf(false) }
    val palette = MaterialTheme.colorScheme
    val phoneTrack = phoneState?.optJSONObject("track")
    val phoneStatus = phoneState?.optString("playback").orEmpty()
    val phoneHasTrack = phoneTrack != null && !phoneTrack.isNull("surahName")
    val phoneLabel = when (phoneStatus) {
        "playing" -> "PLAYING ON PHONE"
        "paused" -> "PAUSED ON PHONE"
        else -> "PHONE PLAYBACK"
    }

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.background)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 36.dp, vertical = 34.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        when (page) {
            WatchPage.HOME -> {
                HomeHeader(
                    menuOpen = menuOpen,
                    onToggleMenu = { menuOpen = !menuOpen },
                )
                if (menuOpen) {
                    MenuItem(
                        title = "Listen library",
                        detail = "${savedTracks.size} on watch · ${phoneLibrary?.tracks?.size ?: 0} on phone",
                        onClick = {
                            menuOpen = false
                            onNavigate(WatchPage.LIBRARY)
                        },
                    )
                }
                if (phoneHasTrack) {
                    WatchPanel(onClick = { onNavigate(WatchPage.REMOTE) }) {
                        Eyebrow(phoneLabel)
                        Text(
                            phoneTrack?.optString("surahName").orEmpty(),
                            style = MaterialTheme.typography.titleSmall,
                            color = palette.onSurface,
                            fontWeight = FontWeight.Bold,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Text(
                            phoneTrack?.optString("reciterName").orEmpty(),
                            style = MaterialTheme.typography.bodySmall,
                            color = palette.onSurfaceVariant,
                            maxLines = 1,
                            overflow = TextOverflow.Ellipsis,
                        )
                        Spacer(Modifier.height(4.dp))
                        TransportRow(
                            playing = phoneStatus == "playing",
                            enabled = phoneConnected,
                            onPrevious = { onRemoteAction("previous", null) },
                            onPlayPause = {
                                onRemoteAction(if (phoneStatus == "playing") "pause" else "play", null)
                            },
                            onNext = { onRemoteAction("next", null) },
                        )
                    }
                } else {
                    EmptyPanel(
                        if (phoneConnected) "Nothing playing" else "Phone offline",
                        if (phoneConnected) "Tap to open the phone controls." else "Saved watch audio still plays without the phone.",
                        onClick = { onNavigate(WatchPage.REMOTE) },
                    )
                }
                ConnectionBadge(phoneConnected)
                remoteFailure?.let { failure ->
                    Text(failure, color = palette.error, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
                }
                if (failedTransfers.isNotEmpty()) {
                    Text("${failedTransfers.size} transfer${if (failedTransfers.size == 1) "" else "s"} need attention", color = palette.error, style = MaterialTheme.typography.bodySmall)
                }
            }
            WatchPage.LIBRARY -> {
                BackLink("HOME") { onNavigate(WatchPage.HOME) }
                Text("Your audio", style = MaterialTheme.typography.titleMedium, color = palette.onSurface, fontWeight = FontWeight.Bold)
                Text("AVAILABLE AUDIO · ${savedTracks.size}", style = MaterialTheme.typography.labelSmall, color = palette.onSurfaceVariant)
                if (!phoneConnected && phoneLibrary != null) StatusPanel("PHONE OFFLINE", "Saved watch audio is ready. Phone library may be out of date.", palette.secondary)
                if (loading) {
                    CircularProgressIndicator()
                    Text("Syncing library", color = palette.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                } else if (savedTracks.isEmpty() && phoneLibrary == null) {
                    EmptyPanel("Waiting for your phone", "Open Tarteel on the phone to sync its downloaded recitations.")
                } else if (savedTracks.isEmpty() && phoneLibrary?.tracks.isNullOrEmpty()) {
                    EmptyPanel("No downloaded recitations", "Download a recitation in Open Tarteel on your phone, then sync it here.")
                }
                phoneLibrary?.let { snapshot ->
                    if (snapshot.isPartial) {
                        Text("SYNCING PHONE LIBRARY", style = MaterialTheme.typography.labelSmall, color = palette.onSurfaceVariant)
                        androidx.wear.compose.material3.LinearProgressIndicator(
                            progress = {
                                if (snapshot.totalPages > 0) {
                                    (snapshot.receivedPages.toFloat() / snapshot.totalPages).coerceIn(0f, 1f)
                                } else 0f
                            },
                        )
                        Text("${snapshot.tracks.size} recitations received", color = palette.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                    }
                    val savedIds = savedTracks.mapTo(mutableSetOf()) { it.trackId }
                    val phoneOnlyTracks = snapshot.tracks.filter { it.trackId !in savedIds }
                    if (phoneOnlyTracks.isNotEmpty()) {
                        Text("ON YOUR PHONE", style = MaterialTheme.typography.labelSmall, color = palette.onSurfaceVariant)
                    }
                    phoneOnlyTracks.take(12).forEach { track ->
                        val active = pendingTransfer == track.trackId
                        val progress = if (active) transferProgress else null
                        TrackCard(
                            title = track.surahName,
                            subtitle = track.reciterName,
                            status = if (active) {
                                "SENDING${progress?.let { " · ${(it * 100).toInt()}%" }.orEmpty()}"
                            } else {
                                "SEND TO WATCH"
                            },
                            actionGlyph = WatchGlyph.DOWNLOAD,
                            progress = progress,
                            enabled = !active && phoneConnected,
                            onClick = { if (!active) onTransfer(track.trackId) },
                            onAction = { if (!active) onTransfer(track.trackId) },
                        )
                        if (active) {
                            StatusPanel("SENDING TO WATCH", "Keep both devices connected while the audio is transferred.", palette.primary)
                        }
                    }
                    if (snapshot.isPartial) {
                        Text("More recitations are still syncing. Available tracks remain usable.", color = palette.onSurfaceVariant, style = MaterialTheme.typography.bodySmall)
                    }
                }
                if (savedTracks.isNotEmpty()) {
                    Text("SAVED ON WATCH", style = MaterialTheme.typography.labelSmall, color = palette.onSurfaceVariant)
                    savedTracks.forEach { track ->
                        TrackCard(
                            title = track.surahName,
                            subtitle = track.reciterName,
                            status = "ON WATCH · ${formatBytes(track.bytes)}",
                            actionGlyph = WatchGlyph.PLAY,
                            enabled = true,
                            onClick = { onPlayTrack(track) },
                            onAction = { onPlayTrack(track) },
                        )
                    }
                }
                val failure = failedTransfers.firstOrNull { it.watchStatus != "transferring" }
                // A running send must not show the old failure panel for the same track.
                val retryTrackId = timedOutTransfer
                    ?: failure?.trackId?.takeIf { it != pendingTransfer }
                if (retryTrackId != null) {
                    val track = phoneLibrary?.tracks?.firstOrNull { it.trackId == retryTrackId }
                    val failed = failure?.takeIf { it.trackId == retryTrackId }
                    StatusPanel(
                        if (failed?.reason == "storage-full") "NOT ENOUGH WATCH STORAGE" else "TRANSFER PAUSED",
                        if (failed?.reason == "storage-full") "Remove a saved watch recitation, then send this one again." else "Connection to your phone was lost. Reconnect, then retry.",
                        palette.error,
                    )
                    if (track != null && phoneConnected) {
                        WatchButton("Retry transfer") { onRetry(retryTrackId) }
                    }
                }
                if (pendingTransfer != null) {
                    val percent = transferProgress?.let { " ${(it * 100).toInt()}%" }.orEmpty()
                    Text("Sending to watch$percent", style = MaterialTheme.typography.bodySmall, color = palette.onSurfaceVariant, textAlign = TextAlign.Center)
                }
            }
            WatchPage.PLAYER -> {
                BackLink("LIBRARY") { onNavigate(WatchPage.LIBRARY) }
                Eyebrow("SAVED ON WATCH")
                Text(selectedTrack?.surahName ?: "Choose a recitation", style = MaterialTheme.typography.titleMedium, color = palette.onSurface, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
                Text(selectedTrack?.reciterName.orEmpty(), style = MaterialTheme.typography.bodySmall, color = palette.onSurfaceVariant, textAlign = TextAlign.Center, maxLines = 2, overflow = TextOverflow.Ellipsis)
                selectedTrack?.let {
                    Text("${formatBytes(it.bytes)} · stored on this watch", style = MaterialTheme.typography.labelSmall, color = palette.onSurfaceVariant, textAlign = TextAlign.Center)
                }
                WatchPanel {
                    TransportRow(
                        playing = localPlaying,
                        enabled = selectedTrack != null,
                        onPrevious = { onLocalTrackStep(-1) },
                        onPlayPause = { if (localPlaying) onPause() else onResume() },
                        onNext = { onLocalTrackStep(1) },
                    )
                    Spacer(Modifier.height(8.dp))
                    WatchButton("Sound output") { onNavigate(WatchPage.OUTPUT) }
                }
                selectedTrack?.let { track ->
                    WatchButton("Remove from watch") { onRemove(track); onNavigate(WatchPage.LIBRARY) }
                }
            }
            WatchPage.REMOTE -> {
                BackLink("HOME") { onNavigate(WatchPage.HOME) }
                Eyebrow(phoneLabel)
                remoteFailure?.let { failure ->
                    Text(failure, color = palette.error, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
                }
                if (!phoneConnected) {
                    EmptyPanel("Phone unavailable", "Reconnect the paired phone. Watch downloads remain available offline.")
                }
                Text(
                    phoneTrack?.optString("surahName")?.takeIf { !it.isNullOrBlank() } ?: "No active recitation",
                    style = MaterialTheme.typography.titleMedium,
                    color = palette.onSurface,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                Text(
                    phoneTrack?.optString("reciterName")?.takeIf { !it.isNullOrBlank() } ?: "Start playback on your phone",
                    style = MaterialTheme.typography.bodySmall,
                    color = palette.onSurfaceVariant,
                    textAlign = TextAlign.Center,
                    maxLines = 2,
                    overflow = TextOverflow.Ellipsis,
                )
                if (phoneState != null) {
                    Text(
                        phoneStatus.replaceFirstChar { it.uppercase() },
                        style = MaterialTheme.typography.labelSmall,
                        color = if (lastAck?.optString("result") == "rejected") palette.error else palette.primary,
                    )
                }
                TransportRow(
                    playing = phoneStatus == "playing",
                    enabled = phoneConnected,
                    onPrevious = { onRemoteAction("previous", null) },
                    onPlayPause = { onRemoteAction(if (phoneStatus == "playing") "pause" else "play", null) },
                    onNext = { onRemoteAction("next", null) },
                )
                WatchButton("Manage audio on watch") { onNavigate(WatchPage.LIBRARY) }
            }
            WatchPage.OUTPUT -> {
                BackLink("PLAYER") { onNavigate(WatchPage.PLAYER) }
                Eyebrow("SOUND OUTPUT")
                WatchPanel {
                    Text("Choose where audio plays", style = MaterialTheme.typography.titleSmall, color = palette.onSurface, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
                    Text("Wear OS shows outputs currently available to this watch.", style = MaterialTheme.typography.bodySmall, color = palette.onSurfaceVariant, textAlign = TextAlign.Center)
                }
                WatchButton("Open system output chooser") { onChooseOutput() }
                WatchButton("Bluetooth settings") { onOpenBluetooth() }
                Text("If no output is available, playback stays paused until you connect one.", style = MaterialTheme.typography.bodySmall, color = palette.onSurfaceVariant, textAlign = TextAlign.Center)
            }
        }
    }
}

/** Colour roles of one phone palette, taken from the web design tokens. */
private data class WatchTokens(
    val background: Color,
    val surface: Color,
    val surfaceRaised: Color,
    val surfaceSunken: Color,
    val foreground: Color,
    val muted: Color,
    val border: Color,
    val accent: Color,
    val accentSoft: Color,
    val onAccent: Color,
    val mark: Color,
    val danger: Color,
)

private val WARM_LIGHT = WatchTokens(
    background = Color(0xFFF6F2E9),
    surface = Color(0xFFFFFCF6),
    surfaceRaised = Color(0xFFFFFFFF),
    surfaceSunken = Color(0xFFEFEADD),
    foreground = Color(0xFF1A1813),
    muted = Color(0xFF6A6558),
    border = Color(0xFFE3DCCB),
    accent = Color(0xFF0C6B53),
    accentSoft = Color(0xFFDCEBE3),
    onAccent = Color(0xFFFFFCF6),
    mark = Color(0xFF8A6420),
    danger = Color(0xFFB23A2E),
)

private val WARM_DARK = WatchTokens(
    background = Color(0xFF0B110F),
    surface = Color(0xFF121A17),
    surfaceRaised = Color(0xFF18231F),
    surfaceSunken = Color(0xFF0E1512),
    foreground = Color(0xFFEDE9DF),
    muted = Color(0xFFA5A196),
    border = Color(0xFF26332E),
    accent = Color(0xFF63C9A6),
    accentSoft = Color(0xFF14322A),
    onAccent = Color(0xFF06211A),
    mark = Color(0xFFD8B26B),
    danger = Color(0xFFF08A7E),
)

private val CLASSIC_LIGHT = WatchTokens(
    background = Color(0xFFF4F4F5),
    surface = Color(0xFFFFFFFF),
    surfaceRaised = Color(0xFFFFFFFF),
    surfaceSunken = Color(0xFFECECEE),
    foreground = Color(0xFF18181B),
    muted = Color(0xFF71717A),
    border = Color(0xFFE4E4E7),
    accent = Color(0xFF0EA5E9),
    accentSoft = Color(0xFFE0F2FE),
    onAccent = Color(0xFFFFFFFF),
    mark = Color(0xFFA16207),
    danger = Color(0xFFDC2626),
)

private val CLASSIC_DARK = WatchTokens(
    background = Color(0xFF101012),
    surface = Color(0xFF18181B),
    surfaceRaised = Color(0xFF222225),
    surfaceSunken = Color(0xFF0B0B0D),
    foreground = Color(0xFFFAFAFA),
    muted = Color(0xFFA1A1AA),
    border = Color(0xFF27272A),
    accent = Color(0xFF38BDF8),
    accentSoft = Color(0xFF0B2F42),
    onAccent = Color(0xFF06202E),
    mark = Color(0xFFFBBF24),
    danger = Color(0xFFF87171),
)

private val NIGHT_LIGHT = WatchTokens(
    background = Color(0xFFF3F4F1),
    surface = Color(0xFFFFFFFF),
    surfaceRaised = Color(0xFFFFFFFF),
    surfaceSunken = Color(0xFFE9EBE6),
    foreground = Color(0xFF16181A),
    muted = Color(0xFF626862),
    border = Color(0xFFE0E3DC),
    accent = Color(0xFF0B6B52),
    accentSoft = Color(0xFFDCEFE7),
    onAccent = Color(0xFFF7FBF9),
    mark = Color(0xFF7A5718),
    danger = Color(0xFFB0342A),
)

private val NIGHT_DARK = WatchTokens(
    background = Color(0xFF0A0D0C),
    surface = Color(0xFF121614),
    surfaceRaised = Color(0xFF1A201D),
    surfaceSunken = Color(0xFF0D100F),
    foreground = Color(0xFFF1F0EA),
    muted = Color(0xFF9BA097),
    border = Color(0xFF242B27),
    accent = Color(0xFF6FE3B8),
    accentSoft = Color(0xFF12332A),
    onAccent = Color(0xFF04211A),
    mark = Color(0xFFE3C27E),
    danger = Color(0xFFEF8B80),
)

private fun watchTokens(palette: String, dark: Boolean): WatchTokens = when (palette) {
    "classic" -> if (dark) CLASSIC_DARK else CLASSIC_LIGHT
    "night" -> if (dark) NIGHT_DARK else NIGHT_LIGHT
    else -> if (dark) WARM_DARK else WARM_LIGHT
}

@Composable
private fun watchColorScheme(palette: String, dark: Boolean): ColorScheme {
    val tokens = watchTokens(palette, dark)
    return MaterialTheme.colorScheme.copy(
        primary = tokens.accent,
        primaryDim = tokens.accent,
        primaryContainer = tokens.accentSoft,
        onPrimary = tokens.onAccent,
        onPrimaryContainer = tokens.foreground,
        secondary = tokens.mark,
        secondaryDim = tokens.mark,
        secondaryContainer = tokens.surfaceSunken,
        onSecondary = tokens.onAccent,
        onSecondaryContainer = tokens.foreground,
        tertiary = tokens.accent,
        tertiaryDim = tokens.accent,
        tertiaryContainer = tokens.accentSoft,
        onTertiary = tokens.onAccent,
        onTertiaryContainer = tokens.foreground,
        surfaceContainerLow = tokens.surfaceSunken,
        surfaceContainer = tokens.surface,
        surfaceContainerHigh = tokens.surfaceRaised,
        onSurfaceVariant = tokens.muted,
        outline = tokens.muted,
        outlineVariant = tokens.border,
        background = tokens.background,
        onBackground = tokens.foreground,
        onSurface = tokens.foreground,
        error = tokens.danger,
        errorDim = tokens.danger,
        errorContainer = tokens.surfaceSunken,
        onError = tokens.onAccent,
        onErrorContainer = tokens.foreground,
    )
}

@Composable
private fun ConnectionBadge(connected: Boolean) {
    val palette = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .clip(CircleShape)
            .background(if (connected) palette.primaryContainer else palette.surfaceContainerLow)
            .padding(horizontal = 10.dp, vertical = 6.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(6.dp),
    ) {
        Box(Modifier.size(7.dp).background(if (connected) palette.primary else palette.onSurfaceVariant, CircleShape))
        Text(if (connected) "PHONE CONNECTED" else "PHONE OFFLINE", style = MaterialTheme.typography.labelSmall, color = palette.onSurface, fontWeight = FontWeight.SemiBold)
    }
}

@Composable
private fun Eyebrow(text: String) {
    Text(text, style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.onSurfaceVariant, letterSpacing = 0.8.sp)
}

@Composable
private fun BackLink(label: String, onClick: () -> Unit) {
    Text("‹ $label", modifier = Modifier.fillMaxWidth().clickable(onClick = onClick).padding(vertical = 4.dp), style = MaterialTheme.typography.labelSmall, color = MaterialTheme.colorScheme.primary, textAlign = TextAlign.Center)
}

@Composable
private fun WatchPanel(onClick: (() -> Unit)? = null, content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(20.dp))
            .clickable(enabled = onClick != null) { onClick?.invoke() }
            .padding(horizontal = 13.dp, vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) { content() }
}

@Composable
private fun HomeHeader(menuOpen: Boolean, onToggleMenu: () -> Unit) {
    val palette = MaterialTheme.colorScheme
    Row(
        modifier = Modifier.fillMaxWidth(),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(
                "OPEN TARTEEL",
                style = MaterialTheme.typography.labelSmall,
                color = palette.secondary,
                letterSpacing = 1.2.sp,
                maxLines = 1,
            )
            Text(
                "Listen on your wrist",
                style = MaterialTheme.typography.titleSmall,
                color = palette.onSurface,
                fontWeight = FontWeight.Bold,
                maxLines = 1,
                overflow = TextOverflow.Ellipsis,
            )
        }
        GlyphButton(
            glyph = WatchGlyph.MENU,
            size = 32.dp,
            filled = menuOpen,
            label = "Menu",
            onClick = onToggleMenu,
        )
    }
}

@Composable
private fun MenuItem(title: String, detail: String, onClick: () -> Unit) {
    val palette = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(palette.surfaceContainerHigh)
            .border(1.dp, palette.outlineVariant, RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 10.dp, vertical = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        GlyphBadge(WatchGlyph.LIST)
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(1.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = palette.onSurface, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(detail, style = MaterialTheme.typography.bodySmall, color = palette.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
    }
}

@Composable
private fun TrackCard(
    title: String,
    subtitle: String,
    status: String,
    actionGlyph: WatchGlyph,
    enabled: Boolean,
    progress: Float? = null,
    onClick: () -> Unit,
    onAction: () -> Unit,
) {
    val palette = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(15.dp))
            .background(palette.surfaceContainer)
            .border(
                if (progress != null) 2.dp else 1.dp,
                if (progress != null) palette.primary else palette.outlineVariant,
                RoundedCornerShape(15.dp),
            )
            .clickable(enabled = enabled, onClick = onClick)
            .padding(start = 11.dp, end = 8.dp, top = 9.dp, bottom = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = MaterialTheme.typography.bodyMedium, color = palette.onSurface, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = palette.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(status, style = MaterialTheme.typography.labelSmall, color = if (enabled || progress != null) palette.primary else palette.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        if (progress != null) {
            ProgressGlyph(glyph = actionGlyph, progress = progress)
        } else {
            GlyphButton(
                glyph = actionGlyph,
                size = 32.dp,
                enabled = enabled,
                filled = true,
                onClick = onAction,
            )
        }
    }
}

/** Ring border around the glyph that fills as the phone sends the file. */
@Composable
private fun ProgressGlyph(glyph: WatchGlyph, progress: Float) {
    val palette = MaterialTheme.colorScheme
    val size = 34.dp
    Box(Modifier.size(size), contentAlignment = Alignment.Center) {
        Canvas(Modifier.fillMaxSize()) {
            val stroke = 3.dp.toPx()
            val inset = stroke / 2f
            drawCircle(
                color = palette.outlineVariant,
                radius = (this.size.minDimension - stroke) / 2f,
                style = Stroke(stroke),
            )
            drawArc(
                color = palette.primary,
                startAngle = -90f,
                sweepAngle = 360f * progress.coerceIn(0f, 1f),
                useCenter = false,
                topLeft = Offset(inset, inset),
                size = Size(this.size.width - stroke, this.size.height - stroke),
                style = Stroke(stroke, cap = StrokeCap.Round),
            )
        }
        Canvas(Modifier.size(size * 0.38f)) { drawGlyph(glyph, palette.primary) }
    }
}

@Composable
private fun TransportRow(
    playing: Boolean,
    enabled: Boolean,
    onPrevious: () -> Unit,
    onPlayPause: () -> Unit,
    onNext: () -> Unit,
) {
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(10.dp, Alignment.CenterHorizontally),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        GlyphButton(
            glyph = WatchGlyph.PREVIOUS,
            size = 38.dp,
            enabled = enabled,
            label = "Previous",
            onClick = onPrevious,
        )
        GlyphButton(
            glyph = if (playing) WatchGlyph.PAUSE else WatchGlyph.PLAY,
            size = 48.dp,
            enabled = enabled,
            filled = true,
            label = if (playing) "Pause" else "Play",
            onClick = onPlayPause,
        )
        GlyphButton(
            glyph = WatchGlyph.NEXT,
            size = 38.dp,
            enabled = enabled,
            label = "Next",
            onClick = onNext,
        )
    }
}

@Composable
private fun EmptyPanel(
    title: String,
    detail: String,
    onClick: (() -> Unit)? = null,
) {
    WatchPanel(onClick = onClick) {
        GlyphBadge(WatchGlyph.NOTE, size = 34.dp)
        Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, textAlign = TextAlign.Center)
    }
}

@Composable
private fun StatusPanel(title: String, detail: String, tint: Color) {
    WatchPanel {
        Text(title, style = MaterialTheme.typography.labelSmall, color = tint, fontWeight = FontWeight.Bold, textAlign = TextAlign.Center)
        Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurface, textAlign = TextAlign.Center)
    }
}

private fun formatBytes(bytes: Long): String = when {
    bytes >= 1024L * 1024L -> "${bytes / (1024L * 1024L)} MB"
    bytes >= 1024L -> "${bytes / 1024L} KB"
    else -> "$bytes B"
}

@Composable
private fun WatchButton(label: String, onClick: () -> Unit) {
    Button(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
        contentPadding = PaddingValues(horizontal = 12.dp, vertical = 4.dp),
    ) {
        Text(label, textAlign = TextAlign.Center, maxLines = 1, overflow = TextOverflow.Ellipsis)
    }
}

private enum class WatchGlyph { PLAY, PAUSE, PREVIOUS, NEXT, MENU, LIST, DOWNLOAD, NOTE }

@Composable
private fun GlyphButton(
    glyph: WatchGlyph,
    size: Dp = 38.dp,
    enabled: Boolean = true,
    filled: Boolean = false,
    label: String? = null,
    onClick: () -> Unit,
) {
    val palette = MaterialTheme.colorScheme
    val background = when {
        !enabled -> palette.surfaceContainerLow
        filled -> palette.primary
        else -> palette.surfaceContainerHigh
    }
    val tint = when {
        !enabled -> palette.onSurfaceVariant.copy(alpha = 0.45f)
        filled -> palette.onPrimary
        else -> palette.onSurface
    }
    val outline = if (filled || !enabled) Modifier else Modifier.border(1.dp, palette.outlineVariant, CircleShape)
    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(background)
            .then(outline)
            .clickable(enabled = enabled, onClick = onClick)
            .then(if (label == null) Modifier else Modifier.semantics { contentDescription = label }),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(size * 0.44f)) { drawGlyph(glyph, tint) }
    }
}

@Composable
private fun GlyphBadge(glyph: WatchGlyph, size: Dp = 28.dp) {
    val palette = MaterialTheme.colorScheme
    Box(
        modifier = Modifier
            .size(size)
            .clip(CircleShape)
            .background(palette.primaryContainer),
        contentAlignment = Alignment.Center,
    ) {
        Canvas(Modifier.size(size * 0.46f)) { drawGlyph(glyph, palette.primary) }
    }
}

private fun DrawScope.drawGlyph(glyph: WatchGlyph, color: Color) {
    val w = size.width
    val h = size.height
    val bar = w * 0.2f
    val round = CornerRadius(bar / 2f)
    when (glyph) {
        WatchGlyph.PLAY -> drawPath(
            Path().apply {
                moveTo(w * 0.12f, 0f)
                lineTo(w * 0.12f, h)
                lineTo(w * 0.98f, h / 2f)
                close()
            },
            color,
        )
        WatchGlyph.PAUSE -> {
            drawRoundRect(color, Offset(w * 0.06f, 0f), Size(w * 0.32f, h), round)
            drawRoundRect(color, Offset(w * 0.62f, 0f), Size(w * 0.32f, h), round)
        }
        WatchGlyph.PREVIOUS -> {
            drawRoundRect(color, Offset(0f, 0f), Size(bar, h), round)
            drawPath(
                Path().apply {
                    moveTo(w, 0f)
                    lineTo(w, h)
                    lineTo(w * 0.24f, h / 2f)
                    close()
                },
                color,
            )
        }
        WatchGlyph.NEXT -> {
            drawRoundRect(color, Offset(w - bar, 0f), Size(bar, h), round)
            drawPath(
                Path().apply {
                    moveTo(0f, 0f)
                    lineTo(0f, h)
                    lineTo(w * 0.76f, h / 2f)
                    close()
                },
                color,
            )
        }
        WatchGlyph.MENU -> {
            val thickness = h * 0.15f
            listOf(0.1f, 0.42f, 0.74f).forEach { top ->
                drawRoundRect(
                    color,
                    Offset(0f, h * top),
                    Size(w, thickness),
                    CornerRadius(thickness / 2f),
                )
            }
        }
        WatchGlyph.LIST -> {
            val thickness = h * 0.15f
            val corner = CornerRadius(thickness / 2f)
            listOf(0.1f, 0.42f, 0.74f).forEach { top ->
                drawRoundRect(color, Offset(0f, h * top), Size(w * 0.2f, thickness), corner)
                drawRoundRect(color, Offset(w * 0.32f, h * top), Size(w * 0.68f, thickness), corner)
            }
        }
        WatchGlyph.DOWNLOAD -> {
            drawRoundRect(color, Offset(w * 0.42f, 0f), Size(w * 0.16f, h * 0.5f))
            drawPath(
                Path().apply {
                    moveTo(w * 0.2f, h * 0.42f)
                    lineTo(w * 0.8f, h * 0.42f)
                    lineTo(w * 0.5f, h * 0.78f)
                    close()
                },
                color,
            )
            drawRoundRect(color, Offset(0f, h * 0.86f), Size(w, h * 0.14f), round)
        }
        WatchGlyph.NOTE -> {
            drawRoundRect(color, Offset(w * 0.55f, 0f), Size(w * 0.18f, h * 0.72f))
            drawCircle(color, radius = w * 0.26f, center = Offset(w * 0.32f, h * 0.7f))
            drawRoundRect(color, Offset(w * 0.55f, 0f), Size(w * 0.45f, h * 0.18f), round)
        }
    }
}
