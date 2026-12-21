import type { NextRequest } from "next/server";
import { db } from "@/db";
import { requireContentEditor } from "@/lib/session";
import { handle, fail, ok } from "@/lib/api";
import { approvedRecording } from "@/lib/mobile-sync";
import { readStoredFile } from "@/lib/storage";

async function storedMedia(id: string | null, kind: "audio" | "image") {
  if (!id) return true;
  const response = await readStoredFile(
    id,
    "bytes=0-15",
    AbortSignal.timeout(10000),
  );
  try {
    if (
      !response.ok ||
      !response.headers.get("content-type")?.startsWith(kind + "/")
    )
      return false;
    const reader = response.body?.getReader();
    if (!reader) return false;
    try {
      return !!(await reader.read()).value?.byteLength;
    } finally {
      await reader.cancel();
    }
  } finally {
    if (!response.bodyUsed) await response.body?.cancel();
  }
}

export function POST(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireContentEditor(req);
    const r = approvedRecording(await req.json().catch(() => null));
    if (!r)
      return fail("Provide an approved recording with uploaded media IDs");
    const verified = await Promise.all([
      storedMedia(r.audio, "audio"),
      storedMedia(r.cover, "image"),
      storedMedia(r.avatar, "image"),
    ]);
    if (!verified.every(Boolean))
      return fail(
        "Uploaded media is unavailable or has the wrong content type",
        422,
      );
    const rows =
      await db.$client`insert into approved_recordings(video_id,audio_file_id,title,artist,album,cover_file_id,avatar_file_id,duration_sec,approved_by)
    values(${r.id},${r.audio},${r.title},${r.artist},${r.album},${r.cover},${r.avatar},${r.duration},${user.id}) on conflict do nothing returning video_id`;
    return rows.length
      ? ok({ staged: true }, 201)
      : fail("Recording already registered", 409);
  });
}
export function DELETE(req: NextRequest) {
  return handle(async () => {
    await requireContentEditor(req);
    const id = req.nextUrl.searchParams.get("id") || "";
    const rows =
      await db.$client`delete from approved_recordings where video_id=${id} and published_at is null returning video_id`;
    return rows.length
      ? ok({ removed: true })
      : fail("No pending recording", 404);
  });
}
