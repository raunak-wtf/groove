"use client";

import {
  DndContext,
  KeyboardSensor,
  PointerSensor,
  closestCenter,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import {
  SortableContext,
  useSortable,
  sortableKeyboardCoordinates,
  verticalListSortingStrategy,
  arrayMove,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { GripVertical, Shuffle, X, AudioLines } from "lucide-react";
import {useState} from "react";
import {api} from "@/lib/client";
import { usePlayer,useToast } from "./providers";
import { Artwork } from "./artwork";
import type { SongDTO } from "@/lib/types";

function Item({ song, remove, list }: { song: SongDTO; remove: () => void;list?:SongDTO[] }) {
  const player = usePlayer();
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: song.id,
    disabled: !!player.jam,
  });
  return (
    <div
      ref={setNodeRef}
      style={{ transform: CSS.Transform.toString(transform), transition, zIndex: isDragging ? 2 : 0 }}
      className={`relative flex items-center rounded-2xl py-1 ${isDragging ? "bg-brand-deep shadow-xl" : "hover:bg-softwhite/5"}`}
    >
      {!player.jam && (
        <button
          {...attributes}
          {...listeners}
          className="touch-none cursor-grab p-3 text-mist active:cursor-grabbing"
          aria-label={`Move ${song.title}`}
        >
          <GripVertical size={18} />
        </button>
      )}
      <button
        className="flex min-w-0 flex-1 items-center gap-3 text-left"
        disabled={!!player.jam}
        onClick={() => player.playSong(song,list??player.queue)}
      >
        <Artwork className="size-11" fileId={song.coverFileId} alt="" />
        <span className="min-w-0">
          <strong className="block truncate">{song.title}</strong>
          <small className="block truncate text-midgrey">{song.primaryArtist.name}</small>
        </span>
      </button>
      {!player.jam && (
        <button
          className="p-3 text-midgrey hover:text-cream"
          aria-label={`Remove ${song.title}`}
          onClick={remove}
        >
          <X size={17} />
        </button>
      )}
    </div>
  );
}

export function QueuePanel({ close }: { close: () => void }) {
  const player = usePlayer();
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
  const {toast}=useToast();
  const [saving,setSaving]=useState(false);
  const [name,setName]=useState("");
  const song = player.current;
  if (!song) return null;
  const tracks = player.queue.slice(player.queue.findIndex((s) => s.id === song.id) + 1);
  const hasExternal = [song,...tracks].some(t=>t.id.startsWith("yt:"));
  return (
    <aside className="queue-panel" aria-label="Play queue">
      <div className="flex items-center justify-between">
        <h2 className="text-2xl font-bold">Play queue</h2>
        <button className="chip" onClick={()=>hasExternal ? toast("Only Groove tracks can be saved to playlists.", "error") : setSaving(!saving)}>Save</button>
        <button className="p-3" onClick={close} aria-label="Close queue">
          <X />
        </button>
      </div>
      {saving&&!hasExternal&&<form className="flex gap-2" onSubmit={async e=>{
        e.preventDefault();if(!name.trim())return;
        try{await api("/api/playlists",{method:"POST",body:JSON.stringify({name,songIds:[song,...tracks].map(t=>t.id)})});window.dispatchEvent(new Event("playlist-change"));setSaving(false);toast("Saved now playing and upcoming songs")}catch{toast("Couldn’t save queue","error")}
      }}><input autoFocus required className="field" maxLength={100} value={name} onChange={e=>setName(e.target.value)} placeholder="Playlist name"/><button className="chip primary">Create</button></form>}
      <div className="my-3 flex items-center gap-3 rounded-3xl bg-brand-deep p-3">
        <Artwork className="size-14" fileId={song.coverFileId} alt="" />
        <div className="min-w-0">
          <span className="flex items-center gap-1 text-xs font-bold text-cream">
            <AudioLines size={15} />
            {player.isPlaying ? "Playing now" : "Paused"}
          </span>
          <strong className="block truncate">{song.title}</strong>
        </div>
      </div>
      <div className="mb-2 flex items-center gap-3">
        <h3 className="mr-auto font-bold">Up next · {tracks.length}</h3>
        {!player.jam && tracks.length > 1 && (
          <button className="p-2" aria-label="Shuffle upcoming songs" onClick={player.shuffleUpcoming}>
            <Shuffle size={18} />
          </button>
        )}
        {!player.jam && !!tracks.length && (
          <button
            className="rounded-full bg-softwhite/10 px-4 py-2 text-sm"
            onClick={() => player.setUpcoming([])}
          >
            Clear
          </button>
        )}
      </div>
      {!tracks.length && (
        <p className="py-4 text-sm text-mist">
          {player.autoplay && !player.jam
            ? "Autoplay will pick similar songs when this ends."
            : "Add a song from its menu."}
        </p>
      )}
      <div className="min-h-0 flex-1 overflow-y-auto overscroll-contain">
        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return;
            const from = tracks.findIndex((s) => s.id === active.id),
              to = tracks.findIndex((s) => s.id === over.id);
            if (from >= 0 && to >= 0) player.setUpcoming(arrayMove(tracks, from, to));
          }}
        >
          <SortableContext items={tracks} strategy={verticalListSortingStrategy}>
            {tracks.map((track) => (
              <Item
                key={track.id}
                song={track}
                remove={() => player.setUpcoming(tracks.filter((s) => s.id !== track.id))}
              />
            ))}
          </SortableContext>
        </DndContext>
      </div>
    </aside>
  );
}

export function OrderedTracks({tracks,change}:{tracks:SongDTO[];change:(tracks:SongDTO[])=>void}){
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 5 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );
return (        <DndContext
          sensors={sensors}
          collisionDetection={closestCenter}
          onDragEnd={({ active, over }) => {
            if (!over || active.id === over.id) return;
            const from = tracks.findIndex((s) => s.id === active.id),
              to = tracks.findIndex((s) => s.id === over.id);
            if (from >= 0 && to >= 0) change(arrayMove(tracks, from, to));
          }}
        >
          <SortableContext items={tracks} strategy={verticalListSortingStrategy}>
            {tracks.map((track) => (
              <Item
                key={track.id}
                song={track}
                list={tracks} remove={() => change(tracks.filter((s) => s.id !== track.id))}
              />
            ))}
          </SortableContext>
        </DndContext>);}
