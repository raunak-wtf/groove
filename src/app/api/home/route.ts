import { candidatesFor, tasteData } from "@/lib/taste-data";
import { rankTaste } from "@/lib/taste-rank";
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
import {
  getUserWithProfile,
  onboardingState,
  featuresFor,
  tasteSummaryFromProfile,
} from "@/lib/taste";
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

    const [
      newCore,
      data,
      { createdAt, country, profile },
      recentPlays,
      followingArtists,
      feedback,
    ] = await Promise.all([
      listSongsShared({ sort: "new", limit: 10 }),
      tasteData(uid, req.nextUrl.searchParams).catch(() => null),
      getUserWithProfile(uid),
      recentPlaysRaw(uid, 10),
      followingArtistsRaw(uid, 10),
      signals(uid),
    ]);

    const candidates = data
      ? await candidatesFor(profile, data, recentPlays[0]?.id)
      : await listSongsShared({ sort: "popular", limit: 300 });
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
        ...newCore.map((s) => s.id),
        ...recentPlays.map((s) => s.id),
        ...candidates.map((s) => s.id),
      ]),
    ];
    const credits = new Map(candidates.map((song) => [song.id, song.artists]));
    const artistNames = new Map(
      candidates.map((song) => [
        song.primaryArtist.id,
        song.primaryArtist.name,
      ]),
    );
    const [likedSet, feats, features, taste, discoverArtists] =
      await Promise.all([
        likedSongIds(uid, allIds),
        featuredForSongs(
          recentPlays.filter((s) => !credits.has(s.id)).map((s) => s.id),
        ),
        featuresFor(candidates),
        tasteSummaryFromProfile(profile, artistNames),
        ob.active
          ? discoverArtistsByRegion(country ?? headerCountry, uid, 10)
          : [],
      ]);

    const stamp = (s: SongDTO): SongDTO => ({
      ...s,
      liked: likedSet.has(s.id),
      artists:
        credits.get(s.id) ??
        [
          s.artists[0],
          ...(feats
            .get(s.id)
            ?.filter((f) => f.id !== s.artists[0].id)
            .map((f) => ({ ...f, role: "featured" as const })) ?? []),
        ].filter(Boolean),
    });

    const library = candidates.map((s) => ({
      ...s,
      liked: likedSet.has(s.id),
    }));
    const stampedRecent = recentPlays.map(stamp);
    const recent = stampedRecent.slice(0, 3);
    const ranked = { ...profile, feedback };
    const available = library.filter((s) => !recent.some((r) => r.id === s.id));
    const forYou = data
      ? rankTaste(available, ranked, data, "home", 10, recent[0], features)
      : rankMusic(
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
      ? data
        ? rankTaste(
            available.filter((s) => !forYou.some((r) => r.id === s.id)),
            ranked,
            data,
            "queue",
            8,
            recent[0],
            features,
          )
        : rankMusic(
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
      [
        ...recent.map((s) => s.id),
        ...forYou.map((s) => s.id),
        ...radio.map((s) => s.id),
      ],
      [],
      mixRandom(uid, "week"),
    );
    const onRepeat = library
      .filter((s) => profile.playCounts[s.id] && !feedback[s.id]?.hidden)
      .sort((a, b) => profile.playCounts[b.id] - profile.playCounts[a.id])
      .slice(0, 12);
    const radar = library
      .filter(
        (s) =>
          followingArtists.some((a) => a.id === s.primaryArtist.id) &&
          !feedback[s.id]?.hidden,
      )
      .sort((a, b) => String(b.createdAt).localeCompare(String(a.createdAt)))
      .slice(0, 10);
    const hour = Number(req.nextUrl.searchParams.get("hour") ?? 12);
    const energy = (s: SongDTO) => features.sound[s.audioFileId]?.[0] ?? -3;
    const mood = library
      .filter((s) => features.sound[s.audioFileId] && !feedback[s.id]?.hidden)
      .sort(
        (a, b) => (energy(b) - energy(a)) * (hour < 7 || hour > 20 ? -1 : 1),
      )
      .slice(0, 12);
    return ok({
      mood,
      onRepeat,
      radar,
      radio,
      discover,
      trending: library.filter((s) => !feedback[s.id]?.hidden).slice(0, 10),
      newReleases: newCore.map((s) => ({ ...s, liked: likedSet.has(s.id) })),
      recentPlays: stampedRecent,
      followingArtists,
      forYou,
      taste,
      onboarding: ob,
      discoverArtists,
    });
  });
}
