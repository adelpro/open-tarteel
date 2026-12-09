package us.quran.tarteel.watchhost

import android.content.Context
import android.util.Log
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.Wearable
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private const val STATE_PATH = "/watch-companions/v1/state"

/**
 * Pushes the phone playback state to the watch. The watch mirrors the phone
 * right after a play, pause or surah change, without a watch command first.
 */
object WearPlaybackState {
    fun publish(context: Context, stateJson: String) {
        val state = runCatching { JSONObject(stateJson) }.getOrNull() ?: return
        if (!isValidState(state)) return
        val payload = state.toString().toByteArray(Charsets.UTF_8)
        val nodes = Tasks.await(
            Wearable.getNodeClient(context).connectedNodes,
            10,
            TimeUnit.SECONDS,
        )
        nodes.forEach { node ->
            Tasks.await(
                Wearable.getMessageClient(context).sendMessage(node.id, STATE_PATH, payload),
                10,
                TimeUnit.SECONDS,
            )
        }
        Log.i("TarteelPhone", "Published phone playback state: ${state.optString("playback")}")
    }

    /** Only the small, expected fields reach the Data Layer. */
    private fun isValidState(state: JSONObject): Boolean {
        val allowed = setOf(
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
        )
        val keys = state.keys()
        while (keys.hasNext()) if (keys.next() !in allowed) return false
        if (state.optInt("version") != 1 || state.optString("type") != "state") return false
        if (!UUID_PATTERN.matches(state.optString("sessionId"))) return false
        if (state.opt("sequence") !is Number) return false
        if (state.optString("sentAt").isBlank()) return false
        if (state.optString("playback") !in
            setOf("idle", "loading", "playing", "paused", "error")
        ) return false
        if (state.optString("source") !in setOf("phone", "watch")) return false
        val track = state.opt("track")
        if (track != null && track != JSONObject.NULL && track !is JSONObject) return false
        val trackObject = track as? JSONObject ?: return true
        return trackObject.optString("surahName").length <= 120
    }

    private val UUID_PATTERN =
        Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")
}
