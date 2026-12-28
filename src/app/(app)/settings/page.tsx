"use client";
import { ProfileSettings } from "@/components/profile-settings";
import { LegalLinks } from "@/components/legal-links";
import { AndroidDownloads } from "@/components/android-downloads";
import { useState, useEffect } from "react";
import { api } from "@/lib/client";
import { authClient, useSession } from "@/lib/auth-client";
import { SoundControls } from "@/components/sound-controls";
import { useToast, usePlayer } from "@/components/providers";
import type { SongDTO } from "@/lib/types";
type Account = {
  sessions: { id: string; current: boolean; user_agent: string; created_at: string }[];
  hidden: { id: string; title: string }[];
  email: boolean;
  google: boolean;
  googleLinked: boolean;
};
type Device = {
  id: string;
  name: string;
  title: string;
  updated_at: string;
  playing: boolean;
  position_sec: number;
};
type ScrobbleStatus = { connected: boolean; user: string | null; enabled: boolean };
type ScrobbleState = {
  listenbrainz: ScrobbleStatus;
  lastfm: ScrobbleStatus & { configured: boolean };
};
export default function Settings() {
  const [genres,setGenres]=useState<string>();
  const [linking, setLinking] = useState(false);
  const [account, setAccount] = useState<Account>(),
    [devices, setDevices] = useState<Device[]>([]),
    [scrobble, setScrobble] = useState<ScrobbleState>(),
    [spotify, setSpotify] = useState(false);
  const { data } = useSession(),
    { toast } = useToast(),
    player = usePlayer();
  const load = () =>
    Promise.all([
      api<Account>("/api/account"),
      api<{ devices: Device[] }>("/api/devices"),
      api<ScrobbleState>("/api/scrobble").catch(() => null),
      api<{ configured: boolean }>("/api/import/spotify").catch(() => null),
    ])
      .then(([a, d, s, sp]) => {
        setAccount(a);
        setDevices(d.devices);
        if (s) setScrobble(s);
        setSpotify(!!sp?.configured);
      })
      .catch(() => toast("Couldn’t load account", "error"));
  useEffect(() => {
    if (new URLSearchParams(location.search).get("link") === "failed") {
      toast("Google wasn’t connected. Choose the same email as your Groove account.", "error");
      history.replaceState(null,"","/settings");
    }
  }, [toast]);
  useEffect(() => {
    void load();
  }, []);
  async function act(fn: () => Promise<unknown>, message: string) {
    try {
      const out = (await fn()) as { error?: { message?: string } } | undefined;
      if (out?.error) throw Error(out.error.message || "Request failed");
      toast(message);
      void load();
    } catch (e) {
      toast((e as Error).message, "error");
    }
  }
  const command = (target: string, command: string) =>
    api("/api/devices", { method: "POST", body: JSON.stringify({ target, command }) });
  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <LegalLinks />
      <h1 className="title">Settings</h1>
      {data?.user && <ProfileSettings key={data.user.id} />}
      <section className="surface space-y-3">
        <h2 className="text-xl font-bold">Music taste</h2>
        <p>Pick up to five favourite genres to guide discovery during your first five plays.</p>
        {genres === undefined ? <button className="chip" onClick={()=>void api<{genres:string[]}>("/api/taste/preferences").then(r=>setGenres(r.genres.join(", "))).catch(()=>toast("Couldn’t load genres","error"))}>Choose genres</button> :
        <form className="flex gap-2" onSubmit={e=>{
          e.preventDefault();
          void act(async()=>{await api("/api/taste/preferences",{method:"POST",body:JSON.stringify({genres:genres.split(",").map(g=>g.trim()).filter(Boolean)})});setGenres(undefined)},"Music taste saved");
        }}>
          <input className="field" value={genres} onChange={e=>setGenres(e.target.value)} placeholder="Pop, Indie, Hip Hop" aria-label="Genres separated by commas" />
          <button className="chip">Save</button>
        </form>}
      </section>
      <SoundControls />
      <section className="surface space-y-4">
        <h2 className="text-xl font-bold">Scrobbling</h2>
        <p>Send the songs you play and finish to your connected listening services.</p>
        <div className="space-y-3 rounded-3xl bg-brand-deep/50 p-4">
          <h3 className="font-bold">ListenBrainz</h3>
          {scrobble?.listenbrainz.connected ? (
            <>
              <p>
                Connected as <b>{scrobble.listenbrainz.user || "ListenBrainz user"}</b>
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  className="chip"
                  aria-pressed={scrobble.listenbrainz.enabled}
                  onClick={() =>
                    act(
                      () =>
                        api("/api/scrobble", {
                          method: "POST",
                          body: JSON.stringify({ enabled: !scrobble.listenbrainz.enabled }),
                        }),
                      scrobble.listenbrainz.enabled ? "Scrobbling paused" : "Scrobbling enabled",
                    )
                  }
                >
                  {scrobble.listenbrainz.enabled ? "Pause" : "Enable"}
                </button>
                <button
                  className="chip"
                  onClick={() =>
                    act(
                      () =>
                        api("/api/scrobble", {
                          method: "POST",
                          body: JSON.stringify({ disconnect: true }),
                        }),
                      "ListenBrainz disconnected",
                    )
                  }
                >
                  Disconnect
                </button>
              </div>
            </>
          ) : (
            <form
              className="flex flex-wrap gap-2"
              onSubmit={(e) => {
                e.preventDefault();
                const form = e.currentTarget;
                const token = String(new FormData(form).get("token") || "").trim();
                if (!token) return;
                void act(async () => {
                  const result = await api("/api/scrobble", {
                    method: "POST",
                    body: JSON.stringify({ token }),
                  });
                  form.reset();
                  return result;
                }, "ListenBrainz connected");
              }}
            >
              <input
                className="field min-w-0 flex-1"
                type="password"
                name="token"
                placeholder="ListenBrainz user token"
                autoComplete="off"
                required
              />
              <button className="chip">Connect</button>
            </form>
          )}
          <p className="text-sm text-midgrey">
            Copy your user token from ListenBrainz account settings. The token stays on the server.
          </p>
        </div>
        <div className="space-y-3 rounded-3xl bg-brand-deep/50 p-4">
          <h3 className="font-bold">Last.fm</h3>
          {scrobble?.lastfm.connected ? (
            <>
              <p>
                Connected as <b>{scrobble.lastfm.user || "Last.fm user"}</b>
              </p>
              <div className="flex flex-wrap gap-2">
                <button
                  className="chip"
                  aria-pressed={scrobble.lastfm.enabled}
                  onClick={() =>
                    act(
                      () =>
                        api("/api/scrobble", {
                          method: "POST",
                          body: JSON.stringify({
                            service: "lastfm",
                            enabled: !scrobble.lastfm.enabled,
                          }),
                        }),
                      scrobble.lastfm.enabled ? "Scrobbling paused" : "Scrobbling enabled",
                    )
                  }
                >
                  {scrobble.lastfm.enabled ? "Pause" : "Enable"}
                </button>
                <button
                  className="chip"
                  onClick={() =>
                    act(
                      () =>
                        api("/api/scrobble", {
                          method: "POST",
                          body: JSON.stringify({ service: "lastfm", disconnect: true }),
                        }),
                      "Last.fm disconnected",
                    )
                  }
                >
                  Disconnect
                </button>
              </div>
            </>
          ) : scrobble?.lastfm.configured ? (
            <button
              className="chip"
              onClick={async () => {
                try {
                  const result = await api<{ url?: string }>("/api/scrobble/lastfm");
                  if (result.url) location.assign(result.url);
                  else toast("Last.fm is unavailable right now", "error");
                } catch (error) {
                  toast((error as Error).message, "error");
                }
              }}
            >
              Connect Last.fm
            </button>
          ) : (
            <p className="text-sm text-midgrey">
              Add LASTFM_API_KEY and LASTFM_API_SECRET on the server to enable Last.fm.
            </p>
          )}
        </div>
      </section>
      {spotify && (
        <section className="surface space-y-4">
          <h2 className="text-xl font-bold">Import from Spotify</h2>
          <form
            className="flex flex-wrap gap-2"
            onSubmit={async (e) => {
              e.preventDefault();
              const form = e.currentTarget;
              const url = String(new FormData(form).get("url") || "").trim();
              if (!url) return;
              try {
                const result = await api<{
                  playlist: { name: string };
                  matched: number;
                  total: number;
                  unmatched: string[];
                }>("/api/import/spotify", { method: "POST", body: JSON.stringify({ url }) });
                toast(
                  `Imported ${result.matched} of ${result.total} tracks into ${result.playlist.name}`,
                );
                form.reset();
              } catch (error) {
                toast((error as Error).message, "error");
              }
            }}
          >
            <input
              className="field min-w-0 flex-1"
              name="url"
              placeholder="https://open.spotify.com/playlist/…"
              required
            />
            <button className="chip">Import</button>
          </form>
          <p className="text-sm text-midgrey">
            Public playlists are matched to songs already in the Groove catalog.
          </p>
        </section>
      )}
      <section className="surface space-y-4">
        <h2 className="text-xl font-bold">Listen across devices</h2>
        <p>
          Play a song on another signed-in browser to see it here. Remote controls need the other player
          open.
        </p>
        <button className="chip" onClick={load}>
          Refresh devices
        </button>
        {devices.map((d) => (
          <div key={d.id} className="space-y-2">
            <b>
              {d.name} · {d.title}
            </b>
            <p className="text-sm text-midgrey">{new Date(d.updated_at).toLocaleString()}</p>
            <div className="flex flex-wrap gap-2">
              <button
                className="chip primary"
                disabled={!!player.jam}
                onClick={() =>
                  act(async () => {
                    const r = await api<{ songs: SongDTO[]; id: string; seconds: number }>(
                      "/api/devices?from=" + encodeURIComponent(d.id),
                    );
                    if (!r.songs.some((s) => s.id === r.id)) throw Error("Track unavailable");
                    player.resumeQueue(r.songs, r.id, r.seconds);
                    if (d.playing) await command(d.id, "pause").catch(() => {});
                  }, "Queue loaded here")
                }
              >
                Continue here
              </button>
              {["play", "pause", "next"].map((c) => (
                <button
                  key={c}
                  className="chip capitalize"
                  onClick={() => act(() => command(d.id, c), "Sent to device")}
                >
                  {c}
                </button>
              ))}
            </div>
          </div>
        ))}
      </section>
      <section className="surface space-y-4">
        <h2 className="text-xl font-bold">Account</h2>
        <p>{data?.user.email}</p>
        {account?.google && (
          <div className="space-y-2">
            <p className="font-bold">Google sign-in</p>
            {account.googleLinked ? <p className="text-sm text-mist">Connected to {data?.user.email}</p> : <>
              <p className="text-sm text-mist">Choose the Google account for {data?.user.email} to keep your library and chats.</p>
              <button className="chip" disabled={linking} onClick={async () => {
                setLinking(true);
                try {
                  const result = await authClient.linkSocial({provider:"google", callbackURL:"/settings", errorCallbackURL:"/settings?link=failed"});
                  if (result.error) toast("Couldn’t connect Google. Check your email and try again.", "error");
                } catch { toast("Couldn’t reach Google. Try again.", "error"); }
                finally { setLinking(false); }
              }}>{linking ? "Connecting…" : "Connect Google"}</button>
            </>}
          </div>
        )}
        {account?.email && !data?.user.emailVerified && (
          <button
            className="chip"
            onClick={() =>
              act(
                () =>
                  authClient.sendVerificationEmail({
                    email: data!.user.email,
                    callbackURL: "/settings",
                  }),
                "Check your inbox",
              )
            }
          >
            Verify email
          </button>
        )}
        <details>
          <summary className="cursor-pointer">Change password</summary>
          <form
            className="mt-3 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              const form = e.currentTarget,
                f = new FormData(form);
              void act(async () => {
                const r = await authClient.changePassword({
                  currentPassword: String(f.get("current")),
                  newPassword: String(f.get("password")),
                  revokeOtherSessions: true,
                });
                if (!r.error) form.reset();
                return r;
              }, "Password changed");
            }}
          >
            <input
              type="password"
              className="field"
              name="current"
              required
              autoComplete="current-password"
              placeholder="Current password"
            />
            <input
              type="password"
              className="field"
              name="password"
              required
              minLength={8}
              autoComplete="new-password"
              placeholder="New password"
            />
            <button className="chip">Update & sign out other devices</button>
          </form>
        </details>
        <a href="/api/account?export=1" className="chip">
          Export library & history
        </a>
        <h3 className="font-bold">Signed-in sessions</h3>
        {account?.sessions.map((s) => (
          <div className="flex flex-wrap gap-2 items-center" key={s.id}>
            <div className="min-w-0 flex-1">
              <p className="truncate">{s.current ? "This device" : s.user_agent || "Browser"}</p>
              <small>{new Date(s.created_at).toLocaleString()}</small>
            </div>
            {!s.current && (
              <button
                className="chip"
                onClick={() =>
                  act(
                    () => api("/api/account?id=" + encodeURIComponent(s.id), { method: "DELETE" }),
                    "Session revoked",
                  )
                }
              >
                Sign out
              </button>
            )}
          </div>
        ))}
        <button
          className="chip"
          onClick={() => act(() => authClient.revokeOtherSessions(), "Other sessions revoked")}
        >
          Sign out other devices
        </button>
        <button
          className="chip"
          onClick={async () => {
            await authClient.signOut();
            location.assign("/login");
          }}
        >
          Sign out
        </button>
        {data?.user && (data.user as { role?: string }).role !== "super_admin" && (
          <details>
            <summary className="cursor-pointer">Delete account</summary>
            <form
              className="space-y-3 mt-4"
              onSubmit={async (e) => {
                e.preventDefault();
                const form = new FormData(e.currentTarget);
                try {
                  const r = await authClient.deleteUser({ password: String(form.get("password")) });
                  if (r.error) toast(r.error.message || "Deletion failed", "error");
                  else location.replace("/");
                } catch {
                  toast("Could not delete account", "error");
                }
              }}
            >
              <p>
                This permanently removes your account, playlists, listening history and hosted Jams.
                Export your library first. Enter your password and type DELETE to confirm.
              </p>
              <input
                className="field"
                type="password"
                name="password"
                placeholder="Current password"
                autoComplete="current-password"
                required
              />
              <input
                className="field"
                pattern="DELETE"
                required
                placeholder="DELETE"
                aria-label="Confirm deletion"
              />
              <button className="chip">Permanently delete account</button>
            </form>
          </details>
        )}
      </section>
      <section className="surface space-y-3">
        <h2 className="text-xl font-bold">Android app</h2>
        <AndroidDownloads />
      </section>
      {!!account?.hidden?.length && (
        <section className="surface space-y-3">
          <h2 className="font-bold">Hidden recommendations</h2>
          {account.hidden.map((t) => (
            <div key={t.id} className="flex justify-between gap-2">
              {t.title}
              <button
                className="chip"
                onClick={() =>
                  act(
                    () =>
                      api("/api/signals", {
                        method: "POST",
                        body: JSON.stringify({ id: t.id, action: "restore" }),
                      }),
                    "Restored",
                  )
                }
              >
                Restore
              </button>
            </div>
          ))}
        </section>
      )}
    </div>
  );
}
