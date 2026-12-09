package us.quran.tarteel.watchhost

import android.content.Context
import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.Asset
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import java.io.File
import java.time.Instant
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private const val TRACKS_PATH = "/watch-companions/v1/transfers"
private const val PROGRESS_PATH = "/watch-companions/v1/transfer-progress"

/** Sends audio as a Wear OS Data Layer asset; metadata remains a small data map. */
object WearTrackTransfer {
    /** Small progress message per chunk batch; the audio stays in the asset. */
    fun reportProgress(
        context: Context,
        trackId: String,
        sentBytes: Long,
        totalBytes: Long,
    ) {
        val payload = JSONObject().apply {
            put("version", 1)
            put("type", "transfer-progress")
            put("trackId", trackId)
            put("sentBytes", sentBytes)
            put("totalBytes", totalBytes)
            put("sentAt", Instant.now().toString())
        }.toString().toByteArray(Charsets.UTF_8)
        val nodes = Tasks.await(
            Wearable.getNodeClient(context).connectedNodes,
            10,
            TimeUnit.SECONDS,
        )
        nodes.forEach { node ->
            Wearable.getMessageClient(context)
                .sendMessage(node.id, PROGRESS_PATH, payload)
        }
    }

    fun send(context: Context, filesDirectory: File, transferId: String) {
        val stagingDirectory = File(filesDirectory, "watch-staging")
        val audioFile = File(stagingDirectory, "$transferId.audio")
        val metadataFile = File(stagingDirectory, "$transferId.json")
        require(audioFile.isFile && metadataFile.isFile)

        try {
            val metadata = JSONObject(metadataFile.readText())
            val request = PutDataMapRequest.create("$TRACKS_PATH/$transferId").apply {
                dataMap.putString("metadata", metadata.toString())
                dataMap.putAsset("audio", Asset.createFromUri(Uri.fromFile(audioFile)))
            }.asPutDataRequest().setUrgent()

            Tasks.await(
                Wearable.getDataClient(context).putDataItem(request),
                2,
                TimeUnit.MINUTES,
            )
        } finally {
            // A failed Data Layer send must not block a later retry of the same track.
            audioFile.delete()
            metadataFile.delete()
        }
    }
}
