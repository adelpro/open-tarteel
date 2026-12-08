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
import androidx.compose.runtime.getValue
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.text.style.TextAlign
import androidx.compose.ui.graphics.vector.VectorAsset
import androidx.compose.ui.unit.dp

import androidx.compose.ui.text.font.FontWeight
import androidx.compose.ui.text.style.TextOverflow
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp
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
    private var pendingRemoteCommandId by mutableStateOf<String?>(null)
    private var pendingRemoteStartedAt = 0L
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
                    pendingRemoteCommandId = pendingRemoteCommandId,
                    latestCommandId = pendingCommandId,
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
        if (pendingRemoteCommandId != null &&
            lastAck?.optString("commandId") == pendingRemoteCommandId
        ) {
            pendingRemoteCommandId = null
        } else if (pendingRemoteCommandId != null &&
            System.currentTimeMillis() - pendingRemoteStartedAt > 15_000L
        ) {
            lastAck = JSONObject()
                .put("commandId", pendingRemoteCommandId)
                .put("result", "rejected")
                .put("reason", "unavailable")
            pendingRemoteCommandId = null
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
        // Playback remote control must not depend on a downloaded-library page
        // having arrived first. The phone accepts any valid v1 session UUID.
        val sessionId = phoneLibrary?.sessionId ?: getOrCreateCommandSessionId()
        val commandId = UUID.randomUUID().toString()
        pendingCommandId = commandId
        if (action != "transfer-track") {
            pendingRemoteCommandId = commandId
            pendingRemoteStartedAt = System.currentTimeMillis()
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
                    lastAck = JSONObject()
                        .put("commandId", commandId)
                        .put("result", "rejected")
                        .put("reason", "unavailable")
                    if (action == "transfer-track") pendingTransfer = null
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
    timedOutTransfer: String?,
    lastAck: JSONObject?,
    pendingRemoteCommandId: String?,
    latestCommandId: String?,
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
    val palette = MaterialTheme.colorScheme
    val phoneState = lastAck?.optJSONObject("state")
    val phoneTrack = phoneState?.optJSONObject("track")
    val phoneStatus = phoneState?.optString("playback").orEmpty()
    val phoneHasTrack = phoneTrack != null && !phoneTrack.isNull("surahName")

    Column(
        modifier = Modifier
            .fillMaxSize()
            .background(palette.background)
            .verticalScroll(rememberScrollState())
            .padding(horizontal = 18.dp, vertical = 16.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(9.dp),
    ) {
        when (page) {
            WatchPage.HOME -> {
                Text(
                    "OPEN TARTEEL",
                    style = MaterialTheme.typography.labelSmall,
                    color = palette.secondary,
                    letterSpacing = 1.2.sp,
                    textAlign = TextAlign.Center,
                )
                Text(
                    "Listen on your wrist",
                    style = MaterialTheme.typography.titleMedium,
                    color = palette.onSurface,
                    fontWeight = FontWeight.Bold,
                    textAlign = TextAlign.Center,
                )
                ConnectionBadge(phoneConnected)
                if (phoneHasTrack) {
                    WatchPanel {
                        Eyebrow("PLAYING ON PHONE")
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
                            enabled = phoneConnected && pendingRemoteCommandId == null,
                            onPrevious = { onRemoteAction("previous", null) },
                            onPlayPause = {
                                onRemoteAction(if (phoneStatus == "playing") "pause" else "play", null)
                            },
                            onNext = { onRemoteAction("next", null) },
                        )
                    }
                }
                WatchActionCard(
                    title = "Watch library",
                    detail = "${savedTracks.size} saved · ${phoneLibrary?.tracks?.size ?: 0} on phone",
                    trailing = "›",
                    onClick = { onNavigate(WatchPage.LIBRARY) },
                )
                WatchActionCard(
                    title = "Phone playback",
                    detail = if (phoneConnected) "Control the recitation on your phone" else "Reconnect your phone to use remote controls",
                    trailing = "›",
                    onClick = { onNavigate(WatchPage.REMOTE) },
                )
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
                        TrackCard(
                            title = track.surahName,
                            subtitle = track.reciterName,
                            status = if (active) "SENDING" else "SEND TO WATCH",
                            actionLabel = if (active) "…" else "↓",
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
                            actionLabel = "▶",
                            enabled = true,
                            onClick = { onPlayTrack(track) },
                            onAction = { onPlayTrack(track) },
                        )
                    }
                }
                val failure = failedTransfers.firstOrNull { it.watchStatus != "transferring" }
                val retryTrackId = timedOutTransfer ?: failure?.trackId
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
                    Text("Waiting for watch confirmation", style = MaterialTheme.typography.bodySmall, color = palette.onSurfaceVariant, textAlign = TextAlign.Center)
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
                Eyebrow(if (phoneHasTrack) "PLAYING ON PHONE" else "PHONE PLAYBACK")
                if (!phoneConnected) {
                    EmptyPanel("Phone unavailable", "Reconnect the paired phone. Watch downloads remain available offline.")
                } else if (pendingRemoteCommandId != null) {
                    StatusPanel("WAITING FOR PHONE", "Your control was sent. Waiting for the phone to confirm it.", palette.primary)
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
                    enabled = phoneConnected && pendingRemoteCommandId == null,
                    onPrevious = { onRemoteAction("previous", null) },
                    onPlayPause = { onRemoteAction(if (phoneStatus == "playing") "pause" else "play", null) },
                    onNext = { onRemoteAction("next", null) },
                )
                WatchButton("Manage audio on watch") { onNavigate(WatchPage.LIBRARY) }
                lastAck?.takeIf { it.optString("commandId") == latestCommandId && it.optString("result") == "rejected" }?.let { ack ->
                    Text("Phone did not accept the command · ${ack.optString("reason")}", color = palette.error, style = MaterialTheme.typography.bodySmall, textAlign = TextAlign.Center)
                }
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
private fun WatchPanel(content: @Composable () -> Unit) {
    Column(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(20.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(20.dp))
            .padding(horizontal = 13.dp, vertical = 12.dp),
        horizontalAlignment = Alignment.CenterHorizontally,
        verticalArrangement = Arrangement.spacedBy(5.dp),
    ) { content() }
}

@Composable
private fun WatchActionCard(title: String, detail: String, trailing: String, onClick: () -> Unit) {
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(16.dp))
            .background(MaterialTheme.colorScheme.surfaceContainer)
            .border(1.dp, MaterialTheme.colorScheme.outlineVariant, RoundedCornerShape(16.dp))
            .clickable(onClick = onClick)
            .padding(horizontal = 13.dp, vertical = 12.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = MaterialTheme.typography.titleSmall, color = MaterialTheme.colorScheme.onSurface, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(detail, style = MaterialTheme.typography.bodySmall, color = MaterialTheme.colorScheme.onSurfaceVariant, maxLines = 2, overflow = TextOverflow.Ellipsis)
        }
        Text(trailing, color = MaterialTheme.colorScheme.primary, style = MaterialTheme.typography.titleMedium, fontWeight = FontWeight.Bold)
    }
}

@Composable
private fun TrackCard(
    title: String,
    subtitle: String,
    status: String,
    actionLabel: String,
    enabled: Boolean,
    onClick: () -> Unit,
    onAction: () -> Unit,
) {
    val palette = MaterialTheme.colorScheme
    Row(
        modifier = Modifier
            .fillMaxWidth()
            .clip(RoundedCornerShape(15.dp))
            .background(palette.surfaceContainer)
            .border(1.dp, palette.outlineVariant, RoundedCornerShape(15.dp))
            .clickable(enabled = enabled, onClick = onClick)
            .padding(start = 11.dp, end = 7.dp, top = 9.dp, bottom = 9.dp),
        verticalAlignment = Alignment.CenterVertically,
        horizontalArrangement = Arrangement.spacedBy(7.dp),
    ) {
        Column(Modifier.weight(1f), verticalArrangement = Arrangement.spacedBy(2.dp)) {
            Text(title, style = MaterialTheme.typography.bodyMedium, color = palette.onSurface, fontWeight = FontWeight.SemiBold, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(subtitle, style = MaterialTheme.typography.bodySmall, color = palette.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
            Text(status, style = MaterialTheme.typography.labelSmall, color = if (enabled) palette.primary else palette.onSurfaceVariant, maxLines = 1, overflow = TextOverflow.Ellipsis)
        }
        Button(
            onClick = onAction,
            enabled = enabled,
            contentPadding = PaddingValues(horizontal = 7.dp, vertical = 2.dp),
        ) { Text(actionLabel, color = palette.onPrimary, textAlign = TextAlign.Center) }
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
    val palette = MaterialTheme.colorScheme
    val iconPalette = if (enabled) palette.onPrimary else palette.onSurfaceVariant
    Row(
        modifier = Modifier.fillMaxWidth(),
        horizontalArrangement = Arrangement.spacedBy(6.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        IconButton(onClick = onPrevious, enabled = enabled) {
            Icon(
                imageVector = Icons.Outlined.Previous,
                contentDescription = null,
                tint = iconPalette
            )
        }
        IconButton(onClick = onPlayPause, enabled = enabled) {
            Icon(
                imageVector = if (playing) Icons.Outlined.Pause else Icons.Outlined.PlayArrow,
                contentDescription = null,
                tint = iconPalette
            )
        }
        IconButton(onClick = onNext, enabled = enabled) {
            Icon(
                imageVector = Icons.Outlined.Next,
                contentDescription = null,
                tint = iconPalette
            )
        }
    }
}

@Composable
private fun EmptyPanel(title: String, detail: String) {
    WatchPanel {
        Icon(
            imageVector = Icons.Outlined.Music,
            contentDescription = null,
            tint = MaterialTheme.colorScheme.secondary,
            modifier = Modifier.size(32.dp)
        )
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
        Text(label, textAlign = TextAlign.Center)
    }
}

@Composable
private fun IconWatchButton(icon: ImageVector, contentDescription: String?, onClick: () -> Unit) {
    IconButton(
        onClick = onClick,
        modifier = Modifier.fillMaxWidth(),
    ) {
        Icon(
            imageVector = icon,
            contentDescription = contentDescription,
            tint = MaterialTheme.colorScheme.onPrimary
        )
    }
}
