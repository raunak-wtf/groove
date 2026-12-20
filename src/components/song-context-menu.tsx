"use client";

import { Ban, Radio, Heart, ListMusic, MoreHorizontal, Play, Plus, Share2, Trash2 } from "lucide-react";
import { useState } from "react";
import { api } from "@/lib/client";
import { usePlayer, useToast } from "@/components/providers";
import { Modal } from "@/components/modal";
import type { SongDTO } from "@/lib/types";

interface SimplePlaylist {
  id: string;
  name: string;
  songCount: number;
}

/**
 * Spotify-style 3-dot song menu for web.
 * Options: play next, add to queue, add to playlist, like,
 * remove from a playlist and share.
 */
export function SongContextMenu({
  song,
  playlistId,
  onSongRemoved,
}: {
  song: SongDTO;
  playlistId?: string;
  onSongRemoved?: () => void;
}) {
  const [name, setName] = useState("");
  const [creating, setCreating] = useState(false);
  const [open, setOpen] = useState(false);
  const [mode, setMode] = useState<"menu" | "playlists">("menu");
  const [playlists, setPlaylists] = useState<SimplePlaylist[]>([]);
  const player = usePlayer();
  const { toast } = useToast();

  const loadPlaylists = async () => {
    try {
      const res = await api<{ playlists: SimplePlaylist[] }>("/api/playlists");
      setPlaylists(res.playlists ?? []);
    } catch {
      setPlaylists([]);
    }
  };

  const handlePlayNext = () => {
    player.enqueue(song, true);
    toast("Playing next", "success");
    setOpen(false);
  };

  const handleAddToQueue = () => {
    player.enqueue(song);
    toast("Added to queue", "success");
    setOpen(false);
  };

  const handleLike = async () => {
    try {
      if (song.liked) {
        await api(`/api/songs/${song.id}/like`, { method: "DELETE" });
        song.liked = false;
        toast("Removed from Liked Songs");
      } else {
        await api(`/api/songs/${song.id}/like`, { method: "PUT" });
        song.liked = true;
        toast("Added to Liked Songs", "success");
      }
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setOpen(false);
  };

  const handleAddToPlaylist = async (plId: string, plName: string) => {
    try {
      await api(`/api/playlists/${plId}/songs`, {
        method: "POST",
        body: JSON.stringify({ songId: song.id }),
      });
      window.dispatchEvent(new Event("playlist-change"));
      toast(`Added to "${plName}"`, "success");
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setOpen(false);
  };

  const handleRemoveFromPlaylist = async () => {
    if (!playlistId) return;
    try {
      await api(`/api/playlists/${playlistId}/songs?songId=${song.id}`, { method: "DELETE" });
      onSongRemoved?.();
      toast("Removed from playlist", "success");
    } catch (e) {
      toast((e as Error).message, "error");
    }
    setOpen(false);
  };

  const handleShare = async () => {
    try {
      await navigator.clipboard.writeText(`${window.location.origin}/track/${song.id}`);
      toast("Link copied to clipboard", "success");
    } catch {}
    setOpen(false);
  };

  return (
    <>
      <button
        onClick={(e) => {
          e.stopPropagation();
          setOpen(true);
          setMode("menu");
        }}
        aria-label="More options"
        className="rounded-full p-2 text-midgrey transition-colors hover:bg-softwhite/10 hover:text-cream"
      >
        <MoreHorizontal className="h-4 w-4" />
      </button>

      <Modal open={open} onClose={() => setOpen(false)} title="" wide={false}>
        {mode === "playlists" ? (
          <div className="space-y-3">
            <h3 className="text-lg font-bold">Add to playlist</h3>
            <form
              className="flex gap-2"
              onSubmit={async (e) => {
                e.preventDefault();
                if (creating || !name.trim()) return;
                setCreating(true);
                try {
                  const { playlist } = await api<{ playlist: SimplePlaylist }>("/api/playlists", {
                    method: "POST",
                    body: JSON.stringify({ name }),
                  });
                  await handleAddToPlaylist(playlist.id, playlist.name);
                  setName("");
                } catch (e) {
                  toast((e as Error).message, "error");
                } finally {
                  setCreating(false);
                }
              }}
            >
              <input
                className="min-w-0 flex-1 rounded-full bg-brand-deep px-4"
                maxLength={100}
                value={name}
                placeholder="New playlist name"
                aria-label="New playlist name"
                onChange={(e) => setName(e.target.value)}
              />
              <button
                className="rounded-full bg-cream px-4 py-3 font-bold text-ink disabled:opacity-50"
                disabled={!name.trim() || creating}
              >
                Create &amp; add
              </button>
            </form>
            <div className="max-h-64 space-y-2 overflow-y-auto">
              {playlists.map((pl) => (
                <button
                  key={pl.id}
                  onClick={() => handleAddToPlaylist(pl.id, pl.name)}
                  className="flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left transition-colors hover:bg-softwhite/5"
                >
                  <ListMusic className="h-5 w-5 text-cream" />
                  <div className="flex-1">
                    <p className="font-semibold">{pl.name}</p>
                    <p className="text-xs text-midgrey">{pl.songCount} songs</p>
                  </div>
                  <Plus className="h-4 w-4 text-midgrey" />
                </button>
              ))}
              {playlists.length === 0 && (
                <p className="py-4 text-center text-sm text-midgrey">
                  Create your first playlist above.
                </p>
              )}
            </div>
          </div>
        ) : (
          <div className="space-y-1">
            <p className="mb-3 truncate text-sm font-bold text-mist">{song.title}</p>
            {!player.jam && player.current?.id !== song.id && (
              <MenuItem icon={Play} label="Play next" onClick={handlePlayNext} />
            )}
            {!player.jam && player.current?.id !== song.id && (
              <MenuItem icon={Plus} label="Add to queue" onClick={handleAddToQueue} />
            )}
            <MenuItem
              icon={ListMusic}
              label="Add to playlist…"
              onClick={() => {
                setMode("playlists");
                void loadPlaylists();
              }}
            />
            <MenuItem icon={Heart} label={song.liked ? "Unlike" : "Like"} onClick={handleLike} />

            {playlistId && (
              <MenuItem
                icon={Trash2}
                label="Remove from this playlist"
                danger
                onClick={handleRemoveFromPlaylist}
              />
            )}
            {!player.jam&&<MenuItem icon={Radio} label="Start song radio" onClick={async()=>{
              try{const data=await api<{songs:SongDTO[]}>("/api/recommendations?seed="+song.id);player.playSong(song,[song,...data.songs]);setOpen(false)}catch{toast("Radio unavailable","error")}
            }}/>}
            <MenuItem icon={Ban} label="Not interested" onClick={async()=>{
              try{await api("/api/signals",{method:"POST",body:JSON.stringify({id:song.id,action:"hide"})});window.dispatchEvent(new Event("groove-feedback"));toast("Hidden from recommendations. Restore in Settings.");setOpen(false)}catch{toast("Couldn’t save preference","error")}
            }}/>
            <MenuItem icon={Share2} label="Share" onClick={handleShare} />
          </div>
        )}
      </Modal>
    </>
  );
}

function MenuItem({
  icon: Icon,
  label,
  onClick,
  danger,
}: {
  icon: React.ComponentType<{ className?: string }>;
  label: string;
  onClick: () => void;
  danger?: boolean;
}) {
  return (
    <button
      onClick={onClick}
      className={`flex w-full items-center gap-3 rounded-2xl px-4 py-3 text-left text-sm font-semibold transition-colors ${
        danger ? "text-red-300 hover:bg-red-400/10" : "text-softwhite hover:bg-softwhite/5"
      }`}
    >
      <Icon className="h-4 w-4" />
      {label}
    </button>
  );
}
