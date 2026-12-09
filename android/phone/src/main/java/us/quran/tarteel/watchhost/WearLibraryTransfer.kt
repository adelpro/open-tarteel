package us.quran.tarteel.watchhost

import android.content.Context
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import java.util.concurrent.TimeUnit
import java.util.regex.Pattern
import org.json.JSONArray
import org.json.JSONObject

private const val LIBRARY_PATH = "/watch-companions/v1/library"
private val UUID_PATTERN = Pattern.compile(
    "^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$",
)
private val SURAH_ID_PATTERN = Pattern.compile("^(?:[1-9]|[1-9][0-9]|10[0-9]|11[0-4])$")

/** Validates and publishes one small library page over the Wear OS Data Layer. */
object WearLibraryTransfer {
    fun publish(context: Context, snapshotJson: String) {
        require(snapshotJson.length <= 64 * 1024)
        val snapshot = JSONObject(snapshotJson)
        require(isValidSnapshot(snapshot))
        val page = snapshot.getInt("page")
        val request = PutDataMapRequest.create("$LIBRARY_PATH/$page").apply {
            dataMap.putString("snapshot", snapshot.toString())
        }.asPutDataRequest().setUrgent()
        Tasks.await(Wearable.getDataClient(context).putDataItem(request), 30, TimeUnit.SECONDS)
    }

    private fun isValidSnapshot(snapshot: JSONObject): Boolean {
        if (!hasOnlyKeys(
                snapshot,
                setOf("version", "type", "sessionId", "sequence", "sentAt", "page", "totalPages", "tracks"),
            )
        ) return false
        val sessionId = snapshot.opt("sessionId") as? String ?: return false
        val sequence = snapshot.opt("sequence") as? Number ?: return false
        val sentAt = snapshot.opt("sentAt") as? String ?: return false
        val page = snapshot.opt("page") as? Number ?: return false
        val totalPages = snapshot.opt("totalPages") as? Number ?: return false
        val tracks = snapshot.optJSONArray("tracks") ?: return false
        if (snapshot.optInt("version") != 1 || snapshot.optString("type") != "library" ||
            !UUID_PATTERN.matcher(sessionId).matches() ||
            !isInteger(sequence) || sequence.toLong() < 0 ||
            !DATE_TIME_PATTERN.matcher(sentAt).matches() ||
            !isInteger(page) || page.toInt() < 0 ||
            !isInteger(totalPages) || totalPages.toInt() < 0 ||
            tracks.length() > 50 ||
            (totalPages.toInt() == 0 && page.toInt() != 0) ||
            (totalPages.toInt() > 0 && page.toInt() >= totalPages.toInt())
        ) return false
        return (0 until tracks.length()).all { index -> isValidLibraryItem(tracks.optJSONObject(index)) }
    }

    private fun isValidLibraryItem(item: JSONObject?): Boolean {
        if (item == null || !hasOnlyKeys(
                item,
                setOf("trackId", "track", "phoneDownloaded", "watchStatus", "bytes", "transferProgress"),
            )
        ) return false
        val trackId = item.opt("trackId") as? String ?: return false
        val track = item.optJSONObject("track") ?: return false
        val bytes = item.opt("bytes") as? Number ?: return false
        val status = item.opt("watchStatus") as? String ?: return false
        val phoneDownloaded = item.opt("phoneDownloaded") as? Boolean ?: return false
        val progress = item.opt("transferProgress")
        return trackId.isNotBlank() && isValidTrack(track) &&
            bytes.toLong().toDouble() == bytes.toDouble() && bytes.toLong() >= 0 &&
            status in setOf("not-downloaded", "transferring", "ready", "failed") &&
            phoneDownloaded &&
            (progress == null || progress == JSONObject.NULL ||
                (progress is Number && progress.toDouble() in 0.0..1.0))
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
        return reciterId.isNotBlank() && moshafId.isNotBlank() &&
            SURAH_ID_PATTERN.matcher(surahId).matches() &&
            surahName.isNotBlank() && surahName.length <= 120 &&
            reciterName.isNotBlank() && reciterName.length <= 160 &&
            track.opt("hasTimings") is Boolean
    }

    private fun hasOnlyKeys(json: JSONObject, allowed: Set<String>): Boolean {
        val keys = json.keys()
        while (keys.hasNext()) if (keys.next() !in allowed) return false
        return true
    }

    private fun isInteger(value: Number): Boolean = value.toLong().toDouble() == value.toDouble()

    private val DATE_TIME_PATTERN = Pattern.compile(
        "^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d+)?(?:Z|[+-]\\d\\d:\\d\\d)$",
    )
}
