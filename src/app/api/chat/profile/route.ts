import type { NextRequest } from "next/server";
import { photoLimit, profilePhoto } from "@/lib/profile-photo";
import { uploadFile } from "@/lib/storage";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import {
  normalizeChatUsername,
  parseChatDisplayName,
  serializeChatProfile,
} from "@/lib/chat";

const sql = db.$client;

type ProfileRow = {
  username: string;
  display_name: string;
  created_at: Date | string;
  updated_at: Date | string;
};

export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const check = req.nextUrl.searchParams.get("check");
    if (check !== null) {
      const handle = normalizeChatUsername(check);
      if (!handle) return ok({ available: false });
      const [taken] = await sql`
        select 1 from chat_profiles where username = ${handle} and user_id <> ${user.id}`;
      return ok({ available: !taken });
    }
    const [profile] = await sql<ProfileRow[]>`
      select username, display_name, created_at, updated_at
      from chat_profiles where user_id = ${user.id}`;
    return ok({
      user: { id: user.id, name: user.name, image: user.image ?? null },
      profile: profile ? serializeChatProfile(profile) : null,
    });
  });
}

export function POST(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const multipart = req.headers
      .get("content-type")
      ?.startsWith("multipart/form-data");
    if (Number(req.headers.get("content-length")) > photoLimit + 16384)
      return fail("Choose a photo under 8 MB", 413);
    const form = multipart ? await req.formData().catch(() => null) : null;
    const body = multipart
      ? form && Object.fromEntries(form)
      : await req.json().catch(() => null);
    if (!body) return fail("Invalid profile");
    const username = normalizeChatUsername(body.username);
    if (!username && !(multipart && body.username === "")) {
      return fail(
        "Use 4–32 letters, numbers or underscores, starting with a letter.",
      );
    }
    const displayName = parseChatDisplayName(
      body.displayName,
      multipart ? "" : user.name,
    );
    if (!displayName) return fail("Display name required");
    const photo = form?.get("photo");
    const remove = form?.get("removePhoto") === "true";
    let image: string | null = null;
    if (photo != null) {
      if (!(photo instanceof File) || remove) return fail("Invalid photo");
      if (photo.size > photoLimit)
        return fail("Choose a photo under 8 MB", 413);
      if (username) {
        const [taken] =
          await sql`select 1 from chat_profiles where username = ${username} and user_id <> ${user.id}`;
        if (taken) return fail("That username is already taken", 409);
      }
      const clean = await profilePhoto(photo).catch(() => null);
      if (!clean)
        return fail(
          "Choose a still JPG, PNG or WebP photo up to 32 megapixels",
          415,
        );
      const stored = await uploadFile(clean, true).catch(() => null);
      if (!stored?.id || !/^[\w-]{1,256}$/.test(stored.id))
        return fail("Photo upload failed. Please try again.", 502);
      image = stored.id;
    }
    try {
      const result = await sql.begin(async (tx) => {
        const [account] = await tx`
          update "user" set name = ${displayName}, updated_at = now(),
          image = case when ${remove || image !== null} then ${image} else image end
          where id = ${user.id} returning id, name, image`;
        const [profile] = username
          ? await tx<ProfileRow[]>`
          insert into chat_profiles(user_id, username, display_name)
          values(${user.id}, ${username}, ${displayName})
          on conflict(user_id) do update set
            username = excluded.username, display_name = excluded.display_name, updated_at = now()
          returning username, display_name, created_at, updated_at`
          : await tx<ProfileRow[]>`
          update chat_profiles set display_name = ${displayName}, updated_at = now()
          where user_id = ${user.id} returning username, display_name, created_at, updated_at`;
        return {
          user: account,
          profile: profile ? serializeChatProfile(profile) : null,
        };
      });
      return ok(result, 201);
    } catch (error) {
      if ((error as { code?: string }).code === "23505")
        return fail("That username is already taken", 409);
      throw error;
    }
  });
}
