import type {NextRequest} from "next/server";
import {db} from "@/db";
import {handle,ok,fail} from "@/lib/api";
import {requireUser} from "@/lib/session";
const sql=db.$client;
export function GET(req:NextRequest){
 return handle(async()=>{
 const {user}=await requireUser(req);
 const [profile,people,lists]=await Promise.all([
 sql`select public_profile,share_activity,bio from listener_settings where user_id=${user.id}`,
 sql`select u.id,u.name,u.image,l.bio,f.target_id is not null as following,
 case when l.share_activity and f.target_id is not null then
 (select t.title from plays p join songs t on t.id=p.song_id where p.user_id=u.id and p.played_at>greatest(l.updated_at,now()-interval '24 hours') order by played_at desc limit 1) end as track
 from listener_settings l join "user" u on l.user_id=u.id
 left join listener_follows f on f.target_id=u.id and f.user_id=${user.id}
 where l.public_profile and u.id<>${user.id} order by following desc,u.name limit 100`,
 sql`select p.id,p.name,p.description,u.name as owner from playlists p join "user" u on u.id=p.user_id where p.visibility='public' and p.removed_at is null order by p.created_at desc limit 50`]);
 return ok({profile:profile[0]??{public_profile:false,share_activity:false,bio:""},people,lists});
 });
}
export function POST(req:NextRequest){
 return handle(async()=>{
 const {user}=await requireUser(req);const b=await req.json();
 if(typeof b.target==="string"){
   if(b.target===user.id)return fail("Invalid profile");
   if(b.follow===true)await sql`insert into listener_follows(user_id,target_id) select ${user.id},user_id from listener_settings where user_id=${b.target} and public_profile on conflict do nothing`;
   else await sql`delete from listener_follows where user_id=${user.id} and target_id=${b.target}`;
 }else{
   const visible=b.public_profile===true;
   await sql`insert into listener_settings(user_id,public_profile,share_activity,bio) values(${user.id},${visible},${visible&&b.share_activity===true},${String(b.bio??"").slice(0,180)})
   on conflict(user_id) do update set public_profile=excluded.public_profile,share_activity=excluded.share_activity,bio=excluded.bio,updated_at=case when listener_settings.share_activity<>excluded.share_activity then now() else listener_settings.updated_at end`;
 }
 return ok({updated:true})
 });
}
