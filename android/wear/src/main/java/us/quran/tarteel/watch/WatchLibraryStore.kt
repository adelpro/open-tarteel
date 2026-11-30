package us.quran.tarteel.watch

import android.content.Context
import android.os.StatFs
import java.io.File
import java.security.MessageDigest
import org.json.JSONObject

data class SavedWatchTrack(
    val trackId: String,
    val surahId: String,
    val surahName: String,
    val reciterName: String,
    val audioFile: File,
    val bytes: Long,
    val hasTimings: Boolean,
)

data class FailedWatchTransfer(
    val trackId: String,
    val surahName: String,
    val reciterName: String,
    val reason: String,
    val watchStatus: String,
)

data class PhoneLibraryTrack(
    val trackId: String,
    val surahId: String,
    val surahName: String,
    val reciterName: String,
    val bytes: Long,
    val hasTimings: Boolean,
    val watchStatus: String,
)

data class PhoneLibrarySnapshot(
    val sessionId: String,
    val totalPages: Int,
    val receivedPages: Int,
    val tracks: List<PhoneLibraryTrack>,
) {
    val isPartial: Boolean get() = totalPages > receivedPages
}

/** Read and remove only the watch's private copies; phone downloads are separate. */
class WatchLibraryStore(context: Context) {
    private val directory = File(context.filesDir, "watch-library").apply { mkdirs() }
    private val phoneLibraryDirectory = File(context.filesDir, "phone-library").apply { mkdirs() }

    fun savedTracks(): List<SavedWatchTrack> = directory.listFiles()
        .orEmpty()
        .asSequence()
        .filter { it.extension == "json" && !it.name.endsWith(".status.json") }
        .mapNotNull(::readTrack)
        .sortedBy { it.surahId.toIntOrNull() ?: Int.MAX_VALUE }
        .toList()

    fun failedTransfers(): List<FailedWatchTransfer> = directory.listFiles()
        .orEmpty()
        .filter { it.name.endsWith(".status.json") }
        .mapNotNull(::readFailure)

    fun phoneLibrary(): PhoneLibrarySnapshot? {
        val pages = phoneLibraryDirectory.listFiles()
            .orEmpty()
            .filter { it.extension == "json" }
            .mapNotNull { file ->
                runCatching { file.nameWithoutExtension.toInt() to JSONObject(file.readText()) }
                    .getOrNull()
            }
        val firstPage = pages.firstOrNull { it.first == 0 }?.second ?: return null
        val sessionId = firstPage.optString("sessionId")
        val totalPages = firstPage.optInt("totalPages")
        val currentPages = pages
            .filter { (page, snapshot) ->
                snapshot.optString("sessionId") == sessionId &&
                    (totalPages == 0 && page == 0 || page in 0 until totalPages)
            }
        val tracks = currentPages.flatMap { (_, snapshot) ->
            val items = snapshot.optJSONArray("tracks") ?: return@flatMap emptyList()
            (0 until items.length()).mapNotNull { index ->
                val item = items.optJSONObject(index) ?: return@mapNotNull null
                val track = item.optJSONObject("track") ?: return@mapNotNull null
                runCatching {
                    PhoneLibraryTrack(
                        trackId = item.getString("trackId"),
                        surahId = track.getString("surahId"),
                        surahName = track.getString("surahName"),
                        reciterName = track.getString("reciterName"),
                        bytes = item.optLong("bytes"),
                        hasTimings = track.optBoolean("hasTimings"),
                        watchStatus = item.optString("watchStatus"),
                    )
                }.getOrNull()
            }
        }
        return PhoneLibrarySnapshot(sessionId, totalPages, currentPages.size, tracks)
    }

    fun availableBytes(): Long = StatFs(directory.path).availableBytes

    fun removeTrack(trackId: String): Boolean {
        val fileName = sha256(trackId)
        val audioRemoved = File(directory, "$fileName.audio").delete()
        File(directory, "$fileName.json").delete()
        File(directory, "$fileName.status.json").delete()
        return audioRemoved
    }

    private fun readTrack(metadataFile: File): SavedWatchTrack? = runCatching {
        val metadata = JSONObject(metadataFile.readText())
        val track = metadata.getJSONObject("track")
        val trackId = metadata.getString("trackId")
        val audioFile = File(directory, "${sha256(trackId)}.audio")
        if (!audioFile.isFile) return null
        SavedWatchTrack(
            trackId = trackId,
            surahId = track.getString("surahId"),
            surahName = track.getString("surahName"),
            reciterName = track.getString("reciterName"),
            audioFile = audioFile,
            bytes = audioFile.length(),
            hasTimings = track.optBoolean("hasTimings"),
        )
    }.getOrNull()

    private fun readFailure(statusFile: File): FailedWatchTransfer? = runCatching {
        val status = JSONObject(statusFile.readText())
        val track = status.getJSONObject("track")
        FailedWatchTransfer(
            trackId = status.getString("trackId"),
            surahName = track.getString("surahName"),
            reciterName = track.getString("reciterName"),
            reason = status.optString("reason"),
            watchStatus = status.optString("watchStatus"),
        )
    }.getOrNull()

    private fun sha256(value: String): String = MessageDigest.getInstance("SHA-256")
        .digest(value.toByteArray(Charsets.UTF_8))
        .joinToString("") { "%02x".format(it) }
}
