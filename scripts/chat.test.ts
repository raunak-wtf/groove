import { test } from "node:test";
import assert from "node:assert/strict";
import {
  chatUploadAllowed,
  normalizeChatUsername,
  chatSearchTerm,
  parseAttachment,
  parseChatDisplayName,
  parseMessageBody,
  parseReaction,
  serializeChatProfile,
} from "../src/lib/chat";

const attachment = {
  fileId: "276cfcb5-a591-4b36-9f4a-a85746a897e7",
  name: "Clip.mp4",
  mime: "video/mp4",
  size: 1024,
};

test("accepts text, attachments and replies with bounds", () => {
  assert.equal(parseMessageBody({ content: " Hello " })?.content, "Hello");
  assert.equal(parseMessageBody({ attachment })?.attachment?.fileId, attachment.fileId);
  assert.equal(
    parseMessageBody({ content: "Reply", replyToId: "80aa11fd-4513-4151-aac7-28bd69fc1030" })?.replyToId,
    "80aa11fd-4513-4151-aac7-28bd69fc1030",
  );
  assert.equal(parseMessageBody({}), null);
  assert.equal(parseMessageBody({ content: "x".repeat(5000) })?.content.length, 4000);
  assert.equal(parseAttachment({ ...attachment, size: -1 }), null);
  assert.equal(parseAttachment({ ...attachment, mime: "bad mime" }), null);
});

test("accepts only compact emoji reactions", () => {
  assert.equal(parseReaction({ emoji: "❤️" }), "❤️");
  assert.equal(parseReaction({ emoji: "👍👍" }), "👍👍");
  assert.equal(parseReaction({ emoji: "not emoji" }), null);
  assert.equal(parseReaction({ emoji: "x".repeat(40) }), null);
});

test("validates and reserves Telegram-style chat usernames", () => {
  assert.equal(normalizeChatUsername(" @Raunak_Singh "), "raunak_singh");
  assert.equal(normalizeChatUsername("user123"), "user123");
  assert.equal(normalizeChatUsername("@Tanu"), "tanu");
  assert.equal(normalizeChatUsername("abc"), null);
  assert.equal(normalizeChatUsername("help"), null);
  assert.equal(normalizeChatUsername("root"), null);
  assert.equal(normalizeChatUsername("a".repeat(33)), null);
  assert.equal(normalizeChatUsername("_private"), null);
  assert.equal(normalizeChatUsername("private_"), null);
  assert.equal(normalizeChatUsername("bad__name"), null);
  assert.equal(normalizeChatUsername("admin"), null);
  assert.equal(normalizeChatUsername(123), null);
  assert.equal(parseChatDisplayName("  Aarya   Singh ", "Fallback"), "Aarya Singh");
  assert.equal(parseChatDisplayName("", "Fallback"), "Fallback");
});

test("restricts chat uploads to safe media and document types", () => {
  assert.ok(chatUploadAllowed({ name: "Song.mp3", type: "audio/mpeg", size: 10 }));
  assert.ok(chatUploadAllowed({ name: "Doc.pdf", type: "application/pdf", size: 10 }));
  assert.ok(chatUploadAllowed({ name: "Notes.txt", type: "application/octet-stream", size: 10 }));
  assert.equal(chatUploadAllowed({ name: "Page.svg", type: "image/svg+xml", size: 10 }), false);
  assert.equal(chatUploadAllowed({ name: "App.exe", type: "application/octet-stream", size: 10 }), false);
  assert.equal(chatUploadAllowed({ name: "Big.mp4", type: "video/mp4", size: 51 * 1024 * 1024 }), false);
});

test("serializes chat profiles in camelCase for the Android client", () => {
  const profile = serializeChatProfile({
    username: "raunak",
    display_name: "Raunak",
    created_at: "2026-01-01T00:00:00Z",
    updated_at: "2026-01-02T00:00:00Z",
  });
  assert.deepEqual(profile, {
    username: "raunak",
    displayName: "Raunak",
    createdAt: "2026-01-01T00:00:00Z",
    updatedAt: "2026-01-02T00:00:00Z",
  });
  assert.equal("display_name" in profile, false);
});

test("chat accepts encrypted files and voice notes within upload limits", () => {
  assert.ok(chatUploadAllowed({ name: "private.gchat", type: "application/octet-stream", size: 65536 }));
  assert.ok(chatUploadAllowed({ name: "voice.m4a", type: "audio/mp4", size: 1024 }));
  assert.equal(chatUploadAllowed({ name: "private.gchat", type: "application/octet-stream", size: 52428801 }), false);
});

test("contact lookup accepts partial handles with or without @ and keeps display names", () => {
  for (const query of ["@tanu", "tanu", " @ Tanu ", "TANU"]) {
    assert.equal(chatSearchTerm(query), "tanu");
  }
  assert.equal(chatSearchTerm("@ta"), "ta");
  assert.equal(chatSearchTerm("  Alice B  "), "alice b");
  assert.equal(chatSearchTerm("@"), "");
  assert.equal(chatSearchTerm("%"), "");
});
