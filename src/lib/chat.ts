export const CHAT_UPLOAD_MAX_BYTES = 50 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const STORAGE_ID = /^[\w-]{1,256}$/;
const MIME = /^[a-z0-9/+.-]{1,120}$/i;

export type ChatAttachment = {
  fileId: string;
  name: string;
  mime: string;
  size: number;
};

export type ChatMessageInput = {
  content: string;
  attachment: ChatAttachment | null;
  replyToId: string | null;
};

export function parseAttachment(value: unknown): ChatAttachment | null {
  if (!value || typeof value !== "object") return null;
  const body = value as Record<string, unknown>;
  if (
    typeof body.fileId !== "string" ||
    !STORAGE_ID.test(body.fileId) ||
    typeof body.name !== "string" ||
    !body.name.trim() ||
    body.name.length > 240 ||
    typeof body.mime !== "string" ||
    !MIME.test(body.mime) ||
    typeof body.size !== "number" ||
    !Number.isInteger(body.size) ||
    body.size <= 0 ||
    body.size > CHAT_UPLOAD_MAX_BYTES
  ) return null;
  return {
    fileId: body.fileId,
    name: body.name.trim(),
    mime: body.mime,
    size: body.size,
  };
}

export function parseMessageBody(body: unknown): ChatMessageInput | null {
  if (!body || typeof body !== "object") return null;
  const raw = body as Record<string, unknown>;
  const content =
    typeof raw.content === "string" ? raw.content.trim().slice(0, 4000) : "";
  const attachment = raw.attachment == null ? null : parseAttachment(raw.attachment);
  const replyToId =
    typeof raw.replyToId === "string" && UUID.test(raw.replyToId) ? raw.replyToId : null;
  if (!content && !attachment) return null;
  return { content, attachment, replyToId };
}

export function parseReaction(body: unknown): string | null {
  if (!body || typeof body !== "object") return null;
  const emoji = (body as Record<string, unknown>).emoji;
  if (typeof emoji !== "string" || !emoji.trim()) return null;
  const value = emoji.trim();
  if (value.length > 32 || [...value].length > 8) return null;
  if (!/\p{Extended_Pictographic}/u.test(value)) return null;
  return value;
}

const ALLOWED_CHAT_MIME = new Set([
  "image/jpeg",
  "image/png",
  "image/gif",
  "image/webp",
  "video/mp4",
  "video/webm",
  "video/quicktime",
  "audio/mpeg",
  "audio/mp4",
  "audio/ogg",
  "audio/wav",
  "audio/webm",
  "audio/aac",
  "application/pdf",
  "application/zip",
  "application/json",
  "text/plain",
  "text/csv",
]);

const ALLOWED_EXTENSIONS = new Set([
  "jpg", "jpeg", "png", "gif", "webp",
  "mp4", "webm", "mov",
  "mp3", "m4a", "aac", "ogg", "oga", "wav",
  "pdf", "zip", "json", "txt", "csv", "log",
  "doc", "docx", "xls", "xlsx", "ppt", "pptx", "gchat",
]);

export function chatUploadAllowed(file: {
  name: string;
  type: string;
  size: number;
}): boolean {
  if (file.size <= 0 || file.size > CHAT_UPLOAD_MAX_BYTES) return false;
  const mime = (file.type || "").toLowerCase();
  if (ALLOWED_CHAT_MIME.has(mime)) return true;
  const extension = file.name.toLowerCase().split(".").pop() ?? "";
  return mime === "application/octet-stream" && ALLOWED_EXTENSIONS.has(extension);
}

export function serializeMessage(
  row: Record<string, unknown>,
  reactions: { emoji: string; count: number; mine: boolean }[] = [],
) {
  const attachment = row.attachmentFileId
    ? {
        fileId: String(row.attachmentFileId),
        name: String(row.attachmentName ?? "File"),
        mime: String(row.attachmentMime ?? "application/octet-stream"),
        size: Number(row.attachmentSize ?? 0),
      }
    : null;
  return {
    id: String(row.id),
    conversationId: String(row.conversationId),
    userId: String(row.userId),
    userName: String(row.userName ?? ""),
    userImage: row.userImage ? String(row.userImage) : null,
    content: String(row.content ?? ""),
    attachment,
    replyToId: row.replyToId ? String(row.replyToId) : null,
    replyTo: row.replyToId && row.replyUserId
      ? {
          id: String(row.replyToId),
          userId: String(row.replyUserId ?? ""),
          userName: String(row.replyUserName ?? ""),
          content: String(row.replyContent ?? ""),
        }
      : null,
    expiresAt: row.expiresAt ? new Date(row.expiresAt as string | Date).toISOString() : null,
    editedAt: row.editedAt ? new Date(row.editedAt as string | Date).toISOString() : null,
    forwarded: !!row.forwarded,
    saved: !!row.saved,
    pinned: !!row.pinned,
    createdAt: new Date(row.createdAt as string | Date).toISOString(),
    reactions,
  };
}

const USERNAME = /^[a-z][a-z0-9_]{2,30}[a-z0-9]$/;
const RESERVED_USERNAMES = new Set([
  "admin", "administrator", "groove", "help", "official", "root",
  "staff", "support", "system",
]);

/** Partial handles and display names are searchable before they form a valid handle. */
export function chatSearchTerm(value: string): string {
  const term = value.trim().replace(/^@+/, "").trim().toLowerCase();
  return term.length <= 80 && /[\p{L}\p{N}_]/u.test(term) ? term : "";
}

export function normalizeChatUsername(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const username = value.trim().replace(/^@+/, "").toLowerCase();
  if (
    !USERNAME.test(username) ||
    username.includes("__") ||
    RESERVED_USERNAMES.has(username)
  ) return null;
  return username;
}

export function parseChatDisplayName(value: unknown, fallback: string): string {
  if (typeof value !== "string") return fallback.trim().slice(0, 80);
  const name = value.trim().replace(/\s+/g, " ");
  return (name || fallback).trim().slice(0, 80);
}

// The Android client expects camelCase. Raw postgres rows are snake_case, so the
// profile endpoint must serialize through this helper (regression: display_name leak).
export function serializeChatProfile(row: {
  username: string;
  display_name: string;
  created_at: Date | string;
  updated_at: Date | string;
}) {
  return {
    username: row.username,
    displayName: row.display_name,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}
