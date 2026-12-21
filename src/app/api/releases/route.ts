import type {NextRequest} from "next/server";
import {desc,eq,inArray} from "drizzle-orm";
import {db} from "@/db";
import {artists,releases,songs} from "@/db/schema";
import {handle,ok,fail} from "@/lib/api";
import {requireUser,requireContentEditor} from "@/lib/session";
import {listSongsByIds} from "@/lib/queries";

export function GET(req:NextRequest){
 return handle(async()=>{
 const {user}=await requireUser(req);
 const id=req.nextUrl.searchParams.get("id");
 if(id){
 const [release]=await db.select().from(releases).where(eq(releases.id,id));
 if(!release)return fail("Release not found",404);
 return ok({release,tracks:await listSongsByIds(release.tracks,user.id)});
 }
 const list=await db.select({id:releases.id,title:releases.title,artist:artists.name,kind:releases.kind,year:releases.year,tracks:releases.tracks})
 .from(releases).innerJoin(artists,eq(artists.id,releases.artistId)).orderBy(desc(releases.year)).limit(500);
 const first = list.flatMap(r => r.tracks.slice(0,1));
 const covers = first.length ? await db.select({id:songs.id,cover:songs.coverFileId}).from(songs).where(inArray(songs.id,first)) : [];
 const byId = new Map(covers.map(s=>[s.id,s.cover]));
 return ok({releases:list.map(r=>({...r,coverFileId:byId.get(r.tracks[0])??null}))});
 });
}
export function POST(req:NextRequest){
 return handle(async()=>{
 const {user}=await requireContentEditor(req);
 const {title,kind,year,tracks,credits}=await req.json();
 if(typeof title!=="string"||!title.trim()||title.length>140||!["Album","EP","Single"].includes(kind)||
 !Array.isArray(tracks)||!tracks.length||tracks.length>100||new Set(tracks).size!==tracks.length||
 (year!=null&&(!Number.isInteger(year)||year<1800||year>2100)))return fail("Check the release details");
 const songs=await listSongsByIds(tracks,user.id);
 if(songs.length!==tracks.length)return fail("Tracks unavailable");
 const [release]=await db.insert(releases).values({title:title.trim(),kind,year,tracks,credits:String(credits??"").slice(0,2000),createdBy:user.id,artistId:songs[0].primaryArtist.id}).returning();
 return ok({release},201)
 });
}
