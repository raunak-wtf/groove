"use client";

import { useEffect, useRef, useState } from "react";
import { Search as SearchIcon } from "lucide-react";
import { api } from "@/lib/client";
import Link from "next/link";
import {useSession} from "@/lib/auth-client";
import { SongRow } from "@/components/song-row";
import { ArtistCard } from "@/components/artist-card";
import { Rail } from "@/components/section";
import { SkeletonRowList, EmptyState } from "@/components/skeletons";
import type { ArtistDTO, SongDTO } from "@/lib/types";

type Results = { songs: SongDTO[]; artists: ArtistDTO[] };

export default function SearchPage() {
  const {data}=useSession();
  const key="groove-search:"+data?.user.id;
  const [history,setHistory]=useState<string[]>([]);
  const [albums,setAlbums]=useState<{id:string;title:string;artist:string}[]>([]);
  useEffect(()=>{try{setHistory(JSON.parse(localStorage.getItem(key)??"[]"))}catch{}
    void api<{releases:typeof albums}>("/api/releases").then(x=>setAlbums(x.releases??[])).catch(()=>{})},[key]);
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Results | null>(null);
  const [loading, setLoading] = useState(false);
  const [searched, setSearched] = useState(false);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    if (timer.current) clearTimeout(timer.current);
    const query = q.trim();
    if (!query) {
      setResults(null);
      setSearched(false);
      setLoading(false);
      return;
    }
    const controller=new AbortController();
    setLoading(true);
    timer.current = setTimeout(() => {
      api<Results>(`/api/search?q=${encodeURIComponent(query)}`,{signal:controller.signal})
        .then((r) => {
          setResults(r);
          setSearched(true);
        })
        .catch(() => {if(!controller.signal.aborted)setResults({ songs: [], artists: [] })})
        .finally(() => {if(!controller.signal.aborted)setLoading(false)});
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
          placeholder="Tracks, artists, albums, lyrics…"
          maxLength={120}
          onBlur={()=>{if(!q.trim())return;const recent=[q.trim(),...history.filter(h=>h!==q.trim())].slice(0,8);setHistory(recent);try{localStorage.setItem(key,JSON.stringify(recent))}catch{}}}
          autoFocus
          className="w-full rounded-full border border-softwhite/15 bg-panel py-4 pr-6 pl-13 text-lg text-softwhite placeholder:text-midgrey focus:border-cream/60 focus:outline-none"
        />
      </div>

      {!q&&!!history.length&&<div className="flex flex-wrap gap-2">{history.map(h=><button className="chip" key={h} onClick={()=>setQ(h)}>{h}</button>)}<button className="chip" onClick={()=>{setHistory([]);localStorage.removeItem(key)}}>Clear history</button></div>}
      <div className="flex flex-wrap gap-3"><Link href="/albums" className="chip">Albums & EPs</Link>{albums.filter(r=>(r.title+" "+r.artist).toLowerCase().includes(q.toLowerCase())).slice(0,6).map(r=><Link key={r.id} className="chip" href={"/albums?id="+r.id}>{r.title} · {r.artist}</Link>)}</div>
      {loading && <SkeletonRowList count={5} />}

      {!loading && results && (
        <div className="space-y-8">
          {results.artists.length > 0 && (
            <section className="space-y-3">
              <h2 className="text-lg font-bold">Artists</h2>
              <Rail>
                {results.artists.map((a) => (
                  <ArtistCard key={a.id} artist={a} />
                ))}
              </Rail>
            </section>
          )}

          <section className="space-y-3">
            <h2 className="text-lg font-bold">Songs</h2>
            {results.songs.length > 0 ? (
              <div>
                {results.songs.map((s, i) => (
                  <SongRow key={s.id} song={s} queue={results.songs} index={i} />
                ))}
              </div>
            ) : (
              searched && (
                <EmptyState
                  icon={<SearchIcon className="h-10 w-10" />}
                  title="No matches"
                  subtitle={`Nothing found for “${q.trim()}”. Try another search.`}
                />
              )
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
