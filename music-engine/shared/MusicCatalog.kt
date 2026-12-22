package com.groove.music.data

import com.metrolist.innertubex.InnerTube
import com.metrolist.innertubex.models.YouTubeClient
import com.metrolist.innertubex.pages.BrowsePage
import com.metrolist.innertubex.pages.PlaylistPage
import com.metrolist.innertubex.pages.SearchFilter
import com.metrolist.innertubex.pages.SongItem
import com.metrolist.innertubex.pages.charts
import com.metrolist.innertubex.pages.home
import com.metrolist.innertubex.pages.moodsAndGenres
import com.metrolist.innertubex.pages.playlistPage
import com.metrolist.innertubex.pages.searchPage
import com.metrolist.innertubex.pages.watchQueue
import io.ktor.client.HttpClient
import io.ktor.client.engine.okhttp.OkHttp
import io.ktor.client.plugins.HttpTimeout
import io.ktor.client.plugins.contentnegotiation.ContentNegotiation
import io.ktor.client.statement.bodyAsText
import io.ktor.serialization.kotlinx.json.json
import java.io.IOException
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.runBlocking
import kotlinx.coroutines.withTimeoutOrNull
import kotlinx.serialization.json.Json

/** Anonymous YouTube Music session, isolated from all Groove accounts and cookies. */
internal object MusicCatalog {
    private val api by lazy {
        InnerTube(HttpClient(OkHttp) {
            followRedirects = false
            install(ContentNegotiation) {
                json(Json { ignoreUnknownKeys = true; explicitNulls = false; encodeDefaults = true })
            }
            install(HttpTimeout) {
                connectTimeoutMillis = 3000
                requestTimeoutMillis = 5000
                socketTimeoutMillis = 5000
            }
        })
    }

    private suspend fun guestSession(): InnerTube {
        val session = api
        if (session.visitorData.isNullOrBlank()) {
            try {
                withTimeoutOrNull(1200) { session.fetchFreshVisitorData(session.sessionSnapshot()) }
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                // Public requests can also succeed without visitor metadata.
            }
        }
        return session
    }

    internal fun tracks(items: List<SongItem>) = items.asSequence()
        .filter { it.id.matches(Regex("[A-Za-z0-9_-]{11}")) && it.title.isNotBlank() }
        .distinctBy { it.id }.take(20).map {
            val seconds = it.durationSeconds?.takeIf { n -> n > 0 }
            val time = seconds?.let { n -> "${n / 60}:${(n % 60).toString().padStart(2, '0')}" }.orEmpty()
            YouTubeTrack(it.id, it.title, it.artists.joinToString(", ") { a -> a.name }.ifBlank { "YouTube" }, time)
        }.toList()

    suspend fun searchItems(
        query: String,
        filter: SearchFilter = SearchFilter.SONGS,
    ): List<SongItem> = try {
        withTimeoutOrNull(4500) {
            guestSession().searchPage(query.trim(), filter).items.filterIsInstance<SongItem>()
        }.orEmpty()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    suspend fun search(query: String): List<YouTubeTrack> = tracks(searchItems(query))

    private suspend fun <T> page(block: suspend () -> T): T? = try {
        withTimeoutOrNull(7000) { block() }
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        null
    }

    private val compilation = Regex("""(?i)\b(best of|top\s*\d+|non[- ]?stop|full album|greatest hits|compilation|playlist|mashup|hour loop)\b""")

    internal fun radioSingles(videoId: String, tracks: List<YouTubeTrack>) =
        tracks.filter { it.id != videoId && !compilation.containsMatchIn(it.title) }.distinctBy { it.id }

    private val videoLabel = Regex("""(?i)\s*\((official\s+)?(lyrical |music |lyrics? )?(video|audio|visualizer|lyrics?)\)""")

    // Artist searches often return the music video, lyric video and audio for one song.
    internal fun artistPicks(videoId: String, artist: String, results: List<YouTubeTrack>) =
        radioSingles(videoId, results).filter {
            it.title.count { char -> char == '•' } < 2 && it.asSong().durationSec <= 15 * 60
        }.distinctBy {
            val title = it.title.substringBefore('|').trim().lowercase()
            val name = if (title.startsWith(artist.lowercase() + " ")) title.substringAfter(" - ") else title
            name.replace(videoLabel, "").trim()
        }

    suspend fun radio(videoId: String, artist: String): List<YouTubeTrack> {
        if (!videoId.matches(Regex("[A-Za-z0-9_-]{11}"))) return emptyList()
        val items = withTimeoutOrNull(2200) {
            page { guestSession().watchQueue(videoId = videoId, playlistId = "RDAMVM$videoId").items.items }
        }.orEmpty()
        val related = radioSingles(videoId, tracks(items))
        if (related.isNotEmpty() || artist.isBlank() || artist.equals("YouTube", true)) return related
        return artistPicks(videoId, artist, YouTubeSource.search(artist.take(95) + " songs"))
    }

    suspend fun homePage(params: String? = null): BrowsePage? =
        page { guestSession().home(params) }

    suspend fun chartsPage(country: String? = null): BrowsePage? =
        page { guestSession().charts(country) }

    suspend fun moodsPage(): BrowsePage? =
        page { guestSession().moodsAndGenres() }

    suspend fun playlistPage(id: String): PlaylistPage? =
        page { guestSession().playlistPage(id) }

    private val streams by lazy { PublicStreams(api) }

    // Called on Media3's blocking loader or the download worker, never the UI thread.
    fun player(
        id: String,
        profile: YouTubeClient?,
        exclude: Set<String>,
        quality: YouTubeQuality = YouTubeQuality.NORMAL,
        forceAuto: Boolean = false,
    ): AudioFormat = try {
        runBlocking {
            withTimeoutOrNull(5000) {
                val session = guestSession()
                if (profile == null || exclude.isNotEmpty()) {
                    return@withTimeoutOrNull streams.select(id, exclude, quality, forceAuto)
                }
                val response = session.player(profile, id)
                if (response.status.value != 200) throw YouTubeUnavailable("Player unavailable")
                YouTubeAudio.parse(id, response.bodyAsText(), if (forceAuto) YouTubeQuality.NORMAL else quality)
            } ?: throw YouTubeUnavailable("Player timed out")
        }
    } catch (e: InterruptedException) {
        Thread.currentThread().interrupt()
        throw java.io.InterruptedIOException()
    } catch (e: IOException) {
        throw e
    } catch (_: Exception) {
        throw YouTubeUnavailable("Player unavailable")
    }
}
