package com.groove.music.data

import com.sun.net.httpserver.HttpExchange
import com.sun.net.httpserver.HttpServer
import java.net.InetSocketAddress
import java.net.URLDecoder
import java.util.concurrent.Executors
import java.util.concurrent.Semaphore
import kotlinx.coroutines.runBlocking
import kotlinx.serialization.json.*

private val slots = Semaphore(12)
private fun HttpExchange.reject(code: Int) = sendResponseHeaders(code, -1)

private fun HttpExchange.search() {
    val q = URLDecoder.decode(requestURI.rawQuery.orEmpty().removePrefix("q="), "UTF-8").trim()
    if (q.length !in 2..120) return reject(400)
    val tracks = runBlocking { YouTubeSource.search(q) }
    val body = buildJsonArray {
        for (track in tracks) addJsonObject {
            put("id", track.id)
            put("title", track.title)
            put("artist", track.channel)
            put("duration", track.asSong().durationSec)
        }
    }.toString().toByteArray()
    responseHeaders.set("Content-Type", "application/json")
    sendResponseHeaders(200, body.size.toLong())
    responseBody.write(body)
}

private fun HttpExchange.stream(id: String) {
    val audio = YouTubeAudio.shared
    val format = audio.prepare(id)
    val size = format.bytes
    val range = requestHeaders.getFirst("Range")
    val match = Regex("bytes=([0-9]*)-([0-9]*)").matchEntire(range ?: "bytes=0-")
    if (match == null) {
        responseHeaders.set("Content-Range", "bytes */$size")
        return reject(416)
    }
    val (a, b) = match.destructured
    val start = if (a.isEmpty()) (size - (b.toLongOrNull() ?: 0)).coerceAtLeast(0) else a.toLongOrNull() ?: size
    val end = if (a.isEmpty() || b.isEmpty()) size - 1 else minOf(size - 1, b.toLongOrNull() ?: -1)
    if (start !in 0..end) {
        responseHeaders.set("Content-Range", "bytes */$size")
        return reject(416)
    }
    audio.open(id, start, end - start + 1).use { input ->
        responseHeaders.set("Content-Type", format.mime)
        responseHeaders.set("Accept-Ranges", "bytes")
        if (range != null) responseHeaders.set("Content-Range", "bytes $start-$end/$size")
        sendResponseHeaders(if (range == null) 200 else 206, input.length)
        input.copyTo(responseBody, 32768)
    }
}

fun main() {
    val server = HttpServer.create(InetSocketAddress("127.0.0.1", 43821), 16)
    server.executor = Executors.newFixedThreadPool(14)
    server.createContext("/") { x ->
        x.use {
            if (x.requestMethod != "GET" || x.requestHeaders.getFirst("X-Groove-Engine") != "1") return@use x.reject(403)
            if (!slots.tryAcquire()) return@use x.reject(503)
            try {
                val path = x.requestURI.path
                when {
                    path == "/search" -> x.search()
                    path.matches(Regex("/audio/[a-zA-Z0-9_-]{11}")) -> x.stream(path.substringAfterLast('/'))
                    else -> x.reject(404)
                }
            } catch (_: Exception) {
                if (x.responseCode == -1) x.reject(502)
            } finally { slots.release() }
        }
    }
    server.start()
}
