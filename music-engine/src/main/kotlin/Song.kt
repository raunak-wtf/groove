package com.groove.music.data


data class ArtistRef(
    val id: String,
    val name: String,
    val avatarFileId: String? = null,
    val country: String? = null,
)

data class SongArtist(
    val id: String,
    val name: String,
    val avatarFileId: String? = null,
    val role: String = "featured",
)

data class Song(
    val id: String,
    val title: String,
    val description: String = "",
    val audioFileId: String,
    val coverFileId: String? = null,
    val durationSec: Double = 0.0,
    val genre: String = "",
    val plays: Int = 0,
    val hasLyrics: Boolean = false,
    val createdAt: String = "",
    val primaryArtist: ArtistRef,
    val artists: List<SongArtist> = emptyList(),
    val liked: Boolean = false,
) {
    val youtubeId: String? get() = id.removePrefix("yt:").takeIf { id.startsWith("yt:") && it == audioFileId }
    val durationMs: Long get() = (durationSec * 1000).toLong().coerceAtLeast(0L)
}
