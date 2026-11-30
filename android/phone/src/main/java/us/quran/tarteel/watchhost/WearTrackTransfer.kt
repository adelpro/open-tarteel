package us.quran.tarteel.watchhost

import android.content.Context
import android.net.Uri
import com.google.android.gms.tasks.Tasks
import com.google.android.gms.wearable.Asset
import com.google.android.gms.wearable.PutDataMapRequest
import com.google.android.gms.wearable.Wearable
import java.io.File
import java.util.concurrent.TimeUnit
import org.json.JSONObject

private const val TRACKS_PATH = "/watch-companions/v1/transfers"

/** Sends audio as a Wear OS Data Layer asset; metadata remains a small data map. */
object WearTrackTransfer {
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
