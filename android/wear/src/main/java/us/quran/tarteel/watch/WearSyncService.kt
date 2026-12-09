package us.quran.tarteel.watch

import android.net.Uri
import android.os.StatFs
import android.util.Log
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.DataEvent
import com.google.android.gms.wearable.DataEventBuffer
import com.google.android.gms.wearable.DataMapItem
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import com.google.android.gms.wearable.MessageEvent
import java.io.File
import java.io.FileOutputStream
import java.security.MessageDigest
import java.util.concurrent.Executors
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private const val TRANSFER_PATH_PREFIX = "/watch-companions/v1/transfers/"
private const val LIBRARY_PATH_PREFIX = "/watch-companions/v1/library/"
private const val ACK_PATH = "/watch-companions/v1/ack"
private const val PROGRESS_PATH = "/watch-companions/v1/transfer-progress"
private const val STATE_PATH = "/watch-companions/v1/state"
private const val THEME_PATH = "/watch-companions/v1/theme"
private const val PROGRESS_PREFERENCES = "watch-transfer-progress"
private const val STATE_PREFERENCES = "watch-playback-state"
private const val THEME_PREFERENCES = "watch-theme"
private const val LIBRARY_DIRECTORY = "watch-library"
private const val MIN_FREE_BYTES = 64L * 1024L * 1024L
private const val MAX_TRACK_BYTES = 2L * 1024L * 1024L * 1024L
private val SURAH_ID_PATTERN = Regex("^(?:[1-9]|[1-9][0-9]|10[0-9]|11[0-4])$")

class WearSyncService : WearableListenerService() {
    private val ioExecutor = Executors.newSingleThreadExecutor()
    private val libraryDirectory by lazy {
        File(filesDir, LIBRARY_DIRECTORY).apply { mkdirs() }
    }

    override fun onDataChanged(dataEvents: DataEventBuffer) {
        val changes = dataEvents.mapNotNull { event ->
            if (event.type != DataEvent.TYPE_CHANGED) return@mapNotNull null
            val item = event.dataItem.freeze()
            val path = item.uri.path
            if (path?.startsWith(TRANSFER_PATH_PREFIX) != true &&
                path?.startsWith(LIBRARY_PATH_PREFIX) != true
            ) return@mapNotNull null
            item
        }
        dataEvents.release()
        Log.i("TarteelWear", "Data layer changed: ${changes.size} item(s)")
        changes.forEach { item ->
            ioExecutor.execute {
                when {
                    item.uri.path?.startsWith(TRANSFER_PATH_PREFIX) == true -> receiveTrack(item)
                    item.uri.path?.startsWith(LIBRARY_PATH_PREFIX) == true -> receiveLibrary(item)
                }
            }
        }
    }

    override fun onMessageReceived(messageEvent: MessageEvent) {
        when (messageEvent.path) {
            ACK_PATH -> storeAcknowledgement(messageEvent)
            PROGRESS_PATH -> storeTransferProgress(messageEvent)
            STATE_PATH -> storePlaybackState(messageEvent)
            THEME_PATH -> storeTheme(messageEvent)
        }
    }

    /** Keeps the phone theme so the watch draws the same palette. */
    private fun storeTheme(messageEvent: MessageEvent) {
        val theme = runCatching {
            JSONObject(messageEvent.data.toString(Charsets.UTF_8))
        }.getOrNull() ?: return
        val allowed = setOf("version", "type", "palette", "dark", "sentAt")
        val keys = theme.keys()
        while (keys.hasNext()) if (keys.next() !in allowed) return
        if (theme.optInt("version") != 1 ||
            theme.optString("type") != "theme" ||
            theme.optString("palette") !in setOf("warm", "classic", "night") ||
            theme.opt("dark") !is Boolean
        ) {
            Log.w("TarteelWear", "Rejected phone theme")
            return
        }
        getSharedPreferences(THEME_PREFERENCES, 0).edit()
            .putString("latest", theme.toString())
            .apply()
        Log.i(
            "TarteelWear",
            "Phone theme: ${theme.optString("palette")} dark=${theme.optBoolean("dark")}",
        )
    }

    /** Keeps the last phone playback state so the watch mirrors the phone. */
    private fun storePlaybackState(messageEvent: MessageEvent) {
        val state = runCatching {
            JSONObject(messageEvent.data.toString(Charsets.UTF_8))
        }.getOrNull() ?: return
        if (!isValidPlaybackState(state)) {
            Log.w("TarteelWear", "Rejected phone playback state")
            return
        }
        getSharedPreferences(STATE_PREFERENCES, 0).edit()
            .putString("latest", state.toString())
            .apply()
        Log.i("TarteelWear", "Phone playback state: ${state.optString("playback")}")
    }

    private fun isValidPlaybackState(state: JSONObject): Boolean {
        if (!hasOnlyKeys(
                state,
                setOf(
                    "version",
                    "type",
                    "sessionId",
                    "sequence",
                    "sentAt",
                    "playback",
                    "source",
                    "track",
                    "positionSeconds",
                    "durationSeconds",
                ),
            )
        ) return false
        val track = state.opt("track")
        return state.optInt("version") == 1 &&
            state.optString("type") == "state" &&
            UUID_PATTERN.matches(state.optString("sessionId")) &&
            state.opt("sequence") is Number &&
            DATE_TIME_PATTERN.matches(state.optString("sentAt")) &&
            state.optString("playback") in setOf("idle", "loading", "playing", "paused", "error") &&
            state.optString("source") in setOf("phone", "watch") &&
            (track == null || track == JSONObject.NULL || isValidTrack(track as? JSONObject ?: JSONObject())) &&
            (state.opt("positionSeconds") !is Number ||
                (state.opt("positionSeconds") as Number).toDouble().let { it >= 0 && it.isFinite() }) &&
            (state.opt("durationSeconds") !is Number ||
                (state.opt("durationSeconds") as Number).toDouble().let { it >= 0 && it.isFinite() })
    }

    /** Keeps the newest send progress per track so the screen can draw it. */
    private fun storeTransferProgress(messageEvent: MessageEvent) {
        val progress = runCatching {
            JSONObject(messageEvent.data.toString(Charsets.UTF_8))
        }.getOrNull() ?: return
        val trackId = (progress.opt("trackId") as? String)
            ?.takeIf { it.isNotBlank() && it.length <= 200 }
            ?: return
        val sentBytes = (progress.opt("sentBytes") as? Number)?.toLong()
            ?.takeIf { it >= 0 } ?: return
        val totalBytes = (progress.opt("totalBytes") as? Number)?.toLong()
            ?: return
        if (progress.optInt("version") != 1 ||
            progress.optString("type") != "transfer-progress"
        ) return
        val entry = JSONObject().apply {
            put("trackId", trackId)
            put("sentBytes", sentBytes)
            put("totalBytes", totalBytes)
            put("updatedAt", System.currentTimeMillis())
        }
        getSharedPreferences(PROGRESS_PREFERENCES, 0).edit()
            .putString(trackId, entry.toString())
            .apply()
    }

    private fun storeAcknowledgement(messageEvent: MessageEvent) {
        val acknowledgement = runCatching {
            JSONObject(messageEvent.data.toString(Charsets.UTF_8))
        }.getOrNull() ?: return
        if (acknowledgement.optInt("version") != 1 ||
            acknowledgement.optString("type") != "ack" ||
            !UUID_PATTERN.matches(acknowledgement.optString("commandId")) ||
            !UUID_PATTERN.matches(acknowledgement.optString("sessionId")) ||
            acknowledgement.opt("state") !is JSONObject ||
            acknowledgement.optString("result") !in setOf("accepted", "rejected")
        ) return
        getSharedPreferences("watch-command-acks", 0).edit()
            .putString("latest", acknowledgement.toString())
            .apply()
    }

    private fun receiveLibrary(item: com.google.android.gms.wearable.DataItem) {
        Log.i("TarteelWear", "Library page received: ${item.uri.path}")
        val pageText = item.uri.path?.removePrefix(LIBRARY_PATH_PREFIX) ?: return
        val page = pageText.toIntOrNull()?.takeIf { it >= 0 } ?: run {
            deleteDataItem(item.uri)
            return
        }
        val snapshot = runCatching {
            JSONObject(DataMapItem.fromDataItem(item).dataMap.getString("snapshot") ?: "")
        }.getOrNull() ?: run {
            deleteDataItem(item.uri)
            return
        }
        if (!isValidLibrarySnapshot(snapshot) || snapshot.optInt("page") != page) {
            Log.w("TarteelWear", "Rejected library page $page")
            deleteDataItem(item.uri)
            return
        }

        val phoneLibrary = File(filesDir, "phone-library").apply { mkdirs() }
        if (page == 0) {
            val sessionId = snapshot.optString("sessionId")
            phoneLibrary.listFiles()?.filter { it.extension == "json" }?.forEach { file ->
                val oldSession = runCatching { JSONObject(file.readText()).optString("sessionId") }
                    .getOrDefault(sessionId)
                if (oldSession != sessionId || file.nameWithoutExtension.toIntOrNull()?.let {
                        it >= snapshot.optInt("totalPages")
                    } == true
                ) file.delete()
            }
        }
        File(phoneLibrary, "$page.json").writeText(snapshot.toString())
        Log.i("TarteelWear", "Saved library page $page with ${snapshot.optJSONArray("tracks")?.length() ?: 0} track(s)")
        deleteDataItem(item.uri)
    }

    private fun isValidLibrarySnapshot(snapshot: JSONObject): Boolean {
        if (!hasOnlyKeys(
                snapshot,
                setOf("version", "type", "sessionId", "sequence", "sentAt", "page", "totalPages", "tracks"),
            )
        ) return false
        val tracks = snapshot.optJSONArray("tracks") ?: return false
        val page = snapshot.optInt("page", -1)
        val totalPages = snapshot.optInt("totalPages", -1)
        return snapshot.optInt("version") == 1 &&
            snapshot.optString("type") == "library" &&
            UUID_PATTERN.matches(snapshot.optString("sessionId")) &&
            snapshot.optLong("sequence", -1L) >= 0 &&
            DATE_TIME_PATTERN.matches(snapshot.optString("sentAt")) &&
            page >= 0 && totalPages >= 0 && page < maxOf(totalPages, 1) &&
            tracks.length() <= 50 &&
            (0 until tracks.length()).all { index ->
                isValidLibraryItem(tracks.optJSONObject(index))
            }
    }

    private fun isValidLibraryItem(item: JSONObject?): Boolean {
        if (item == null || !hasOnlyKeys(
                item,
                setOf("trackId", "track", "phoneDownloaded", "watchStatus", "bytes", "transferProgress"),
            )
        ) return false
        val track = item.optJSONObject("track") ?: return false
        val bytes = item.opt("bytes") as? Number ?: return false
        val progress = item.opt("transferProgress")
        val validProgress = progress == null || progress == JSONObject.NULL ||
            (progress is Number && progress.toDouble() in 0.0..1.0)
        return (item.opt("trackId") as? String)?.isNotBlank() == true &&
            isValidTrack(track) &&
            (item.opt("phoneDownloaded") is Boolean) &&
            item.optString("watchStatus") in setOf("not-downloaded", "transferring", "ready", "failed") &&
            bytes.toLong().toDouble() == bytes.toDouble() && bytes.toLong() >= 0 && validProgress
    }

    private fun receiveTrack(item: com.google.android.gms.wearable.DataItem) {
        val transferId = item.uri.path?.removePrefix(TRANSFER_PATH_PREFIX)
            ?.takeIf(UUID_PATTERN::matches) ?: run {
                deleteDataItem(item.uri)
                return
            }
        val dataMap = DataMapItem.fromDataItem(item).dataMap
        val metadata = runCatching { JSONObject(dataMap.getString("metadata") ?: "") }
            .getOrNull() ?: run {
                deleteDataItem(item.uri)
                return
            }
        val asset = dataMap.getAsset("audio") ?: run {
            deleteDataItem(item.uri)
            return
        }
        val trackId = metadata.opt("trackId") as? String ?: run {
            deleteDataItem(item.uri)
            return
        }
        val track = metadata.optJSONObject("track") ?: run {
            deleteDataItem(item.uri)
            return
        }
        if (metadata.toString().length > 8 * 1024 ||
            !hasOnlyKeys(metadata, setOf("transferId", "trackId", "track", "bytes")) ||
            !metadata.has("bytes") ||
            metadata.opt("transferId") != transferId ||
            trackId.isBlank() ||
            !isValidTrack(track)
        ) {
            deleteDataItem(item.uri)
            return
        }

        val fileName = sha256(trackId)
        val audioFile = File(libraryDirectory, "$fileName.audio")
        val metadataFile = File(libraryDirectory, "$fileName.json")
        if (audioFile.isFile && metadataFile.isFile) {
            deleteDataItem(item.uri)
            return
        }

        writeStatus(fileName, metadata, "transferring", "")

        val expectedBytes = when (val bytes = metadata.opt("bytes")) {
            null, JSONObject.NULL -> -1L
            is Number -> bytes.toLong().takeIf { it.toDouble() == bytes.toDouble() } ?: run {
                deleteDataItem(item.uri)
                return
            }
            else -> {
                deleteDataItem(item.uri)
                return
            }
        }
        if (expectedBytes < -1L || expectedBytes > MAX_TRACK_BYTES ||
            (expectedBytes >= 0 && availableBytes() - expectedBytes < MIN_FREE_BYTES)
        ) {
            writeStatus(fileName, metadata, "failed", "storage-full")
            deleteDataItem(item.uri)
            return
        }

        val partialFile = File(libraryDirectory, "$fileName.part")
        try {
            val response = Tasks.await(
                Wearable.getDataClient(this).getFdForAsset(asset),
                2,
                TimeUnit.MINUTES,
            )
            val copiedBytes = try {
                response.inputStream.use { input ->
                    FileOutputStream(partialFile, false).use { output ->
                        val buffer = ByteArray(32 * 1024)
                        var total = 0L
                        while (true) {
                            val count = input.read(buffer)
                            if (count < 0) break
                            if (total + count > MAX_TRACK_BYTES ||
                                availableBytes() - count < MIN_FREE_BYTES ||
                                (expectedBytes >= 0 && total + count > expectedBytes)
                            ) throw IllegalStateException("Insufficient watch storage")
                            output.write(buffer, 0, count)
                            total += count
                        }
                        output.fd.sync()
                        total
                    }
                }
            } finally {
                response.release()
            }

            if (copiedBytes == 0L ||
                (expectedBytes >= 0 && copiedBytes != expectedBytes) ||
                !partialFile.renameTo(audioFile)
            ) {
                partialFile.delete()
                writeStatus(fileName, metadata, "failed", "transfer-failed")
                deleteDataItem(item.uri)
                return
            }
            metadata.put("bytes", copiedBytes)
            metadataFile.writeText(metadata.toString())
            deleteStatus(fileName)
            deleteDataItem(item.uri)
        } catch (_: Exception) {
            partialFile.delete()
            audioFile.delete()
            writeStatus(fileName, metadata, "failed", "transfer-failed")
            deleteDataItem(item.uri)
        }
    }

    private fun isValidTrack(track: JSONObject): Boolean {
        if (!hasOnlyKeys(
                track,
                setOf("reciterId", "moshafId", "surahId", "surahName", "reciterName", "hasTimings"),
            )
        ) return false
        val reciterId = track.opt("reciterId") as? String ?: return false
        val moshafId = track.opt("moshafId") as? String ?: return false
        val surahId = track.opt("surahId") as? String ?: return false
        val surahName = track.opt("surahName") as? String ?: return false
        val reciterName = track.opt("reciterName") as? String ?: return false
        return reciterId.isNotBlank() &&
            moshafId.isNotBlank() &&
            SURAH_ID_PATTERN.matches(surahId) &&
            surahName.isNotBlank() && surahName.length <= 120 &&
            reciterName.isNotBlank() && reciterName.length <= 160 &&
            track.opt("hasTimings") is Boolean
    }

    private fun hasOnlyKeys(json: JSONObject, allowed: Set<String>): Boolean {
        val keys = json.keys()
        while (keys.hasNext()) if (keys.next() !in allowed) return false
        return true
    }

    private fun availableBytes(): Long = StatFs(libraryDirectory.path).availableBytes

    private fun writeStatus(fileName: String, metadata: JSONObject, status: String, reason: String) {
        JSONObject().apply {
            put("trackId", metadata.optString("trackId"))
            put("track", metadata.optJSONObject("track"))
            put("watchStatus", status)
            put("reason", reason)
            put("updatedAt", System.currentTimeMillis())
        }.let { File(libraryDirectory, "$fileName.status.json").writeText(it.toString()) }
    }

    private fun deleteStatus(fileName: String) {
        File(libraryDirectory, "$fileName.status.json").delete()
    }

    private fun deleteDataItem(uri: Uri) {
        runCatching { Tasks.await(Wearable.getDataClient(this).deleteDataItems(uri), 30, TimeUnit.SECONDS) }
    }

    private fun sha256(value: String): String = MessageDigest.getInstance("SHA-256")
        .digest(value.toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }

    override fun onDestroy() {
        ioExecutor.shutdownNow()
        super.onDestroy()
    }

    private companion object {
        val UUID_PATTERN = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")
        val DATE_TIME_PATTERN = Regex("^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d+)?(?:Z|[+-]\\d\\d:\\d\\d)$")
    }
}
