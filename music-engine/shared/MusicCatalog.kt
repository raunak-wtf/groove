package com.groove.music.data

import com.metrolist.innertubex.InnerTube
import com.metrolist.innertubex.models.YouTubeClient
import com.metrolist.innertubex.pages.SearchFilter
import com.metrolist.innertubex.pages.SongItem
import com.metrolist.innertubex.pages.searchPage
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

    suspend fun search(query: String): List<YouTubeTrack> = try {
        withTimeoutOrNull(4500) {
            tracks(guestSession().searchPage(query.trim(), SearchFilter.SONGS).items.filterIsInstance<SongItem>())
        }.orEmpty()
    } catch (e: CancellationException) {
        throw e
    } catch (_: Exception) {
        emptyList()
    }

    private val streams by lazy { PublicStreams(api) }

    // Called on Media3's blocking loader or the download worker, never the UI thread.
    fun player(id: String, profile: YouTubeClient?, exclude: Set<String>): AudioFormat = try {
        runBlocking {
            withTimeoutOrNull(5000) {
                val session = guestSession()
                if (profile == null || exclude.isNotEmpty()) return@withTimeoutOrNull streams.select(id, exclude)
                val response = session.player(profile, id)
                if (response.status.value != 200) throw YouTubeUnavailable("Player unavailable")
                YouTubeAudio.parse(id, response.bodyAsText())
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
