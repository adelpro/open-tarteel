package us.quran.tarteel.watchhost

import android.content.Context
import android.os.Handler
import android.os.Looper
import android.util.Log
import com.google.android.gms.wearable.MessageEvent
import com.google.android.gms.wearable.Wearable
import com.google.android.gms.wearable.WearableListenerService
import java.util.concurrent.ConcurrentHashMap
import org.json.JSONObject

private const val COMMAND_PATH = "/watch-companions/v1/command"
private const val ACK_PATH = "/watch-companions/v1/ack"
private val UUID_PATTERN = Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")
private val DATE_TIME_PATTERN = Regex("^\\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d(?:\\.\\d+)?(?:Z|[+-]\\d\\d:\\d\\d)$")

class PhoneWearCommandService : WearableListenerService() {
    override fun onMessageReceived(messageEvent: MessageEvent) {
        if (messageEvent.path != COMMAND_PATH) return
        Log.i("TarteelWear", "Received watch command on $COMMAND_PATH")
        val commandJson = messageEvent.data.toString(Charsets.UTF_8)
        val command = runCatching { JSONObject(commandJson) }.getOrNull() ?: return
        if (!isValidCommand(command)) return
        Log.i("TarteelWear", "Validated watch command ${command.optString("action")}")
        WearCommandReplies.dispatch(this, messageEvent.sourceNodeId, commandJson)
    }

    private fun isValidCommand(command: JSONObject): Boolean {
        if (!hasOnlyKeys(
                command,
                setOf("version", "type", "sessionId", "commandId", "issuedAt", "action", "positionSeconds", "trackId"),
            )
        ) return false
        val sessionId = command.opt("sessionId") as? String ?: return false
        val commandId = command.opt("commandId") as? String ?: return false
        val issuedAt = command.opt("issuedAt") as? String ?: return false
        val action = command.opt("action") as? String ?: return false
        val position = command.opt("positionSeconds")
        val trackId = command.opt("trackId")
        if (command.optInt("version") != 1 || command.optString("type") != "command" ||
            !UUID_PATTERN.matches(sessionId) || !UUID_PATTERN.matches(commandId) ||
            !DATE_TIME_PATTERN.matches(issuedAt) ||
            action !in setOf("play", "pause", "next", "previous", "seek", "transfer-track")
        ) return false
        if (action == "seek") {
            if (position !is Number || position.toDouble() !in 0.0..86400.0) return false
        } else if (position != null) return false
        if (action == "transfer-track") {
            if (trackId !is String || trackId.isBlank()) return false
        } else if (trackId != null) return false
        return true
    }

    private fun hasOnlyKeys(json: JSONObject, allowed: Set<String>): Boolean {
        val keys = json.keys()
        while (keys.hasNext()) if (keys.next() !in allowed) return false
        return true
    }
}

object WearCommandReplies {
    private const val PREFERENCES = "watch-command-acks"
    private val pending = ConcurrentHashMap<String, String>()
    private val timeoutHandler = Handler(Looper.getMainLooper())

    fun dispatch(context: PhoneWearCommandService, nodeId: String, commandJson: String) {
        val command = JSONObject(commandJson)
        val commandId = command.getString("commandId")
        val saved = context.getSharedPreferences(PREFERENCES, 0).getString(commandId, null)
        if (saved != null) {
            send(context, nodeId, saved)
            return
        }
        if (pending.putIfAbsent(commandId, nodeId) != null) return

        if (!PhoneActivity.forwardWatchCommand(commandJson)) {
            rejectUnavailable(context, nodeId, command)
            return
        }
        val timeoutMs = if (command.optString("action") == "transfer-track") 10 * 60_000L else 30_000L
        timeoutHandler.postDelayed({
            if (pending.remove(commandId) != null) rejectUnavailable(context, nodeId, command)
        }, timeoutMs)
    }

    fun reply(context: PhoneActivity, ackJson: String) {
        val ack = runCatching { JSONObject(ackJson) }.getOrNull() ?: return
        val commandId = ack.opt("commandId") as? String ?: return
        if (!UUID_PATTERN.matches(commandId) ||
            ack.optInt("version") != 1 || ack.optString("type") != "ack" ||
            ack.opt("state") !is JSONObject
        ) return
        val nodeId = pending.remove(commandId) ?: return
        Log.i("TarteelWear", "Returning command acknowledgement to watch")
        val prefs = context.getSharedPreferences(PREFERENCES, 0)
        prefs.edit().putString(commandId, ack.toString()).apply()
        send(context, nodeId, ack.toString())
    }

    private fun rejectUnavailable(
        context: PhoneWearCommandService,
        nodeId: String,
        command: JSONObject,
    ) {
        val sessionId = command.optString("sessionId")
        val commandId = command.optString("commandId")
        val now = java.time.Instant.now().toString()
        val state = JSONObject().apply {
            put("version", 1)
            put("type", "state")
            put("sessionId", sessionId)
            put("sequence", 0)
            put("sentAt", now)
            put("playback", "idle")
            put("source", "phone")
            put("track", JSONObject.NULL)
            put("positionSeconds", JSONObject.NULL)
            put("durationSeconds", JSONObject.NULL)
        }
        val ack = JSONObject().apply {
            put("version", 1)
            put("type", "ack")
            put("sessionId", sessionId)
            put("commandId", commandId)
            put("result", "rejected")
            put("reason", "unavailable")
            put("state", state)
        }.toString()
        pending.remove(commandId)
        context.getSharedPreferences(PREFERENCES, 0).edit().putString(commandId, ack).apply()
        send(context, nodeId, ack)
    }

    private fun send(context: Context, nodeId: String, ackJson: String) {
        Wearable.getMessageClient(context).sendMessage(nodeId, ACK_PATH, ackJson.toByteArray())
    }
}
