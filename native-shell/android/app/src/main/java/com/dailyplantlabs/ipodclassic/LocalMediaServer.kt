package com.dailyplantlabs.ipodclassic

import android.content.ContentUris
import android.content.Context
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.graphics.ImageDecoder
import android.media.MediaMetadataRetriever
import android.net.Uri
import android.os.Build
import android.provider.MediaStore
import android.util.Size
import java.io.BufferedOutputStream
import java.io.BufferedReader
import java.io.ByteArrayOutputStream
import java.io.FileInputStream
import java.io.IOException
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.UUID
import java.util.concurrent.Executors

/**
 * Lightweight, zero-dependency loopback HTTP/1.1 media server bound strictly to 127.0.0.1.
 * Gives WebView reliable concurrent photo thumbnails, HEIC/EXIF-rotated photos via ImageDecoder,
 * video thumbnails via MediaMetadataRetriever, and true FileChannel HTTP 206 Range video streaming.
 */
class LocalMediaServer(private val context: Context) {
    private val resolver = context.contentResolver
    private val token = UUID.randomUUID().toString().replace("-", "")
    private val pool = Executors.newFixedThreadPool(4)
    @Volatile
    private var running = false
    private var serverSocket: ServerSocket? = null
    private var acceptThread: Thread? = null

    @Volatile
    var port: Int = 0
        private set

    val baseUrl: String
        get() = if (port > 0) "http://127.0.0.1:$port/$token" else ""

    fun start() {
        if (running) return
        try {
            val socket = ServerSocket(0, 32, InetAddress.getByName("127.0.0.1"))
            serverSocket = socket
            port = socket.localPort
            running = true
            acceptThread = Thread({
                while (running) {
                    try {
                        val client = socket.accept()
                        pool.execute { handleClient(client) }
                    } catch (_: IOException) {
                        if (!running) break
                    }
                }
            }, "IPodLocalMediaServer").apply {
                isDaemon = true
                start()
            }
        } catch (_: Exception) {
            running = false
            port = 0
        }
    }

    fun stop() {
        running = false
        try {
            serverSocket?.close()
        } catch (_: Exception) {
        }
        serverSocket = null
        port = 0
        pool.shutdownNow()
    }

    private fun handleClient(socket: Socket) {
        socket.use { sock ->
            try {
                sock.soTimeout = 15_000
                val reader = BufferedReader(InputStreamReader(sock.getInputStream(), Charsets.US_ASCII))
                val out = BufferedOutputStream(sock.getOutputStream())
                val requestLine = reader.readLine() ?: return
                val parts = requestLine.split(" ")
                if (parts.size < 2) {
                    sendSimpleError(out, 400, "Bad Request")
                    return
                }
                val method = parts[0].uppercase()
                val rawPath = parts[1].substringBefore("?")

                val headers = mutableMapOf<String, String>()
                while (true) {
                    val line = reader.readLine() ?: break
                    if (line.isEmpty()) break
                    val colon = line.indexOf(':')
                    if (colon > 0) {
                        val key = line.substring(0, colon).trim().lowercase()
                        val value = line.substring(colon + 1).trim()
                        headers[key] = value
                    }
                }

                val host = headers["host"]?.lowercase()
                if (host != "127.0.0.1:$port") {
                    sendSimpleError(out, 403, "Forbidden")
                    return
                }
                if (method != "GET" && method != "HEAD" && method != "OPTIONS") {
                    sendSimpleError(out, 405, "Method Not Allowed")
                    return
                }

                if (method == "OPTIONS") {
                    val hdr = buildString {
                        append("HTTP/1.1 204 No Content\r\n")
                        append("Access-Control-Allow-Origin: *\r\n")
                        append("Access-Control-Allow-Methods: GET, HEAD, OPTIONS\r\n")
                        append("Access-Control-Allow-Headers: Range\r\n")
                        append("X-Content-Type-Options: nosniff\r\n")
                        append("Connection: close\r\n\r\n")
                    }
                    out.write(hdr.toByteArray(Charsets.US_ASCII))
                    out.flush()
                    return
                }

                val prefix = "/$token/"
                if (!rawPath.startsWith(prefix)) {
                    sendSimpleError(out, 403, "Forbidden")
                    return
                }

                val rel = rawPath.removePrefix(prefix).split("/")
                val isHead = method == "HEAD"
                when {
                    rel.size == 3 && rel[0] == "thumb" && rel[1] == "photo" -> {
                        val id = rel[2].toLongOrNull() ?: return sendSimpleError(out, 404, "Not Found")
                        servePhotoThumb(out, id, isHead)
                    }
                    rel.size == 3 && rel[0] == "thumb" && rel[1] == "video" -> {
                        val id = rel[2].toLongOrNull() ?: return sendSimpleError(out, 404, "Not Found")
                        serveVideoThumb(out, id, isHead)
                    }
                    rel.size == 2 && rel[0] == "photo" -> {
                        val id = rel[1].toLongOrNull() ?: return sendSimpleError(out, 404, "Not Found")
                        servePhotoFull(out, id, isHead)
                    }
                    rel.size == 2 && rel[0] == "video" -> {
                        val id = rel[1].toLongOrNull() ?: return sendSimpleError(out, 404, "Not Found")
                        serveVideoStream(out, id, headers["range"], isHead)
                    }
                    else -> sendSimpleError(out, 404, "Not Found")
                }
            } catch (_: IOException) {
                // client closed connection early (normal during video seek)
            } catch (_: Exception) {
            }
        }
    }

    private fun servePhotoThumb(out: BufferedOutputStream, id: Long, isHead: Boolean) {
        val uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
        var bmp: Bitmap? = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            bmp = try {
                resolver.loadThumbnail(uri, Size(220, 220), null)
            } catch (_: Exception) {
                null
            }
        }
        if (bmp == null) {
            bmp = decodeScaledImage(uri, 240)
        }
        if (bmp == null) {
            sendSimpleError(out, 404, "Not Found")
            return
        }
        val bytes = bitmapToJpeg(bmp, 80)
        bmp.recycle()
        sendBytes(out, "image/jpeg", bytes, "private, max-age=3600", isHead)
    }

    private fun serveVideoThumb(out: BufferedOutputStream, id: Long, isHead: Boolean) {
        val uri = ContentUris.withAppendedId(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, id)
        var bmp: Bitmap? = null
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            bmp = try {
                resolver.loadThumbnail(uri, Size(240, 180), null)
            } catch (_: Exception) {
                null
            }
        }
        if (bmp == null) {
            val retriever = MediaMetadataRetriever()
            bmp = try {
                retriever.setDataSource(context, uri)
                val frame = retriever.getFrameAtTime(1_000_000L, MediaMetadataRetriever.OPTION_CLOSEST_SYNC)
                    ?: retriever.getFrameAtTime(0L)
                if (frame != null) scaleBitmapDown(frame, 240) else null
            } catch (_: Exception) {
                null
            } finally {
                try {
                    retriever.release()
                } catch (_: Exception) {
                }
            }
        }
        if (bmp == null) {
            sendSimpleError(out, 404, "Not Found")
            return
        }
        val bytes = bitmapToJpeg(bmp, 80)
        bmp.recycle()
        sendBytes(out, "image/jpeg", bytes, "private, max-age=3600", isHead)
    }

    private fun servePhotoFull(out: BufferedOutputStream, id: Long, isHead: Boolean) {
        val uri = ContentUris.withAppendedId(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, id)
        val bmp = decodeScaledImage(uri, 1400)
        if (bmp == null) {
            sendSimpleError(out, 404, "Not Found")
            return
        }
        val bytes = bitmapToJpeg(bmp, 88)
        bmp.recycle()
        sendBytes(out, "image/jpeg", bytes, "private, max-age=3600", isHead)
    }

    private fun serveVideoStream(
        out: BufferedOutputStream,
        id: Long,
        rangeHeader: String?,
        isHead: Boolean
    ) {
        val uri = ContentUris.withAppendedId(MediaStore.Video.Media.EXTERNAL_CONTENT_URI, id)
        val mime = resolver.getType(uri)?.takeIf { it.startsWith("video/") } ?: "video/mp4"
        val pfd = try {
            resolver.openFileDescriptor(uri, "r")
        } catch (_: Exception) {
            null
        } ?: return sendSimpleError(out, 404, "Not Found")

        pfd.use { descriptor ->
            FileInputStream(descriptor.fileDescriptor).use { fis ->
                val channel = fis.channel
                val totalLen = channel.size()
                if (totalLen <= 0L) {
                    sendSimpleError(out, 404, "Empty Video")
                    return
                }

                var start = 0L
                var end = totalLen - 1L
                var isPartial = false

                if (!rangeHeader.isNullOrBlank() && rangeHeader.startsWith("bytes=")) {
                    val spec = rangeHeader.removePrefix("bytes=").substringBefore(",").trim()
                    val dashIdx = spec.indexOf('-')
                    if (dashIdx >= 0) {
                        val sStr = spec.substring(0, dashIdx).trim()
                        val eStr = spec.substring(dashIdx + 1).trim()
                        if (sStr.isEmpty() && eStr.isNotEmpty()) {
                            val suffix = eStr.toLongOrNull() ?: 0L
                            start = (totalLen - suffix).coerceIn(0L, totalLen - 1L)
                            end = totalLen - 1L
                            isPartial = true
                        } else if (sStr.isNotEmpty()) {
                            start = sStr.toLongOrNull()?.coerceIn(0L, totalLen - 1L) ?: 0L
                            end = if (eStr.isNotEmpty()) {
                                eStr.toLongOrNull()?.coerceIn(start, totalLen - 1L) ?: (totalLen - 1L)
                            } else {
                                totalLen - 1L
                            }
                            isPartial = true
                        }
                    }
                }

                val chunkLen = (end - start + 1L).coerceAtLeast(0L)
                val hdr = buildString {
                    if (isPartial) {
                        append("HTTP/1.1 206 Partial Content\r\n")
                        append("Content-Range: bytes $start-$end/$totalLen\r\n")
                    } else {
                        append("HTTP/1.1 200 OK\r\n")
                    }
                    append("Content-Type: $mime\r\n")
                    append("Accept-Ranges: bytes\r\n")
                    append("Content-Length: $chunkLen\r\n")
                    append("Access-Control-Allow-Origin: *\r\n")
                    append("X-Content-Type-Options: nosniff\r\n")
                    append("Connection: close\r\n\r\n")
                }
                out.write(hdr.toByteArray(Charsets.US_ASCII))
                if (isHead) {
                    out.flush()
                    return
                }

                channel.position(start)
                val buffer = ByteArray(64 * 1024)
                var remaining = chunkLen
                while (remaining > 0L) {
                    val toRead = minOf(buffer.size.toLong(), remaining).toInt()
                    val read = fis.read(buffer, 0, toRead)
                    if (read <= 0) break
                    out.write(buffer, 0, read)
                    remaining -= read
                }
                out.flush()
            }
        }
    }

    private fun decodeScaledImage(uri: Uri, maxDim: Int): Bitmap? {
        return if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            try {
                val source = ImageDecoder.createSource(resolver, uri)
                ImageDecoder.decodeBitmap(source) { decoder, info, _ ->
                    decoder.allocator = ImageDecoder.ALLOCATOR_SOFTWARE
                    val w = info.size.width
                    val h = info.size.height
                    val largest = maxOf(w, h)
                    if (largest > maxDim) {
                        val scale = maxDim.toFloat() / largest.toFloat()
                        decoder.setTargetSize(
                            (w * scale).toInt().coerceAtLeast(1),
                            (h * scale).toInt().coerceAtLeast(1)
                        )
                    }
                }
            } catch (_: Exception) {
                decodeScaledBitmapFactory(uri, maxDim)
            }
        } else {
            decodeScaledBitmapFactory(uri, maxDim)
        }
    }

    private fun decodeScaledBitmapFactory(uri: Uri, maxDim: Int): Bitmap? {
        return try {
            val bounds = BitmapFactory.Options().apply { inJustDecodeBounds = true }
            resolver.openInputStream(uri)?.use { BitmapFactory.decodeStream(it, null, bounds) }
            val w = bounds.outWidth
            val h = bounds.outHeight
            if (w <= 0 || h <= 0) return null
            var sample = 1
            while ((w / sample) > maxDim * 2 || (h / sample) > maxDim * 2) {
                sample *= 2
            }
            val opts = BitmapFactory.Options().apply { inSampleSize = sample }
            val raw = resolver.openInputStream(uri)?.use {
                BitmapFactory.decodeStream(it, null, opts)
            } ?: return null
            scaleBitmapDown(raw, maxDim)
        } catch (_: Exception) {
            null
        }
    }

    private fun scaleBitmapDown(bmp: Bitmap, maxDim: Int): Bitmap {
        val largest = maxOf(bmp.width, bmp.height)
        if (largest <= maxDim) return bmp
        val scale = maxDim.toFloat() / largest.toFloat()
        val scaled = Bitmap.createScaledBitmap(
            bmp,
            (bmp.width * scale).toInt().coerceAtLeast(1),
            (bmp.height * scale).toInt().coerceAtLeast(1),
            true
        )
        if (scaled != bmp) bmp.recycle()
        return scaled
    }

    private fun bitmapToJpeg(bmp: Bitmap, quality: Int): ByteArray {
        val baos = ByteArrayOutputStream()
        bmp.compress(Bitmap.CompressFormat.JPEG, quality, baos)
        return baos.toByteArray()
    }

    private fun sendBytes(
        out: BufferedOutputStream,
        mime: String,
        bytes: ByteArray,
        cacheControl: String,
        isHead: Boolean
    ) {
        val hdr = buildString {
            append("HTTP/1.1 200 OK\r\n")
            append("Content-Type: $mime\r\n")
            append("Content-Length: ${bytes.size}\r\n")
            append("Cache-Control: $cacheControl\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("X-Content-Type-Options: nosniff\r\n")
            append("Connection: close\r\n\r\n")
        }
        out.write(hdr.toByteArray(Charsets.US_ASCII))
        if (!isHead) {
            out.write(bytes)
        }
        out.flush()
    }

    private fun sendSimpleError(out: BufferedOutputStream, code: Int, message: String) {
        val body = message.toByteArray(Charsets.US_ASCII)
        val hdr = buildString {
            append("HTTP/1.1 $code $message\r\n")
            append("Content-Type: text/plain\r\n")
            append("Content-Length: ${body.size}\r\n")
            append("Access-Control-Allow-Origin: *\r\n")
            append("X-Content-Type-Options: nosniff\r\n")
            append("Connection: close\r\n\r\n")
        }
        out.write(hdr.toByteArray(Charsets.US_ASCII))
        out.write(body)
        out.flush()
    }
}
