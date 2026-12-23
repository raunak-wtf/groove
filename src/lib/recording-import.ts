import { createHash } from "node:crypto";
import { db } from "@/db";
import { invalidate } from "@/lib/server-cache";
import { bumpFeedVersion } from "@/lib/feed-events";
import {
  localFileMeta,
  readLocalFile,
  uploadFile,
  MAX_FILE_BYTES,
} from "@/lib/storage";
import { videoId } from "@/lib/mobile-sync";

const sql = db.$client;

// Only the editor-approved file can supply bytes. Search never supplies a URL.
async function publish(id: string) {
  return sql.begin(async (tx) => {
    const [source] =
      await tx`select * from approved_recordings where video_id=${id} and published_at is null for update skip locked`;
    if (!source) return false;
    const [lock] =
      await tx`select pg_try_advisory_xact_lock(hashtext(lower(${source.artist}))) as acquired`;
    if (!lock.acquired) return false;
    const [existing] =
      await tx`select s.id from songs s left join artists a on a.id=s.primary_artist_id
 where s.audio_file_id=${source.audio_file_id} or
 (lower(btrim(a.name))=lower(${source.artist}) and lower(btrim(s.title))=lower(${source.title})) limit 1`;
    const meta = await localFileMeta(source.audio_file_id);
    if (!existing && meta && process.env.STORAGE_PROVIDER !== "local") {
      // Bound large buffers to one staging upload across workers. A later match retries busy sources.
      const [slot] =
        await tx`select pg_try_advisory_xact_lock(809372,1) as acquired`;
      if (
        !slot.acquired ||
        !meta.mime.startsWith("audio/") ||
        !meta.size ||
        meta.size > MAX_FILE_BYTES
      )
        return false;
      const local = await readLocalFile(source.audio_file_id, null);
      if (!local?.ok) return false;
      const bytes = await local.arrayBuffer();
      if (bytes.byteLength !== meta.size) return false;
      const digest = createHash("sha256")
        .update(new Uint8Array(bytes))
        .digest("hex");
      const [asset] =
        await tx`select dropin_id from recording_assets where sha256=${digest}`;
      let remote = asset?.dropin_id;
      if (!remote) {
        const uploaded = await uploadFile(
          new File([bytes], meta.name, { type: meta.mime }),
          true,
        );
        if (
          uploaded.provider !== "dropin" ||
          !/^[\w-]{1,256}$/.test(uploaded.id)
        )
          throw Error("Invalid Dropin response");
        remote = uploaded.id;
        await tx`insert into recording_assets(sha256,dropin_id) values(${digest},${remote})`;
      }
      await tx`update approved_recordings set dropin_audio_id=${remote} where video_id=${id}`;
    }
    const [row] =
      await tx`select publish_approved_recording(${id}) as published`;
    return Boolean(row.published);
  });
}

export async function matchRecordings(raw: string[]) {
  const ids = [
    ...new Set(
      raw
        .map((id) => (id.startsWith("yt:") ? id : "yt:" + id))
        .filter((id) => videoId.test(id)),
    ),
  ].slice(0, 10);
  if (!ids.length) return;
  const pending =
    await sql`select video_id from approved_recordings where video_id in ${sql(ids)} and published_at is null`;
  let updated = false;
  for (const row of pending) {
    try {
      if (await publish(row.video_id)) updated = true;
    } catch {
      console.warn("Approved recording import deferred");
    }
  }
  if (updated) {
    await Promise.all(
      ["artists:", "songs:", "public-songs:"].map((prefix) =>
        invalidate(prefix),
      ),
    );
    await bumpFeedVersion();
  }
}
