"use client";
import {searched as recordSearch,tasteParams} from "@/lib/listening";

import { useEffect, useRef, useState } from "react";
import { Search as SearchIcon } from "lucide-react";
import { mergeTracks } from "@/lib/music-source";
import { api } from "@/lib/client";
import Link from "next/link";
import { useSession } from "@/lib/auth-client";
import { SongRow } from "@/components/song-row";
import { ArtistCard } from "@/components/artist-card";
import { Rail } from "@/components/section";
import { SkeletonRowList, EmptyState } from "@/components/skeletons";
import type { ArtistDTO, SongDTO } from "@/lib/types";

type Results = { songs: SongDTO[]; artists: ArtistDTO[] };

export default function SearchPage() {
  const { data } = useSession();
  const key = "groove-search:" + data?.user.id;
  const [history, setHistory] = useState<string[]>([]);
  const [albums, setAlbums] = useState<{ id: string; title: string; artist: string }[]>([]);
  useEffect(() => {
    try {
      setHistory(JSON.parse(localStorage.getItem(key) ?? "[]"));
    } catch {}
    void api<{ releases: typeof albums }>("/api/releases")
      .then((x) => setAlbums(x.releases ?? []))
      .catch(() => {});
  }, [key]);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [external, setExternal] = useState<SongDTO[]>([]);
  const [remoteError, setRemoteError] = useState(false);
  const [finding, setFinding] = useState(false);
  const songs = mergeTracks(results?.songs ?? [], external);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const query = q.trim();
    setExternal([]);
    setRemoteError(false);
    setFinding(query.length >= 2);
    if (!query) {
      setResults(null);
      setSearched(false);
      setLoading(false);
      return;
    }
    const controller = new AbortController();
    setLoading(true);
    timer.current = setTimeout(() => {
      if (query.length >= 2) {
        void api<{ songs: SongDTO[] }>(`/api/music?q=${encodeURIComponent(query)}`, {
          signal: controller.signal,
        })
          .then((r) => {
            if (!controller.signal.aborted) setExternal(r.songs);
          })
          .catch(() => {
            if (!controller.signal.aborted) setRemoteError(true);
          })
          .finally(() => {
            if (!controller.signal.aborted) setFinding(false);
          });
      }
      recordSearch(query);
      api<Results>(`/api/search?q=${encodeURIComponent(query)}&${tasteParams()}`, { signal: controller.signal })
        .then((r) => {
          if (controller.signal.aborted) return;
          setResults(r);
          setSearched(true);
        })
        .catch(() => {
          if (!controller.signal.aborted) setResults({ songs: [], artists: [] });
        })
        .finally(() => {
          if (!controller.signal.aborted) setLoading(false);
        });
    }, 180);
    return () => {
      controller.abort();
      if (timer.current) clearTimeout(timer.current);
    };
  }, [q]);

  return (
    <div className="space-y-6">
      <h1 className="text-3xl font-extrabold tracking-tight">Search</h1>

      <div className="relative">
        <SearchIcon className="absolute top-1/2 left-5 h-5 w-5 -translate-y-1/2 text-midgrey" />
        <input
          type="search"
          value={q}
          onChange={(e) => setQ(e.target.value)}
          placeholder="Tracks, artists, albums, lyrics or a YouTube link…"
          maxLength={120}
          onBlur={() => {
            if (!q.trim()) return;
            const recent = [q.trim(), ...history.filter((h) => h !== q.trim())].slice(0, 8);
            setHistory(recent);
            try {
              localStorage.setItem(key, JSON.stringify(recent));
            } catch {}
          }}
          autoFocus
          className="w-full rounded-full border border-softwhite/15 bg-panel py-4 pr-6 pl-13 text-lg text-softwhite placeholder:text-midgrey focus:border-cream/60 focus:outline-none"
        />
      </div>

      {!q && !!history.length && (
        <div className="flex flex-wrap gap-2">
          {history.map((h) => (
            <button className="chip" key={h} onClick={() => setQ(h)}>
              {h}
            </button>
          ))}
          <button
            className="chip"
            onClick={() => {
              setHistory([]);
              localStorage.removeItem(key);
            }}
          >
            Clear history
          </button>
        </div>
      )}
      <div className="flex flex-wrap gap-3">
        <Link href="/albums" className="chip">
          Albums & EPs
        </Link>
        {albums
          .filter((r) => (r.title + " " + r.artist).toLowerCase().includes(q.toLowerCase()))
          .slice(0, 6)
          .map((r) => (
            <Link key={r.id} className="chip" href={"/albums?id=" + r.id}>
              {r.title} · {r.artist}
            </Link>
          ))}
      </div>
      {loading && <SkeletonRowList count={5} />}

      {!loading && results && (
        <div className="space-y-8">
          {results.artists.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold">Artists</h2>
              <Rail>
                {results.artists.map((a) => (
                  <ArtistCard key={a.id} artist={a} onOpen={()=>recordSearch(q,undefined,a.id)} />
                ))}
              </Rail>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-lg font-bold">Songs</h2>
            {songs.length > 0 ? (
              <div>
                {songs.map((s, i) => (
                  <SongRow key={s.id} onPlay={()=>recordSearch(q,s.id,s.primaryArtist.id)} song={s} queue={songs} index={i} />
                ))}
              </div>
            ) : (
              !finding &&
              (searched || q.trim()) && (
                <EmptyState
                  icon={<SearchIcon className="h-10 w-10" />}
                  title="No matches"
                  subtitle={`Nothing found for “${q.trim()}”. Try another search.`}
                />
              )
            )}
            {remoteError && (
              <p role="status" className="text-sm text-midgrey">
                YouTube search is temporarily unavailable.
              </p>
            )}
            {finding && (
              <p role="status" className="text-sm text-midgrey">
                Finding more tracks…
              </p>
            )}
          </section>
        </div>
      )}

      {!results && !loading && (
        <EmptyState
          icon={<SearchIcon className="h-10 w-10" />}
          title="Find your sound"
          subtitle="Search for songs, artists or genres to start listening."
        />
      )}
    </div>
  );
}
