package com.groove.music.data

import com.metrolist.innertubex.InnerTube
import com.metrolist.innertubex.extraction.*
import com.metrolist.innertubex.models.response.PlayerResponse.StreamingData.Format
import kotlinx.coroutines.CancellationException
import okhttp3.HttpUrl.Companion.toHttpUrlOrNull

/** Accept only direct, unprotected media. Player scripts are never downloaded or evaluated here. */
private object DirectFormats : ExtractionCipherService {
    override suspend fun initialize() {}
    override suspend fun prewarmEjs() {}
    override suspend fun preloadPlayerCode(playerUrl: String) {}
    override suspend fun processFormats(playerUrl: String, formats: List<Format>) =
        formats.filter { it.url != null && it.signatureCipher == null && it.cipher == null }
}

internal class PublicStreams(api: InnerTube) {
    private val extractor = InnerTubeExtractor(
        configParser = YtConfigParserImpl(api.httpClient, api),
        cipherService = DirectFormats,
        innerTube = api,
    )

    suspend fun select(
        id: String,
        exclude: Set<String>,
        quality: YouTubeQuality = YouTubeQuality.NORMAL,
        forceAuto: Boolean = false,
    ): AudioFormat {
        val preferred = when {
            forceAuto -> AudioQuality.AUTO
            quality == YouTubeQuality.HIGH -> AudioQuality.HIGH
            else -> AudioQuality.MP4
        }
        suspend fun extract(tier: AudioQuality) = extractor.extract(
            videoId = id,
            hints = ContentHints().withStreamCapabilities(allowHls = false, allowSabr = false),
            excludedClients = exclude,
            audioQuality = tier,
        )
        val result = extract(preferred)
            ?: (if (preferred != AudioQuality.AUTO) extract(AudioQuality.AUTO) else null)
            ?: throw YouTubeUnavailable("No public audio")
        return validate(id, result)
    }

    private suspend fun validate(id: String, result: com.metrolist.innertubex.extraction.ExtractedStream): AudioFormat {
        val meta = result.mediaMetadata
        val url = result.audioUrl.toHttpUrlOrNull()
        val mime = result.mimeType?.substringBefore(';')
        val size = result.contentLengthBytes
        if (result.videoId != id || meta?.isLive == true || result.sabrBootstrap != null ||
            url == null || !url.isHttps || !url.host.endsWith(".googlevideo.com") || url.port != 443 ||
            url.username.isNotEmpty() || url.password.isNotEmpty() || size == null || size <= 0 ||
            (mime != "audio/mp4" && mime != "audio/webm")) throw YouTubeUnavailable("Unsupported media")
        val now = System.currentTimeMillis()
        return AudioFormat(url, size, result.itag, result.bitrate ?: 0, meta?.title.orEmpty(),
            meta?.author.orEmpty(), meta?.durationSeconds?.toDouble() ?: 0.0,
            minOf(result.expiresAt?.toEpochMilliseconds() ?: now + 300000, now + 930000) - 30000,
            mime, result.profileId, result.headers.filterKeys {
                it.lowercase() in setOf("user-agent", "accept", "accept-language", "origin", "referer")
            }, result.rangeChunkSizeBytes.takeIf { it > 0 }?.coerceAtMost(1048576L) ?: 1048576L)
    }
}
