"use client";
import {useParams} from "next/navigation";
import {useEffect,useState} from "react";
import {api} from "@/lib/client";
import {SongRow} from "@/components/song-row";
import {usePlayer,useToast} from "@/components/providers";
import type {SongDTO} from "@/lib/types";

type Shared={name:string;description:string;ownerName:string;visibility:string;songs:SongDTO[]};
export default function Collection(){
 const {id}=useParams<{id:string}>();
 const [list,setList]=useState<Shared>(),[error,setError]=useState("Loading…"),[q,setQ]=useState(""),[matches,setMatches]=useState<SongDTO[]>([]);
 const p=usePlayer(),{toast}=useToast();
 useEffect(()=>{api<{playlist:Shared}>("/api/playlists/"+id).then(r=>setList(r.playlist)).catch(()=>setError("This playlist is private or unavailable."))},[id]);
 useEffect(()=>{let active=true;setMatches([]);const timer=setTimeout(()=>{if(q.trim())api<{songs:SongDTO[]}>("/api/search?q="+encodeURIComponent(q)).then(r=>{if(active)setMatches(r.songs)}).catch(()=>{})},250);return()=>{active=false;clearTimeout(timer)}},[q]);
 if(!list)return <p>{error}</p>;
 return <section className="space-y-4"><h1 className="title">{list.name}</h1><p>By {list.ownerName} · {list.songs.length} tracks</p><p>{list.description}</p>
 <div className="flex flex-wrap gap-2"><button className="chip primary" disabled={!list.songs.length} onClick={()=>p.playSong(list.songs[0],list.songs)}>Play all</button><button className="chip" onClick={async()=>{try{await api("/api/playlists",{method:"POST",body:JSON.stringify({name:list.name,songIds:list.songs.map(t=>t.id)})});toast("Copied to Library")}catch{toast("Unable to save","error")}}}>Save a copy</button></div>
 {list.visibility==="collaborative"&&<><input className="field" placeholder="Find songs to contribute" value={q} onChange={e=>setQ(e.target.value)}/>{matches.filter(t=>!list.songs.find(s=>s.id===t.id)).map(t=><button key={t.id} className="chip" onClick={async()=>{try{await api("/api/playlists/"+id+"/songs",{method:"POST",body:JSON.stringify({songId:t.id})});setList({...list,songs:[t,...list.songs]});setQ("")}catch{toast("Couldn’t add song","error")}}}>+ {t.title}</button>)}</>}
 {list.songs.map(s=><SongRow key={s.id} song={s} queue={list.songs}/>)}</section>
}
