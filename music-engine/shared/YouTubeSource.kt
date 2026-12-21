package com.groove.music.data

import java.io.IOException
import java.util.concurrent.TimeUnit
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.withContext
import kotlinx.serialization.json.*
import okhttp3.HttpUrl.Companion.toHttpUrl
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull
import okhttp3.OkHttpClient
import okhttp3.Request

data class YouTubeTrack(val id: String, val title: String, val channel: String, val duration: String = "") {
    val url get() = "https://www.youtube.com/watch?v=$id"
    fun asSong() = Song(id = "yt:$id", title = title, audioFileId = id,
        coverFileId = "https://i.ytimg.com/vi/$id/hqdefault.jpg",
        primaryArtist = ArtistRef("yt:$id", channel), genre = "YouTube",
        durationSec = duration.split(":").fold(0.0) { sum, part -> sum * 60 + (part.toIntOrNull() ?: 0) })
}

object YouTubeSource {
    // Never forward Groove's origin, bearer token or cookies to a search provider.
    private val client by lazy { OkHttpClient.Builder().callTimeout(12, TimeUnit.SECONDS).build() }
    private val validId = Regex("[A-Za-z0-9_-]{11}")

    fun videoId(input: String): String? {
        val url = input.trim().toHttpUrlOrNull() ?: return null
        val parts = url.pathSegments
        val candidate = when (url.host) {
            "youtu.be" -> parts.firstOrNull()
            "youtube.com", "www.youtube.com", "music.youtube.com", "m.youtube.com", "www.youtube-nocookie.com" ->
                when (parts.firstOrNull()) {
                    "watch" -> url.queryParameter("v")
                    "shorts", "live", "embed" -> parts.getOrNull(1)
                    else -> null
                }
            else -> null
        }
        return candidate?.takeIf(validId::matches)
    }

    fun searchUrl(query: String, shortOnly: Boolean = false) = "https://www.youtube.com/results".toHttpUrl().newBuilder()
        .addQueryParameter("search_query", "${query.trim()} music")
        .addQueryParameter("hl", "en")
        .apply { if (shortOnly) addQueryParameter("sp", "EgIYAQ%3D%3D") }
        .build()

    suspend fun search(query: String): List<YouTubeTrack> {
        videoId(query)?.let { return listOf(YouTubeTrack(it, "Play YouTube link", "YouTube")) }
        val songs = MusicCatalog.search(query)
        if (songs.isNotEmpty()) return songs
        return searchPublic(query)
    }

    /** Public results HTML fallback. Never receives Groove cookies or bearer tokens. */
    suspend fun searchPublic(query: String, shortOnly: Boolean = false): List<YouTubeTrack> = withContext(Dispatchers.IO) {
        val request = Request.Builder().url(searchUrl(query, shortOnly)).build()
        client.newCall(request).execute().use { response ->
            if (!response.isSuccessful) throw IOException("YouTube search unavailable")
            val source = response.body.source()
            if (source.request(4L * 1024 * 1024)) throw IOException("Response too large")
            parse(source.readUtf8())
        }
    }

    private fun JsonElement?.field(key: String) = (this as? JsonObject)?.get(key)
    private fun JsonElement?.string() = (this as? JsonPrimitive)?.contentOrNull
    private fun JsonElement?.items() = (this as? JsonArray).orEmpty()
    private fun JsonElement?.label() = field("simpleText").string()
        ?: field("runs").items().joinToString("") { it.field("text").string().orEmpty() }

    // Read only the public results list. No player scripts or stream URLs are evaluated.
    internal fun parse(html: String): List<YouTubeTrack> {
        val marker = "var ytInitialData = "
        val start = html.indexOf(marker)
        val end = html.indexOf("</script>", start.coerceAtLeast(0))
        if (start < 0 || end < 0) throw IOException("YouTube search format unavailable")
        val root = Json.parseToJsonElement(html.substring(start + marker.length, end).trim().removeSuffix(";"))
        val content = root.field("contents")
        val primary = content.field("twoColumnSearchResultsRenderer").field("primaryContents")
            ?: content.field("singleColumnSearchResultsRenderer").field("primaryContents")
            ?: content
        val sections = primary.field("sectionListRenderer").field("contents")
        if (sections !is JsonArray) throw IOException("YouTube search format unavailable")
        return sections.flatMap { it.field("itemSectionRenderer").field("contents").items() }
            .mapNotNull { item ->
                val video = item.field("videoRenderer") ?: item.field("compactVideoRenderer")
                    ?: item.field("videoWithContextRenderer") ?: return@mapNotNull null
                val id = video.field("videoId").string()?.takeIf(validId::matches) ?: return@mapNotNull null
                val title = video.field("title").label().takeIf { it.isNotBlank() } ?: return@mapNotNull null
                YouTubeTrack(id, title, video.field("ownerText").label().ifBlank { video.field("shortBylineText").label() }.ifBlank { "YouTube" },
                    video.field("lengthText").label())
            }.distinctBy { it.id }.take(20)
    }
}
