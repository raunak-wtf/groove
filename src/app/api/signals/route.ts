import type {NextRequest} from "next/server";
import {db} from "@/db";
import {handle,ok,fail} from "@/lib/api";
import {requireUser} from "@/lib/session";
import {submitScrobbles} from "@/lib/scrobble";
export function POST(req:NextRequest){
 return handle(async()=>{
  const {user}=await requireUser(req);
  const {id,action}=await req.json();
  if(!/^[a-f0-9-]{36}$/i.test(id)||!["skip","finish","hide","restore"].includes(action))return fail("Unknown signal");
  await db.$client`insert into listener_signals(user_id,song_id,skips,finishes,hidden)
    select ${user.id},id,${action==="skip"?1:0},${action==="finish"?1:0},${action==="hide"} from songs where id=${id}
    on conflict(user_id,song_id) do update set skips=listener_signals.skips+excluded.skips,
    finishes=listener_signals.finishes+excluded.finishes, updated_at=now(),
    hidden=case when ${action==="hide"||action==="restore"} then excluded.hidden else listener_signals.hidden end`;
  if(action==="finish") void submitScrobbles(user.id,id,"single");
  return ok({updated:true})
 });
}
