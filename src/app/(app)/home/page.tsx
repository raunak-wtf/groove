"use client";
import {tasteParams} from "@/lib/listening";

import { useEffect, useState } from "react";
import Link from "next/link";
import { Artwork } from "@/components/artwork";
import { usePlayer } from "@/components/providers";
import { AudioLines, Music4, Play, Pause } from "lucide-react";
import { useFeedVersion } from "@/hooks/use-feed";
import type { ArtistDTO, SongDTO } from "@/lib/types";
import { api } from "@/lib/client";
import { useSession } from "@/lib/auth-client";
import { Rail, Section } from "@/components/section";
import { SongCard } from "@/components/song-card";
import { Spotlight } from "@/components/spotlight";
import { ArtistCard } from "@/components/artist-card";
import { SkeletonCards, EmptyState } from "@/components/skeletons";

interface HomeData {
  trending: SongDTO[];
  mood: SongDTO[];
  onRepeat: SongDTO[];
  radar: SongDTO[];
  radio: SongDTO[];
  discover: SongDTO[];
  newReleases: SongDTO[];
  followingArtists: ArtistDTO[];
  recentPlays: SongDTO[];
  forYou: SongDTO[];
  taste: {
    genres: { name: string; score: number }[];
    artists: { id: string; name: string }[];
    signals: { likes: number; plays: number; follows: number };
  };
  discoverArtists: ArtistDTO[];
}

/** Home — everything in ONE request (trending, for you, taste, onboarding). */
export default function HomePage() {
  const { data: session } = useSession();
  const player = usePlayer();
  const [view, setView] = useState<"Home" | "Discover" | "Recently played">("Home");
  const [data, setData] = useState<HomeData | null>(null);
  const [error, setError] = useState<string | null>(null);
  const { refreshKey } = useFeedVersion();

  const [revision, setRevision] = useState(0);
  useEffect(() => {
    const refresh = () => setRevision((n) => n + 1);
    window.addEventListener("groove-feedback", refresh);
    return () => window.removeEventListener("groove-feedback", refresh);
  }, []);
  useEffect(() => {
    const controller = new AbortController();
    const timer = window.setTimeout(() => {
      controller.abort();
      setError("Loading took too long. Please try again.");
    }, 15000);
    api<HomeData>("/api/home?" + tasteParams(), { signal: controller.signal })
      .then((data) => {
        if (!controller.signal.aborted) {
          if (!data?.trending) throw new Error("Couldn’t load songs.");
          setData(data);
          setError(null);
        }
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Check your connection and try again.");
      })
      .finally(() => window.clearTimeout(timer));
    return () => {
      window.clearTimeout(timer);
      controller.abort();
    };
  }, [refreshKey, revision]);

  const name = session?.user?.name?.split(" ")[0] ?? "there";
  const hour = new Date().getHours();
  const greeting =
    hour < 5 ? "Up late" : hour < 12 ? "Good morning" : hour < 18 ? "Good afternoon" : "Good evening";

  const retry = (
    <button className="rounded-full bg-cream px-5 py-2 font-bold text-ink"
      onClick={() => { setError(null); setRevision((n) => n + 1); }}>
      Try again
    </button>
  );
  if (error && !data) {
    return (
      <EmptyState
        icon={<Music4 className="h-10 w-10" />}
        title="Could not load your feed"
        subtitle={error}
        action={retry}
      />
    );
  }

  return (
    <div className="space-y-8">
      <h1 className="text-2xl font-bold tracking-tight sm:text-3xl">
        {greeting}, <span className="text-cream">{name}</span>
      </h1>
      {error && <div role="status" className="flex flex-wrap items-center justify-between gap-3 rounded-2xl bg-panel p-4">
        <span>Couldn’t refresh. You can still play these songs.</span>{retry}
      </div>}
      <nav aria-label="Feed" className="flex flex-wrap gap-2">
        {(["Home", "Discover", "Recently played"] as const).map((label) => (
          <button
            key={label}
            className="rounded-full bg-panel px-4 py-2 text-sm font-bold aria-pressed:bg-cream aria-pressed:text-ink"
            aria-pressed={view === label}
            onClick={() => setView(label)}
          >
            {label}
          </button>
        ))}
        <button className="chip" onClick={() => setRevision((n) => n + 1)}>
          ↻ Refresh
        </button>
      </nav>
      {view === "Home" &&
        (data ? (
          <Spotlight
            tracks={
              data.forYou.length ? data.forYou : data.trending.length ? data.trending : data.newReleases
            }
          />
        ) : (
          <div className="groove-skeleton h-72" />
        ))}

      {!data ? (
        <div className="space-y-8">
          <Section title="Trending now">
            <SkeletonCards />
          </Section>
          <Section title="Your daily mix">
            <SkeletonCards />
          </Section>
        </div>
      ) : view !== "Home" ? (
        <Section title={view === "Discover" ? "Weekly discovery" : "Recently played"}>
          {(() => {
            const list = view === "Discover" ? data.discover : data.recentPlays;
            return list.length ? (
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 xl:grid-cols-5">
                {list.map((s) => (
                  <div key={s.id} className="min-w-0 [&>div]:w-full">
                    <SongCard song={s} queue={list} />
                  </div>
                ))}
              </div>
            ) : (
              <p className="text-mist">No tracks here yet. Play something to shape your feed.</p>
            );
          })()}
        </Section>
      ) : (
        <>
          {!!data.recentPlays.length && (
            <Section title="Jump back in">
              <div className="grid grid-cols-2 gap-2 lg:grid-cols-3">
                {data.recentPlays.slice(0, 6).map((s) => {
                  const active = player.current?.id === s.id;
                  const Icon = active && player.isPlaying ? Pause : Play;
                  return (
                    <button
                      key={s.id}
                      className="flex min-w-0 items-center gap-2 rounded-2xl bg-panel pr-3 text-left hover:bg-primary"
                      onClick={() => (active ? player.toggle() : player.playSong(s, data.recentPlays))}
                    >
                      <Artwork className="size-12 sm:size-16" fileId={s.coverFileId} alt="" />
                      <span className="min-w-0 flex-1 truncate text-sm font-bold">
                        {s.title}
                        <small className="block truncate text-mist">{s.primaryArtist.name}</small>
                      </span>
                      <Icon className="shrink-0 text-cream" size={15} fill="currentColor" />
                    </button>
                  );
                })}
              </div>
            </Section>
          )}
          {data.forYou.length > 0 && (
            <Section title="Your daily mix">
              <Rail>
                {data.forYou.map((s) => (
                  <SongCard key={s.id} song={s} queue={data.forYou} />
                ))}
              </Rail>
            </Section>
          )}

          {!!data.radio?.length && data.recentPlays[0] && (
            <Section title={`Because you played ${data.recentPlays[0].title}`}>
              <Rail>
                {data.radio.map((s) => (
                  <SongCard key={s.id} song={s} queue={data.radio} />
                ))}
              </Rail>
            </Section>
          )}
          {!!data.taste.artists?.length && (
            <Section title="Your top artists">
              <div className="flex flex-wrap gap-2">
                {data.taste.artists.map((a) => (
                  <Link
                    key={a.id}
                    className="rounded-full bg-panel px-4 py-3 font-semibold hover:text-cream"
                    href={`/artists/${a.id}`}
                  >
                    {a.name}
                  </Link>
                ))}
              </div>
            </Section>
          )}
          {data.discoverArtists.length > 0 && (
            <Section title="Artists for you" href="/artists">
              <Rail>
                {data.discoverArtists.map((a) => (
                  <ArtistCard key={a.id} artist={a} />
                ))}
              </Rail>
            </Section>
          )}

          {[
            [hour < 7 || hour > 20 ? "Late night mix" : "Energy mix", data.mood],
            ["On repeat", data.onRepeat],
            ["New from artists you follow", data.radar],
          ].map(([label, items]) => {
            const tracks = items as SongDTO[];
            return tracks?.length ? (
              <Section key={String(label)} title={String(label)}>
                <Rail>
                  {tracks.map((song) => (
                    <SongCard key={song.id} song={song} queue={tracks} />
                  ))}
                </Rail>
              </Section>
            ) : null;
          })}
          {data.trending.length > 0 && (
            <Section title="Trending now">
              <Rail>
                {data.trending.map((s) => (
                  <SongCard key={s.id} song={s} queue={data.trending} />
                ))}
              </Rail>
            </Section>
          )}

          {data.newReleases.length > 0 && (
            <Section title="New releases">
              <Rail>
                {data.newReleases.map((s) => (
                  <SongCard key={s.id} song={s} queue={data.newReleases} />
                ))}
              </Rail>
            </Section>
          )}

          <Section title={data.followingArtists.length ? "Artists you follow" : "Find artists"}>
            {data.followingArtists.length > 0 ? (
              <Rail>
                {data.followingArtists.map((a) => (
                  <ArtistCard key={a.id} artist={a} />
                ))}
              </Rail>
            ) : (
              <EmptyState
                icon={<AudioLines className="h-10 w-10" />}
                title="You're not following anyone yet"
                subtitle="Find artists you love and hit Follow to see their music here."
              />
            )}
          </Section>
        </>
      )}
    </div>
  );
}
