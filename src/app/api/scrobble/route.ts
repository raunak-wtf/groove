import type { NextRequest } from "next/server";
import { handle, ok, fail } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { db } from "@/db";
import { lastfmConfigured, validateListenBrainzToken } from "@/lib/scrobble";

const sql = db.$client;

export function GET(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const [row] = await sql<
      {
        lb_connected: boolean;
        lb_user: string | null;
        lb_enabled: boolean;
        fm_connected: boolean;
        fm_user: string | null;
        fm_enabled: boolean;
      }[]
    >`select listenbrainz_token is not null and listenbrainz_token <> '' as lb_connected,
        listenbrainz_user as lb_user, scrobble_enabled as lb_enabled,
        lastfm_session_key is not null and lastfm_session_key <> '' as fm_connected,
        lastfm_user as fm_user, lastfm_enabled as fm_enabled
      from listener_settings where user_id=${user.id}`;
    return ok({
      listenbrainz: {
        connected: !!row?.lb_connected,
        user: row?.lb_user ?? null,
        enabled: !!row?.lb_enabled,
      },
      lastfm: {
        configured: lastfmConfigured(),
        connected: !!row?.fm_connected,
        user: row?.fm_user ?? null,
        enabled: !!row?.fm_enabled,
      },
    });
  });
}

export function POST(req: NextRequest) {
  return handle(async () => {
    const { user } = await requireUser(req);
    const body = (await req.json().catch(() => ({}))) as {
      service?: unknown;
      token?: unknown;
      enabled?: unknown;
      disconnect?: unknown;
    };
    if (body.service === "lastfm") {
      if (body.disconnect === true) {
        await sql`update listener_settings set lastfm_session_key=null, lastfm_user=null,
          lastfm_enabled=false, updated_at=now() where user_id=${user.id}`;
        return ok({ configured: lastfmConfigured(), connected: false, user: null, enabled: false });
      }
      if (typeof body.enabled === "boolean") {
        const updated = await sql`update listener_settings set lastfm_enabled=${body.enabled}, updated_at=now()
          where user_id=${user.id} and lastfm_session_key is not null and lastfm_session_key <> ''
          returning lastfm_user as "user"`;
        if (!updated.length) return fail("Connect Last.fm first", 400);
        return ok({
          configured: lastfmConfigured(),
          connected: true,
          user: updated[0].user,
          enabled: body.enabled,
        });
      }
      return fail("Nothing to update", 400);
    }
    if (body.disconnect === true) {
      await sql`update listener_settings set listenbrainz_token=null, listenbrainz_user=null,
        scrobble_enabled=false, updated_at=now() where user_id=${user.id}`;
      return ok({ connected: false, user: null, enabled: false });
    }
    if (typeof body.token === "string" && body.token.trim()) {
      const token = body.token.trim();
      if (token.length > 300) return fail("Invalid ListenBrainz token", 400);
      const username = await validateListenBrainzToken(token);
      if (!username) return fail("ListenBrainz rejected that token", 400);
      await sql`insert into listener_settings(user_id, listenbrainz_token, listenbrainz_user, scrobble_enabled)
        values (${user.id}, ${token}, ${username}, true)
        on conflict(user_id) do update set listenbrainz_token=excluded.listenbrainz_token,
        listenbrainz_user=excluded.listenbrainz_user, scrobble_enabled=true, updated_at=now()`;
      return ok({ connected: true, user: username, enabled: true });
    }
    if (typeof body.enabled === "boolean") {
      const updated = await sql`update listener_settings set scrobble_enabled=${body.enabled}, updated_at=now()
        where user_id=${user.id} and listenbrainz_token is not null and listenbrainz_token <> ''
        returning listenbrainz_user as "user"`;
      if (!updated.length) return fail("Connect ListenBrainz first", 400);
      return ok({ connected: true, user: updated[0].user, enabled: body.enabled });
    }
    return fail("Nothing to update", 400);
  });
}
