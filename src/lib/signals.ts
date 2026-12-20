import {db} from "@/db";
export async function signals(uid:string){
 const rows=await db.$client<{id:string;hidden:boolean;bonus:number}[]>`
 with saved as (select distinct ps.song_id from playlist_songs ps join playlists p on p.id=ps.playlist_id where p.user_id=${uid} and p.removed_at is null),
 feedback as (select * from listener_signals where user_id=${uid})
 select coalesce(f.song_id,s.song_id) id,coalesce(f.hidden,false) hidden,
 (case when s.song_id is null then 0 else 1 end + least(3,coalesce(f.finishes,0))*.5 - least(4,coalesce(f.skips,0))*.9)::float8 bonus
 from feedback f full join saved s on s.song_id=f.song_id`;
 return Object.fromEntries(rows.map(r=>[r.id,r]));
}
