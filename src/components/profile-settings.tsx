"use client";
import { useEffect, useState } from "react";
import { api } from "@/lib/client";
import { useSession } from "@/lib/auth-client";
import { Avatar } from "./avatar";
import { useToast } from "./providers";

type Profile = {
  user: { name: string; image: string | null };
  profile: { username: string } | null;
};

export function ProfileSettings() {
  const { refetch } = useSession();
  const { toast } = useToast();
  const [current, setCurrent] = useState<Profile>();
  const [name, setName] = useState("");
  const [handle, setHandle] = useState("");
  const [photo, setPhoto] = useState<File>();
  const [preview, setPreview] = useState("");
  const [remove, setRemove] = useState(false);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [check, setCheck] = useState("");
  const original = current?.profile?.username ?? "";
  function reset(data: Profile) {
    setCurrent(data);
    setName(data.user.name);
    setHandle(data.profile?.username ?? "");
    setPhoto(undefined);
    setRemove(false);
    setError("");
  }
  useEffect(() => {
    const controller = new AbortController();
    api<Profile>("/api/chat/profile", { signal: controller.signal })
      .then(reset)
      .catch((e) => {
        if (!controller.signal.aborted) setError(e.message);
      });
    return () => controller.abort();
  }, []);
  useEffect(() => {
    if (!photo) return;
    const url = URL.createObjectURL(photo);
    setPreview(url);
    return () => URL.revokeObjectURL(url);
  }, [photo]);
  useEffect(() => {
    setCheck("");
    if (!handle || handle === original) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      api<{ available: boolean }>(
        "/api/chat/profile?check=" + encodeURIComponent(handle),
        { signal: controller.signal },
      )
        .then((r) =>
          setCheck(r.available ? "Available" : "Unavailable or invalid"),
        )
        .catch(() => {});
    }, 350);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [handle, original]);

  return (
    <section className="surface space-y-4">
      <h2 className="text-xl font-bold">Your Groove profile</h2>
      {current && (
        <form
          onSubmit={async (e) => {
            e.preventDefault();
            setSaving(true);
            setError("");
            const body = new FormData();
            body.set("displayName", name.trim());
            body.set("username", handle);
            if (photo) body.set("photo", photo);
            if (remove) body.set("removePhoto", "true");
            try {
              reset(
                await api<Profile>("/api/chat/profile", {
                  method: "POST",
                  body,
                }),
              );
              await refetch();
              toast("Profile updated");
            } catch (e) {
              setError((e as Error).message);
            } finally {
              setSaving(false);
            }
          }}
        >
          <fieldset disabled={saving} className="space-y-4">
            <div className="flex items-center gap-4">
              {photo ? (
                <img
                  className="size-20 rounded-full object-cover"
                  src={preview || undefined}
                  alt="New photo preview"
                />
              ) : (
                <Avatar
                  name={name}
                  image={remove ? null : current.user.image}
                  className="size-20"
                />
              )}
              <div className="space-y-2">
                <div className="flex flex-wrap gap-2">
                  <label className="chip cursor-pointer focus-within:ring-2">
                    Choose photo
                    <input
                      type="file"
                      className="sr-only"
                      accept="image/jpeg,image/png,image/webp"
                      onChange={(e) => {
                        const file = e.target.files?.[0];
                        e.target.value = "";
                        if (!file) return;
                        if (file.size > 8 * 1024 * 1024)
                          return setError("Choose a photo under 8 MB");
                        setError("");
                        setPhoto(file);
                        setRemove(false);
                      }}
                    />
                  </label>
                  {photo || remove ? (
                    <button
                      type="button"
                      className="chip"
                      onClick={() => {
                        setPhoto(undefined);
                        setRemove(false);
                      }}
                    >
                      Undo
                    </button>
                  ) : (
                    current.user.image && (
                      <button
                        type="button"
                        className="chip"
                        onClick={() => setRemove(true)}
                      >
                        Remove photo
                      </button>
                    )
                  )}
                </div>
                <p className="text-sm text-mist">
                  JPG, PNG or WebP · Up to 8 MB
                </p>
              </div>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="space-y-2">
                Display name
                <input
                  className="field"
                  required
                  maxLength={80}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </label>
              <label className="space-y-2">
                Username
                <input
                  className="field"
                  placeholder="@username"
                  required={!!original}
                  maxLength={33}
                  value={handle}
                  onChange={(e) =>
                    setHandle(
                      e.target.value.trim().replace(/^@+/, "").toLowerCase(),
                    )
                  }
                />
                <span className="text-sm text-mist" aria-live="polite">
                  {check || "4–32 letters, numbers or underscores"}
                </span>
              </label>
            </div>
            <p className="text-sm text-mist">
              Your name and photo appear across Groove.{" "}
              {original && handle !== original
                ? "Your old username will become available to others."
                : "Groove assigns a username automatically. You can change it here. Anyone can find your profile and message you."}
            </p>
            <button
              className="chip"
              aria-pressed="true"
              disabled={
                !name.trim() ||
                (!photo &&
                  !remove &&
                  handle === original &&
                  name === current.user.name)
              }
            >
              {saving ? "Saving…" : "Save profile"}
            </button>
          </fieldset>
        </form>
      )}
      {error && <p role="alert">{error}</p>}
      {!current && !error && <p>Loading profile…</p>}
    </section>
  );
}
