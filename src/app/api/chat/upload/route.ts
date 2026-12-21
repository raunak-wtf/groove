import type { NextRequest } from "next/server";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { uploadFile } from "@/lib/storage";
import { CHAT_UPLOAD_MAX_BYTES, chatUploadAllowed } from "@/lib/chat";

export async function POST(req: NextRequest) {
  return handle(async () => {
    await requireUser(req);
    const formData = await req.formData();
    const file = formData.get("file");
    if (!file || !(file instanceof File)) return fail("File required", 400);
    if (file.size > CHAT_UPLOAD_MAX_BYTES) return fail("File is too large (max 50 MB)", 400);
    if (!chatUploadAllowed(file)) return fail("This file type isn’t supported in chat", 415);

    const stored = await uploadFile(file);
    return ok({
      attachment: {
        fileId: stored.id,
        name: stored.name,
        mime: stored.mime,
        size: stored.size,
      },
      warning: stored.warning,
    }, 201);
  });
}
