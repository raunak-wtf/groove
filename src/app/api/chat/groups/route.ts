import type { NextRequest } from "next/server";
import { db } from "@/db";
import { fail, handle, ok } from "@/lib/api";
import { requireUser } from "@/lib/session";
import { normalizeChatUsername } from "@/lib/chat";
import { changed } from "@/lib/chat-live";

const sql = db.$client;
const uuid = /^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/i;
const clean = (s: unknown) => (typeof s === "string" ? s.trim() : "");

export function GET(req: NextRequest) {
  return handle(async () => {
    const {
      user: { id: uid },
    } = await requireUser(req);
    const id = req.nextUrl.searchParams.get("id");
    if (!id)
      return ok({
        groups: await sql`
 select c.id,c.title,m.user_id is null as invited from chat_conversations c
 left join chat_members m on m.conversation_id=c.id and m.user_id=${uid}
 left join chat_invites i on i.conversation_id=c.id and i.user_id=${uid}
 where c.is_group and (m.user_id is not null or i.user_id is not null)
 order by invited desc,c.updated_at desc`,
      });
    if (!uuid.test(id)) return fail("Invalid group");
    return sql.begin(async (tx) => {
      const [group] =
        await tx`select c.title, coalesce(c.created_by, (select user_id from chat_members where conversation_id=c.id order by group_admin desc,created_at,user_id limit 1)) as created_by from chat_conversations c join chat_members m on m.conversation_id=c.id
 where c.is_group and c.id=${id} and m.user_id=${uid} for share of c`;
      if (!group) return fail("Group unavailable", 404);
      const members =
        await tx`select m.user_id as id,coalesce(p.display_name,u.name) as name,p.username,
 case when m.user_id=${group.created_by} then 'owner' when m.group_admin then 'admin' else 'member' end as role
 from chat_members m join "user" u on u.id=m.user_id left join chat_profiles p on p.user_id=m.user_id
 where m.conversation_id=${id} order by m.created_at,m.user_id`;
      const messages =
        await tx`select m.id,m.user_id as sender,coalesce(p.display_name,u.name) as name,m.content,m.announcement,
 m.poll_options as options, v.choice, to_char(m.created_at at time zone 'UTC','YYYY-MM-DD"T"HH24:MI:SS.US"Z"') as "createdAt",
 (select json_agg(n) from (select (select count(*) from chat_votes b where b.message_id=m.id and b.choice=k) as n
 from generate_series(0,jsonb_array_length(m.poll_options)-1) k order by k) counts) as votes
 from chat_messages m join "user" u on u.id=m.user_id left join chat_profiles p on p.user_id=m.user_id
 left join chat_votes v on v.message_id=m.id and v.user_id=${uid}
 where m.conversation_id=${id} and m.deleted_at is null and (m.expires_at is null or m.expires_at>now())
 order by m.created_at desc,m.id desc limit 100`;
      return ok({ title: group.title, members, messages });
    });
  });
}

export function POST(req: NextRequest) {
  return handle(async () => {
    const {
      user: { id: uid },
    } = await requireUser(req);
    const b = await req.json().catch(() => null);
    const action = clean(b?.action),
      content = clean(b?.content),
      id = clean(b?.id);
    if (action === "create") {
      if (!content || content.length > 80)
        return fail("Enter a name up to 80 characters");
      if (!(await sql`select 1 from chat_profiles where user_id=${uid}`).length)
        return fail("Create your chat profile first", 409);
      const group = await sql.begin(async (tx) => {
        const [row] =
          await tx`insert into chat_conversations(is_group,title,created_by) values(true,${content},${uid}) returning id`;
        await tx`insert into chat_members(conversation_id,user_id) values(${row.id},${uid})`;
        return row;
      });
      await changed(group.id, "change", [uid]);
      return ok({ id: group.id });
    }
    if (!uuid.test(id)) return fail("Invalid group");
    const extra = [uid];
    const result = await sql.begin(async (tx) => {
      const [group] =
        await tx`select created_by from chat_conversations where is_group and id=${id} for update`;
      if (!group) return fail("Group unavailable", 404);
      if (action === "accept" || action === "decline") {
        if (
          !(
            await tx`select 1 from chat_invites where conversation_id=${id} and user_id=${uid}`
          ).length
        )
          return fail("Invitation unavailable", 404);
        if (action === "accept") {
          const [size] =
            await tx`select count(*) as n from chat_members where conversation_id=${id}`;
          if (+size.n >= 200) return fail("Group full", 409);
          await tx`insert into chat_members(conversation_id,user_id) values(${id},${uid})`;
        }
        await tx`delete from chat_invites where conversation_id=${id} and user_id=${uid}`;
        return ok({ id });
      }
      const [me] =
        await tx`select group_admin from chat_members where conversation_id=${id} and user_id=${uid}`;
      if (!me) return fail("Group unavailable", 404);
      // If account deletion cleared the owner, prefer a serving admin, then the oldest member.
      if (group.created_by === null) {
        const [successor] = await tx`update chat_conversations set created_by=(
 select user_id from chat_members where conversation_id=${id} order by group_admin desc,created_at,user_id limit 1
 ) where id=${id} returning created_by`;
        group.created_by = successor.created_by;
      }
      const owner = group.created_by === uid,
        admin = owner || me.group_admin;
      if (action === "leave") {
        if (owner) {
          if (
            (
              await tx`select 1 from chat_members where conversation_id=${id} and user_id<>${uid} limit 1`
            ).length
          )
            return fail("Transfer ownership first", 409);
          extra.push(
            ...(
              await tx`select user_id from chat_invites where conversation_id=${id}`
            ).map((row) => row.user_id),
          );
          await tx`delete from chat_conversations where id=${id}`;
          return ok({ id });
        }
        await tx`delete from chat_members where conversation_id=${id} and user_id=${uid}`;
      } else if (action === "invite" && admin) {
        const username = normalizeChatUsername(content);
        if (!username) return fail("Enter a username");
        const [added] =
          await tx`insert into chat_invites(conversation_id,user_id,invited_by)
 select ${id},p.user_id,${uid} from chat_profiles p where p.username=${username}
 and not exists(select 1 from chat_members where conversation_id=${id} and user_id=p.user_id)
 on conflict do nothing returning user_id`;
        if (!added)
          return fail(
            "Unknown username, already invited or already a member",
            409,
          );
        extra.push(added.user_id);
      } else if (
        ["promote", "demote", "transfer", "remove"].includes(action) &&
        admin
      ) {
        const [other] =
          await tx`select group_admin from chat_members where conversation_id=${id} and user_id=${content}`;
        if (
          !other ||
          content === uid ||
          content === group.created_by ||
          (!owner && (action !== "remove" || other.group_admin))
        )
          return fail("Permission denied", 403);
        if (action === "transfer")
          await tx`update chat_conversations set created_by=${content} where id=${id}`;
        else if (action === "remove") {
          await tx`delete from chat_members where conversation_id=${id} and user_id=${content}`;
          extra.push(content);
        } else
          await tx`update chat_members set group_admin=${action === "promote"} where conversation_id=${id} and user_id=${content}`;
      } else if (action === "vote") {
        if (
          !uuid.test(content) ||
          !Number.isInteger(b.choice) ||
          b.choice < 0 ||
          b.choice > 9
        )
          return fail("Invalid vote");
        const rows = await tx`insert into chat_votes(message_id,user_id,choice)
 select id,${uid},${b.choice} from chat_messages where id=${content} and conversation_id=${id} and deleted_at is null and jsonb_array_length(poll_options)>${b.choice}
 on conflict(message_id,user_id) do update set choice=excluded.choice returning message_id`;
        if (!rows.length) return fail("Invalid option");
      } else if (
        action === "send" ||
        action === "poll" ||
        (action === "announce" && admin)
      ) {
        if (!content || content.length > 4000)
          return fail("Enter up to 4000 characters");
        const options: string[] = Array.isArray(b.options)
          ? b.options.map(clean)
          : [];
        if (
          action === "poll" &&
          (options.length < 2 ||
            options.length > 10 ||
            options.some((x) => !x || x.length > 100) ||
            new Set(options.map((x) => x.toLowerCase())).size !==
              options.length)
        )
          return fail("Enter 2–10 different options");
        await tx`insert into chat_messages(conversation_id,user_id,content,announcement,poll_options) values(${id},${uid},${content},${action === "announce"},${action === "poll" ? JSON.stringify(options) : null}::jsonb)`;
        await tx`update chat_conversations set updated_at=now() where id=${id}`;
      } else return fail("Permission denied", 403);
      return ok({ id });
    });
    if (result.ok) {
      await changed(id, "change");
      if (["leave", "decline"].includes(action))
        await changed(id, "change", extra);
      else if (extra.length > 1) await changed(id, "change", extra.slice(1));
    }
    return result;
  });
}
