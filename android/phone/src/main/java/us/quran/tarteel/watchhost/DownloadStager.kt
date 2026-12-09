package us.quran.tarteel.watchhost

import android.os.StatFs
import android.util.Base64
import org.json.JSONObject
import java.io.File
import java.io.FileOutputStream

private const val STAGING_DIRECTORY = "watch-staging"
private const val MIN_FREE_BYTES = 32L * 1024L * 1024L
private const val MAX_BASE64_CHUNK_CHARS = 32 * 1024
private const val MAX_TRACK_BYTES = 2L * 1024L * 1024L * 1024L
private val SURAH_ID_PATTERN =
    Regex("^(?:[1-9]|[1-9][0-9]|10[0-9]|11[0-4])$")
private val UUID_PATTERN =
    Regex("^[0-9a-fA-F]{8}-[0-9a-fA-F]{4}-[1-8][0-9a-fA-F]{3}-[89aAbB][0-9a-fA-F]{3}-[0-9a-fA-F]{12}$")

/** Writes bounded web-origin chunks to private temporary files without buffering whole tracks. */
class DownloadStager(
    filesDirectory: File,
    private val onTrackStaged: (transferId: String) -> Unit = {},
    private val onLibrarySnapshot: (snapshotJson: String) -> Unit = {},
    private val onCommandResult: (ackJson: String) -> Unit = {},
    private val onTransferProgress: (trackId: String, sentBytes: Long, totalBytes: Long) -> Unit =
        { _, _, _ -> },
    private val onPlaybackState: (stateJson: String) -> Unit = {},
    private val onTheme: (themeJson: String) -> Unit = {},
) {
    private val directory = File(filesDirectory, STAGING_DIRECTORY).apply { mkdirs() }
    private val active = mutableMapOf<String, ActiveTransfer>()

    @Synchronized
    fun handleRequest(requestJson: String): String {
        if (requestJson.length > 64 * 1024) return response(null, ok = false)
        val request = try {
            JSONObject(requestJson)
        } catch (_: Exception) {
            return response(null, ok = false)
        }
        val requestId = (request.opt("requestId") as? String)?.takeIf(::isUuid)
            ?: return response(null, ok = false)
        val method = request.opt("method") as? String
            ?: return response(requestId, ok = false)
        if (method == "publishLibrary") {
            if (!hasOnlyKeys(request, setOf("requestId", "method", "snapshotJson"))) {
                return response(requestId, ok = false)
            }
            val snapshotJson = request.opt("snapshotJson") as? String
                ?: return response(requestId, ok = false)
            return runCatching {
                onLibrarySnapshot(snapshotJson)
                response(requestId, ok = true)
            }.getOrElse { response(requestId, ok = false) }
        }
        if (method == "commandResult") {
            if (!hasOnlyKeys(request, setOf("requestId", "method", "ackJson"))) {
                return response(requestId, ok = false)
            }
            val ackJson = request.opt("ackJson") as? String
                ?: return response(requestId, ok = false)
            return runCatching {
                onCommandResult(ackJson)
                response(requestId, ok = true)
            }.getOrElse { response(requestId, ok = false) }
        }
        if (method == "publishPlaybackState") {
            if (!hasOnlyKeys(request, setOf("requestId", "method", "stateJson"))) {
                return response(requestId, ok = false)
            }
            val stateJson = request.opt("stateJson") as? String
                ?: return response(requestId, ok = false)
            if (stateJson.length > 8 * 1024) return response(requestId, ok = false)
            return runCatching {
                onPlaybackState(stateJson)
                response(requestId, ok = true)
            }.getOrElse { response(requestId, ok = false) }
        }
        if (method == "publishTheme") {
            if (!hasOnlyKeys(request, setOf("requestId", "method", "themeJson"))) {
                return response(requestId, ok = false)
            }
            val themeJson = request.opt("themeJson") as? String
                ?: return response(requestId, ok = false)
            if (themeJson.length > 1024) return response(requestId, ok = false)
            return runCatching {
                onTheme(themeJson)
                response(requestId, ok = true)
            }.getOrElse { response(requestId, ok = false) }
        }
        if (method == "reportTransferProgress") {
            if (!hasOnlyKeys(
                    request,
                    setOf("requestId", "method", "trackId", "sentBytes", "totalBytes"),
                )
            ) {
                return response(requestId, ok = false)
            }
            val trackId = (request.opt("trackId") as? String)
                ?.takeIf { it.isNotBlank() && it.length <= 200 }
                ?: return response(requestId, ok = false)
            val sentBytes = (request.opt("sentBytes") as? Number)?.toLong()
                ?.takeIf { it >= 0 } ?: return response(requestId, ok = false)
            val totalBytes = (request.opt("totalBytes") as? Number)?.toLong()
                ?: return response(requestId, ok = false)
            return runCatching {
                onTransferProgress(trackId, sentBytes, totalBytes)
                response(requestId, ok = true)
            }.getOrElse { response(requestId, ok = false) }
        }

        val transferId = (request.opt("transferId") as? String)?.takeIf(::isUuid)
            ?: return response(requestId, ok = false)
        val allowedKeys = when (method) {
            "beginTrack" -> setOf("requestId", "method", "transferId", "metadataJson")
            "appendTrackChunk" -> setOf("requestId", "method", "transferId", "base64Chunk")
            "finishTrack" -> setOf("requestId", "method", "transferId", "totalBytes")
            "cancelTrack" -> setOf("requestId", "method", "transferId")
            else -> return response(requestId, ok = false)
        }
        if (!hasOnlyKeys(request, allowedKeys)) return response(requestId, ok = false)

        return try {
            when (method) {
                "beginTrack" -> (request.opt("metadataJson") as? String)
                    ?.let { beginTrack(transferId, it) } ?: false
                "appendTrackChunk" -> (request.opt("base64Chunk") as? String)
                    ?.let { appendTrackChunk(transferId, it) } ?: false
                "finishTrack" -> {
                    val totalBytes = request.opt("totalBytes") as? Number
                    if (totalBytes == null || totalBytes.toLong().toDouble() != totalBytes.toDouble()) {
                        false
                    } else {
                        finishTrack(transferId, totalBytes.toLong())
                    }
                }
                "cancelTrack" -> cancelTrack(transferId)
                else -> false
            }.let { ok -> response(requestId, ok) }
        } catch (_: Exception) {
            response(requestId, ok = false)
        }
    }

    @Synchronized
    fun removeIncompleteTransfers() {
        active.keys.toList().forEach(::discard)
        directory.listFiles()?.forEach { file ->
            if (file.extension == "part") file.delete()
        }
    }

    private fun beginTrack(transferId: String, metadataJson: String): Boolean {
        if (active.containsKey(transferId) ||
            File(directory, "$transferId.audio").exists()
        ) return false

        if (metadataJson.length > 8 * 1024) return false
        val metadata = JSONObject(metadataJson)
        if (!hasOnlyKeys(metadata, setOf("transferId", "trackId", "track", "bytes")) ||
            !metadata.has("bytes") ||
            metadata.opt("transferId") != transferId ||
            !isValidTrack(metadata.optJSONObject("track")) ||
            metadata.opt("trackId") !is String ||
            (metadata.opt("trackId") as String).isBlank()
        ) return false

        val rawBytes = metadata.opt("bytes")
        val expectedBytes = when (rawBytes) {
            null, JSONObject.NULL -> -1L
            is Number -> rawBytes.toLong().takeIf { it.toDouble() == rawBytes.toDouble() }
                ?: return false
            else -> return false
        }
        if (expectedBytes < -1L || expectedBytes > MAX_TRACK_BYTES) return false
        if (expectedBytes >= 0 && availableBytes() - expectedBytes < MIN_FREE_BYTES) return false

        val partFile = File(directory, "$transferId.part")
        val output = try {
            FileOutputStream(partFile, false)
        } catch (error: Exception) {
            partFile.delete()
            throw error
        }
        active[transferId] = ActiveTransfer(output, partFile, metadata, expectedBytes)
        return true
    }

    private fun appendTrackChunk(transferId: String, encoded: String): Boolean {
        if (encoded.isEmpty() || encoded.length > MAX_BASE64_CHUNK_CHARS) return false
        val transfer = active[transferId] ?: return false
        val bytes = try {
            Base64.decode(encoded, Base64.NO_WRAP)
        } catch (_: IllegalArgumentException) {
            return false
        }
        if (bytes.isEmpty() ||
            transfer.writtenBytes + bytes.size > MAX_TRACK_BYTES ||
            availableBytes() - bytes.size < MIN_FREE_BYTES ||
            (transfer.expectedBytes >= 0 && transfer.writtenBytes + bytes.size > transfer.expectedBytes)
        ) {
            discard(transferId)
            return false
        }

        transfer.output.write(bytes)
        transfer.writtenBytes += bytes.size
        return true
    }

    private fun finishTrack(transferId: String, totalBytes: Long): Boolean {
        val transfer = active[transferId] ?: return false
        if (totalBytes != transfer.writtenBytes ||
            (transfer.expectedBytes >= 0 && totalBytes != transfer.expectedBytes)
        ) {
            discard(transferId)
            return false
        }

        transfer.output.fd.sync()
        transfer.output.close()
        val finalFile = File(directory, "$transferId.audio")
        if (!transfer.partFile.renameTo(finalFile)) {
            discard(transferId)
            return false
        }
        try {
            File(directory, "$transferId.json").writeText(transfer.metadata.toString())
        } catch (error: Exception) {
            finalFile.delete()
            active.remove(transferId)
            throw error
        }
        active.remove(transferId)
        onTrackStaged(transferId)
        return true
    }

    private fun cancelTrack(transferId: String): Boolean {
        discard(transferId)
        return true
    }

    private fun discard(transferId: String) {
        active.remove(transferId)?.let { transfer ->
            runCatching { transfer.output.close() }
            transfer.partFile.delete()
        }
    }

    private fun availableBytes(): Long = StatFs(directory.path).availableBytes

    private fun isValidTrack(track: JSONObject?): Boolean {
        if (track == null) return false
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
            surahName.isNotBlank() &&
            surahName.length <= 120 &&
            reciterName.isNotBlank() &&
            reciterName.length <= 160 &&
            track.has("hasTimings") &&
            (track.opt("hasTimings") is Boolean)
    }

    private fun hasOnlyKeys(json: JSONObject, allowed: Set<String>): Boolean {
        val keys = json.keys()
        while (keys.hasNext()) if (keys.next() !in allowed) return false
        return true
    }

    private fun response(requestId: String?, ok: Boolean): String =
        JSONObject().apply {
            if (requestId != null) put("requestId", requestId)
            put("ok", ok)
            put("result", ok)
        }.toString()

    private fun isUuid(value: String): Boolean = UUID_PATTERN.matches(value)

    private data class ActiveTransfer(
        val output: FileOutputStream,
        val partFile: File,
        val metadata: JSONObject,
        val expectedBytes: Long,
        var writtenBytes: Long = 0L,
    )
}
