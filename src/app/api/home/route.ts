import { signals } from "@/lib/signals";
import type { NextRequest } from "next/server";
import { and, eq, isNull } from "drizzle-orm";
import { db } from "@/db";
import { user } from "@/db/schema";
import { handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { countryFromRequest } from "@/lib/geo";
import {
  discoverArtistsByRegion,
  featuredForSongs,
  followingArtistsRaw,
  likedSongIds,
  listSongsShared,
  recentPlaysRaw,
} from "@/lib/queries";
import { getUserWithProfile, onboardingState, featuresFor, tasteSummaryFromProfile } from "@/lib/taste";
import { rankMusic, mixRandom } from "@/lib/music-rank";
import type { SongDTO } from "@/lib/types";

/**
 * Consolidated home feed — ONE request for everything, built for high-RTT
 * databases: shared lists come from the in-memory TTL cache, user-specific
 * data is fetched in parallel batches, and per-user flags are stamped from
 * a single bulk likes query.
 */
export async function GET(req: NextRequest) {
  return handle(async () => {
    const session = await requireUser(req);
    const uid = session.user.id;
    const headerCountry = countryFromRequest(req);

    // shared, cached lists — zero DB roundtrips when warm
    const [trendingCore, newCore, candidates] = await Promise.all([
      listSongsShared({ sort: "popular", limit: 10 }),
      listSongsShared({ sort: "new", limit: 10 }),
      listSongsShared({ sort: "popular", limit: 400 }),
    ]);

    // parallel batch 1: user+profile (cached), recent plays, following artists
    const [{ createdAt, country, profile }, recentPlays, followingArtists] = await Promise.all([
      getUserWithProfile(uid),
      recentPlaysRaw(uid, 10),
      followingArtistsRaw(uid, 10),
    ]);

    // capture country once — one conditional write, only if still unknown
    if (headerCountry && !country) {
      await db
        .update(user)
        .set({ country: headerCountry })
        .where(and(eq(user.id, uid), isNull(user.country)));
    }

    const ob = onboardingState(createdAt, profile, country ?? headerCountry);

    // parallel batch 2: bulk likes for ALL payload songs + featured artists
    const allIds = [
      ...new Set([
        ...trendingCore.map((s) => s.id),
        ...newCore.map((s) => s.id),
        ...recentPlays.map((s) => s.id),
        ...candidates.map((s) => s.id),
      ]),
    ];
    const [likedSet, feats, features, taste, feedback] = await Promise.all([
      likedSongIds(uid, allIds),
      featuredForSongs(recentPlays.map((s) => s.id)),
      featuresFor(candidates),
      tasteSummaryFromProfile(profile),
      signals(uid),
    ]);

    const stamp = (s: SongDTO): SongDTO => ({
      ...s,
      liked: likedSet.has(s.id),
      artists: [
        s.artists[0],
        ...(feats
          .get(s.id)
          ?.filter((f) => f.id !== s.artists[0].id)
          .map((f) => ({ ...f, role: "featured" as const })) ?? []),
      ].filter(Boolean),
    });

    const library = candidates.map((s) => ({ ...s, liked: likedSet.has(s.id) }));
    const recent = recentPlays.slice(0, 3);
    const forYou = rankMusic(
      library,
      { ...profile, feedback },
      ob,
      features,
      10,
      recent.map((s) => s.id),
      recent,
      mixRandom(uid, "day"),
    );
    const radio = recent.length
      ? rankMusic(
          library,
          { ...profile, feedback },
          ob,
          features,
          8,
          [...recent.map((s) => s.id), ...forYou.map((s) => s.id)],
          recent.slice(0, 1),
          mixRandom(uid, "day"),
        )
      : [];
    const discover = rankMusic(
      library.filter((s) => !s.liked && !profile.playCounts[s.id]),
      { ...profile, feedback },
      ob,
      features,
      10,
      [...recent.map((s) => s.id), ...forYou.map((s) => s.id), ...radio.map((s) => s.id)],
      [],
      mixRandom(uid, "week"),
    );
    const onRepeat = library
      .filter((s) => profile.playCounts[s.id] && !feedback[s.id]?.hidden)
      .sort((a, b) => profile.playCounts[b.id] - profile.playCounts[a.id])
      .slice(0, 12);
    const radar = library
      .filter(
        (s) => followingArtists.some((a) => a.id === s.primaryArtist.id) && !feedback[s.id]?.hidden,
      )
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, 10);
    const hour = Number(req.nextUrl.searchParams.get("hour") ?? 12);
    const energy = (s: SongDTO) => features.sound[s.audioFileId]?.[0] ?? -3;
    const mood = library
      .filter((s) => features.sound[s.audioFileId] && !feedback[s.id]?.hidden)
      .sort((a, b) => (energy(b) - energy(a)) * (hour < 7 || hour > 20 ? -1 : 1))
      .slice(0, 12);
    return ok({
      mood,
      onRepeat,
      radar,
      radio,
      discover,
      trending: trendingCore.map(stamp),
      newReleases: newCore.map(stamp),
      recentPlays: recentPlays.map(stamp),
      followingArtists,
      forYou,
      taste,
      onboarding: ob,
      discoverArtists: ob.active ? await discoverArtistsByRegion(country ?? headerCountry, uid, 10) : [],
    });
  });
}
