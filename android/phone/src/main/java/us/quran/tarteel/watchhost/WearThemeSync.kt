package us.quran.tarteel.watchhost

import android.content.Context
import android.util.Log
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.Wearable
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private const val THEME_PATH = "/watch-companions/v1/theme"

/**
 * Sends the phone theme to the watch, so both devices use the same palette.
 * A theme change on the phone updates the watch without a tap on the watch.
 */
object WearThemeSync {
    fun publish(context: Context, themeJson: String) {
        val theme = runCatching { JSONObject(themeJson) }.getOrNull() ?: return
        if (!isValidTheme(theme)) return
        val payload = theme.toString().toByteArray(Charsets.UTF_8)
        val nodes = Tasks.await(
            Wearable.getNodeClient(context).connectedNodes,
            10,
            TimeUnit.SECONDS,
        )
        nodes.forEach { node ->
            Tasks.await(
                Wearable.getMessageClient(context).sendMessage(node.id, THEME_PATH, payload),
                10,
                TimeUnit.SECONDS,
            )
        }
        Log.i(
            "TarteelPhone",
            "Published theme ${theme.optString("palette")} dark=${theme.optBoolean("dark")}",
        )
    }

    private fun isValidTheme(theme: JSONObject): Boolean {
        val allowed = setOf("version", "type", "palette", "dark", "sentAt")
        val keys = theme.keys()
        while (keys.hasNext()) if (keys.next() !in allowed) return false
        return theme.optInt("version") == 1 &&
            theme.optString("type") == "theme" &&
            theme.optString("palette") in setOf("warm", "classic", "night") &&
            theme.opt("dark") is Boolean
    }
}
