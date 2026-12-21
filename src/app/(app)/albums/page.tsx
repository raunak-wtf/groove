"use client";
import { useState, useEffect } from "react";
import { api } from "@/lib/client";
import { useSession } from "@/lib/auth-client";
import type { SongDTO } from "@/lib/types";
import { Play, Shuffle, ArrowLeft } from "lucide-react";
import { Artwork } from "@/components/artwork";
import { SongRow } from "@/components/song-row";
import { usePlayer, useToast } from "@/components/providers";
type Release = {
  id: string;
  coverFileId?: string | null;
  title: string;
  artist: string;
  year: number | null;
  kind: string;
  tracks: string[];
  credits?: string;
};
export default function Albums() {
  const { data } = useSession();
  const canEdit = ["super_admin", "admin", "manager"].includes((data?.user as { role?: string })?.role ?? "");
  const [list, setList] = useState<Release[]>([]),
    [songs, setSongs] = useState<SongDTO[]>([]);
  const [selected, setSelected] = useState<Release>(),
    [tracks, setTracks] = useState<SongDTO[]>([]);
  const [q, setQ] = useState(""),
    [edit, setEdit] = useState(false),
    [chosen, setChosen] = useState<string[]>([]),
    [busy, setBusy] = useState(false);
  const { toast } = useToast(),
    player = usePlayer();
  const load = () =>
    Promise.all([
      api<{ releases: Release[] }>("/api/releases"),
      api<{ items: SongDTO[] }>("/api/songs?limit=200"),
    ])
      .then(([a, b]) => {
        setList(a.releases);
        setSongs(b.items);
      })
      .catch(() => toast("Couldn’t load albums", "error"));
  useEffect(() => {
    void load();
  }, []);
  const match = (s: string) => s.toLowerCase().includes(q.trim().toLowerCase());
  const filtered = songs.filter((s) => match(s.title + " " + s.primaryArtist.name));
  const used = new Set(list.flatMap((r) => r.tracks));
  const loose = filtered.filter((t) => !used.has(t.id));
  async function open(id: string) {
    try {
      const res = await api<{ release: Release; tracks: SongDTO[] }>("/api/releases?id=" + id);
      setSelected(res.release);
      setTracks(res.tracks);
    } catch {
      toast("Release unavailable", "error");
    }
  }
  useEffect(() => {
    const id = new URLSearchParams(location.search).get("id");
    if (id) void open(id);
  }, []);
  if (selected)
    return (
      <div className="space-y-6">
        <button className="chip" onClick={() => setSelected(undefined)}>
          <ArrowLeft size={18} /> All releases
        </button>
        <section className="surface record-hero">
          <Artwork fileId={tracks[0]?.coverFileId} alt="" className="record-cover aspect-square" />
          <div className="space-y-3">
            <small>
              {selected.kind} · {selected.year} · {tracks.length} tracks
            </small>
            <h1 className="title">{selected.title}</h1>
            <p>{tracks[0]?.primaryArtist.name}</p>
            <button
              disabled={!tracks.length}
              className="chip primary"
              onClick={() => player.playSong(tracks[0], tracks)}
            >
              <Play size={19} fill="currentColor" /> Play album
            </button>
            <button
              className="chip ml-2"
              disabled={tracks.length < 2}
              onClick={() => {
                const order = [...tracks];
                for (let i = order.length - 1; i > 0; i--) {
                  const j = Math.floor(Math.random() * (i + 1));
                  [order[i], order[j]] = [order[j], order[i]];
                }
                player.playSong(order[0], order);
              }}
            >
              <Shuffle size={18} /> Shuffle
            </button>
          </div>
        </section>
        {tracks.map((s) => (
          <SongRow key={s.id} song={s} queue={tracks} />
        ))}
        {selected.credits && <p className="surface whitespace-pre-line">Credits · {selected.credits}</p>}
      </div>
    );
  return (
    <div className="space-y-5">
      <div className="flex items-center justify-between">
        <h1 className="title">Albums & EPs</h1>
        {canEdit && (
          <button className="chip" onClick={() => setEdit(!edit)}>
            {edit ? "Cancel" : "+ Release"}
          </button>
        )}
      </div>
      <input
        className="field"
        placeholder="Search releases, artists and tracks"
        value={q}
        onChange={(e) => setQ(e.target.value)}
      />
      {edit && canEdit ? (
        <form
          className="surface space-y-4"
          onSubmit={async (e) => {
            e.preventDefault();
            const form = new FormData(e.currentTarget);
            setBusy(true);
            try {
              await api("/api/releases", {
                method: "POST",
                body: JSON.stringify({
                  title: form.get("title"),
                  kind: form.get("kind"),
                  year: Number(form.get("year")) || null,
                  tracks: chosen,
                  credits: form.get("credits"),
                }),
              });
              setEdit(false);
              setChosen([]);
              setQ("");
              await load();
            } catch {
              toast("Couldn’t publish release", "error");
            } finally {
              setBusy(false);
            }
          }}
        >
          <input className="field" required name="title" placeholder="Release title" maxLength={140} />
          <div className="flex gap-2">
            <select className="field" name="kind">
              <option>Album</option>
              <option>EP</option>
              <option>Single</option>
            </select>
            <input className="field" type="number" name="year" min="1800" max="2100" placeholder="Year" />
          </div>
          <textarea className="field" name="credits" placeholder="Composers, production and credits" />
          <p>Select tracks in order. The first sets the release artist and cover.</p>
          <div className="max-h-72 overflow-auto">
            {filtered.map((s) => (
              <button
                type="button"
                key={s.id}
                className="block w-full py-2 text-left"
                onClick={() =>
                  setChosen(chosen.includes(s.id) ? chosen.filter((i) => i !== s.id) : [...chosen, s.id])
                }
              >
                {chosen.includes(s.id) ? chosen.indexOf(s.id) + 1 : "+"} · {s.title} — {s.primaryArtist.name}
              </button>
            ))}
          </div>
          <button disabled={!chosen.length || busy} className="chip primary">
            Publish {chosen.length} tracks
          </button>
        </form>
      ) : (
        <>
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-4">
            {list
              .filter((r) => match(r.title + " " + r.artist))
              .map((r) => (
                <button className="record-tile text-left" key={r.id} onClick={() => open(r.id)}>
                  <Artwork
                    className="aspect-square mb-2"
                    fileId={r.coverFileId ?? songs.find((s) => s.id === r.tracks[0])?.coverFileId}
                    alt=""
                  />
                  <b>{r.title}</b>
                  <p>
                    {r.artist} · {r.kind}
                  </p>
                </button>
              ))}
          </div>
          <h2 className="text-xl font-bold">Other tracks</h2>
          {loose.map((s) => (
            <SongRow song={s} key={s.id} queue={loose} />
          ))}
        </>
      )}
    </div>
  );
}
