"use client";
import { useEffect, useState, useCallback } from "react";
import { ArrowLeft, ListMusic, Pencil, Play, Plus, Trash2 } from "lucide-react";
import { api } from "@/lib/client";
import type { SongDTO } from "@/lib/types";
import { usePlayer, useToast } from "./providers";
import { SongRow } from "./song-row";
import {OrderedTracks} from "./queue-panel";
import { Modal } from "./modal";
import { Artwork } from "./artwork";

type List = { id: string; name: string; songCount: number;folder?:string;description?:string;pinned?:boolean;visibility?:string;coverFileId?:string };
type Detail = List & { songs: SongDTO[] };
const pill =
  "inline-flex items-center justify-center gap-2 rounded-full bg-cream px-4 py-2.5 font-bold text-ink disabled:opacity-50";
const input = "w-full rounded-2xl bg-brand-deep px-4 py-3 text-softwhite placeholder:text-midgrey";
export function Playlists() {
  const [trash,setTrash]=useState(false);
  const [folder,setFolder]=useState("");
  const [sort,setSort]=useState("Manual");
  const [filter,setFilter]=useState("");
  const [lists, setLists] = useState<List[]>([]);
  const [detail, setDetail] = useState<Detail | null>(null);
  const [action, setAction] = useState<"New playlist" | "Rename playlist" | "Delete playlist" | null>(
    null,
  );
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [query, setQuery] = useState("");
  const [matches, setMatches] = useState<SongDTO[] | null>(null);
  const player = usePlayer();
  const { toast } = useToast();
  const refresh = useCallback(async () => {
    try {
      setLists((await api<{ playlists: List[] }>(trash?"/api/playlists?trash=1":"/api/playlists")).playlists);
    } catch {
      toast("Couldn’t load playlists.", "error");
    }
  }, [toast,trash]);
  useEffect(() => {
    void refresh();
    window.addEventListener("playlist-change", refresh);
    return () => window.removeEventListener("playlist-change", refresh);
  }, [refresh]);
  useEffect(() => {
    setMatches(null);
    if (!query.trim()) return;
    const controller = new AbortController();
    const timer = setTimeout(
      () =>
        void api<{ songs: SongDTO[] }>(`/api/search?q=${encodeURIComponent(query.trim())}`, {
          signal: controller.signal,
        })
          .then((data) => setMatches(data.songs))
          .catch(() => {
            if (!controller.signal.aborted) toast("Search failed", "error");
          }),
      250,
    );
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [query, toast]);
  async function run(task: () => Promise<void>) {
    if (busy) return;
    setBusy(true);
    try {
      await task();
    } catch (e) {
      toast((e as Error).message, "error");
    } finally {
      setBusy(false);
    }
  }
  async function open(id: string) {
    const { playlist } = await api<{ playlist: Detail }>(`/api/playlists/${id}`);
    setDetail(playlist);setFilter("");setSort("Manual");
    setQuery("");
  }
  async function submit() {
    if (action === "New playlist") {
      const { playlist } = await api<{ playlist: List }>("/api/playlists", {
        method: "POST",
        body: JSON.stringify({ name }),
      });
      setDetail({ ...playlist, songs: [] });
      setQuery("");
    } else if (detail) {
      const remove = action === "Delete playlist";
      await api(
        `/api/playlists/${detail.id}`,
        remove ? { method: "DELETE" } : { method: "PATCH", body: JSON.stringify({ name }) },
      );
      setDetail(remove ? null : { ...detail, name: name.trim() });
    }
    setAction(null);
    void refresh();
  }
  async function update(patch: Partial<List> & {order?:string[]},next?:SongDTO[]){
    if(!detail)return;
    await api("/api/playlists/"+detail.id,{method:"PATCH",body:JSON.stringify(patch)});
    setDetail({...detail,...patch,songs:next??detail.songs});void refresh();
  }
  const displayed=detail?.songs.filter(s=>(s.title+" "+s.primaryArtist.name).toLowerCase().includes(filter.toLowerCase()))??[];
  if(sort==="Title")displayed.sort((a,b)=>a.title.localeCompare(b.title));
  if(sort==="Artist")displayed.sort((a,b)=>a.primaryArtist.name.localeCompare(b.primaryArtist.name));
  return (
    <section className="space-y-4 rounded-[28px] bg-panel p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        {detail ? (
          <button
            disabled={busy}
            className="flex items-center gap-2 text-mist"
            onClick={() => {
              setDetail(null);
              setQuery("");
            }}
          >
            <ArrowLeft size={18} /> All playlists
          </button>
        ) : (
          <h2 className="text-xl font-bold">Playlists</h2>
        )}
        <button
          className={pill}
          disabled={busy}
          onClick={() => {
            setName("");setTrash(false);
            setAction("New playlist");
          }}
        >
          <Plus size={18} /> New playlist
        </button>
      </div>
      {detail ? (
        <div className="space-y-4">
          <div className="flex items-center gap-3">
            <Artwork className="size-16" fileId={detail.coverFileId||detail.songs[0]?.coverFileId} alt="" />
            <div className="min-w-0 flex-1">
              <h3 className="truncate text-xl font-bold">{detail.name}</h3>
              <small>{detail.songs.length} tracks</small>
            </div>
            <button
              className="p-2"
              aria-label="Rename playlist"
              disabled={busy}
              onClick={() => {
                setName(detail.name);
                setAction("Rename playlist");
              }}
            >
              <Pencil size={18} />
            </button>
            <button
              className="p-2"
              aria-label="Delete playlist"
              disabled={busy}
              onClick={() => setAction("Delete playlist")}
            >
              <Trash2 size={18} />
            </button>
          </div>
          <details className="rounded-2xl bg-brand/30 p-3">
            <summary className="cursor-pointer font-bold">Details & sharing · {detail.visibility??"private"}</summary>
            <form className="mt-4 space-y-3" key={detail.id} onSubmit={e=>{
              e.preventDefault();const f=new FormData(e.currentTarget);
              void run(async()=>{await update({description:String(f.get("description")),folder:String(f.get("folder")),pinned:f.has("pin"),visibility:String(f.get("visibility")),coverFileId:String(f.get("cover")||"")});toast("Playlist updated")})
            }}>
            <textarea className="field" name="description" maxLength={500} defaultValue={detail.description} placeholder="Description"/>
            <input className="field" name="folder" maxLength={50} placeholder="Folder" defaultValue={detail.folder}/>
            <label className="block"><input type="checkbox" name="pin" defaultChecked={detail.pinned}/> Pin to top</label>
            <select className="field" name="cover" aria-label="Playlist cover" defaultValue={detail.coverFileId??""}><option value="">First track artwork</option>{detail.songs.filter(s=>s.coverFileId).map(s=><option key={s.id} value={s.coverFileId!}>{s.title} artwork</option>)}</select>
            <select name="visibility" aria-label="Visibility" defaultValue={detail.visibility} className="field">
              <option value="private">Private</option><option value="link">Anyone signed in with link</option><option value="public">Public in Groove</option><option value="collaborative">Link holders can add songs</option>
            </select>
            <div className="flex flex-wrap gap-2"><button disabled={busy} className="chip primary">Save details</button>
            {detail.visibility&&detail.visibility!=="private"&&<button type="button" className="chip" onClick={()=>run(async()=>{await navigator.clipboard.writeText(location.origin+"/collection/"+detail.id);toast("Playlist link copied")})}>Copy link</button>}</div>
            </form>
          </details>
          {!!detail.songs.length && <div className="flex flex-wrap items-center gap-2"><input type="search" placeholder="Filter this playlist" className="field flex-1 basis-36" value={filter} onChange={e=>setFilter(e.target.value)}/><select className="chip" aria-label="Track order" value={sort} onChange={e=>setSort(e.target.value)}>{["Manual","Title","Artist","Reorder"].map(x=><option key={x}>{x}</option>)}</select></div>}
          {!!detail.songs.length && (
            <button className={pill} onClick={() => displayed.length && player.playSong(displayed[0], displayed)}>
              <Play size={17} fill="currentColor" /> Play playlist
            </button>
          )}
          <input
            className={input}
            value={query}
            type="search"
            placeholder="Find songs to add"
            aria-label="Find songs to add"
            onChange={(e) => setQuery(e.target.value)}
          />
          {query.trim() ? (
            <div className="max-h-72 overflow-y-auto">
              {matches === null
                ? "Searching…"
                : !matches.length
                  ? "No songs found"
                  : matches.map((song) => {
                      const added = detail.songs.some((s) => s.id === song.id);
                      return (
                        <button
                          key={song.id}
                          disabled={busy || added}
                          className="flex w-full items-center gap-3 rounded-xl p-2 text-left hover:bg-softwhite/10"
                          onClick={() =>
                            run(async () => {
                              await api(`/api/playlists/${detail.id}/songs`, {
                                method: "POST",
                                body: JSON.stringify({ songId: song.id }),
                              });
                              setDetail({ ...detail, songs: [song, ...detail.songs] });
                              void refresh();
                            })
                          }
                        >
                          <Artwork className="size-10" fileId={song.coverFileId} alt="" />
                          <span className="min-w-0 flex-1 truncate">
                            {song.title}
                            <small className="block">{song.primaryArtist.name}</small>
                          </span>
                          <span className="text-cream">{added ? "Added" : "+ Add"}</span>
                        </button>
                      );
                    })}
            </div>
          ) : (
            sort==="Reorder" && !filter ? <OrderedTracks tracks={detail.songs} change={next=>void run(async()=>{
              const removed=detail.songs.find(s=>!next.includes(s));
              if(removed){
                await api("/api/playlists/"+detail.id+"/songs?songId="+removed.id,{method:"DELETE"});
                setDetail({...detail,songs:next});void refresh();
              }else await update({order:next.map(s=>s.id)},next);
            })}/> : displayed.map((song) => (
              <SongRow
                key={song.id}
                compact
                song={song}
                queue={displayed}
                playlistId={detail.id}
                onSongRemoved={() => {
                  setDetail({ ...detail, songs: detail.songs.filter((s) => s.id !== song.id) });
                  void refresh();
                }}
              />
            ))
          )}
        </div>
      ) : (
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
          <div className="col-span-full flex flex-wrap gap-2"><button className="chip" aria-pressed={trash} onClick={()=>{setLists([]);setFolder("");setTrash(!trash)}}>{trash?"Back to playlists":"Recently deleted"}</button>
          {[...new Set(lists.map(l=>l.folder).filter(Boolean))].map(f=><button className="chip" key={f} aria-pressed={folder===f} onClick={()=>setFolder(folder===f?"":f!)}>{f}</button>)}</div>
          {lists.filter(l=>!folder||l.folder===folder).map((list) => (
            <button
              disabled={busy}
              className="flex items-center gap-3 rounded-2xl bg-brand-deep p-3 text-left hover:bg-primary"
              key={list.id}
              onClick={() => run(async()=>{if(!trash)return open(list.id);await api("/api/playlists/"+list.id,{method:"PATCH",body:JSON.stringify({restore:true})});void refresh();toast("Restored as private")})}
            >
              <ListMusic className="shrink-0 text-cream" />
              <span className="truncate font-bold">
                {trash?"Restore · ":list.pinned?"★ ":""}{list.name}
                <small className="block font-medium">{list.songCount} tracks</small>
              </span>
            </button>
          ))}
          {!lists.length && (
            <p className="text-sm text-midgrey">Create a playlist to collect your favorite tracks.</p>
          )}
        </div>
      )}
      <Modal
        open={!!action}
        title={action ?? ""}
        onClose={() => {
          if (!busy) setAction(null);
        }}
      >
        <form
          className="space-y-4"
          onSubmit={(e) => {
            e.preventDefault();
            void run(submit);
          }}
        >
          {action === "Delete playlist" ? (
            <p>Move “{detail?.name}” to Recently deleted? Sharing will stop.</p>
          ) : (
            <input
              required
              autoFocus
              maxLength={100}
              className={input}
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Playlist name"
              aria-label="Playlist name"
            />
          )}
          <button className={pill} disabled={busy || (action !== "Delete playlist" && !name.trim())}>
            {action === "Delete playlist" ? "Delete" : action === "New playlist" ? "Create" : "Save"}
          </button>
        </form>
      </Modal>
    </section>
  );
}
