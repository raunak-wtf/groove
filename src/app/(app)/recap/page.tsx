"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {api} from "@/lib/client";
import {SongRow} from "@/components/song-row";
import {useToast} from "@/components/providers";
import type {SongDTO} from "@/lib/types";
type Recap={totals:{plays:number;days:number;tracks:number};artists:{name:string;plays:number}[];history:{song_id:string;played_at:string;title:string}[];tracks:SongDTO[]};
export default function RecapPage(){
 const [period,choose]=useState("month"),[data,setData]=useState<Recap>();
 const {toast}=useToast();
 useEffect(()=>{let alive=true;setData(undefined);api<Recap>("/api/recap?period="+period).then(r=>{if(alive)setData(r)}).catch(()=>toast("Recap unavailable","error"));return()=>{alive=false}},[period,toast]);
 return <div className="space-y-6"><h1 className="title">Your listening recap</h1>
 <div className="flex gap-2">{["month","year"].map(t=><button className="chip" aria-pressed={period===t} key={t} onClick={()=>choose(t)}>This {t}</button>)}</div>
 {data&&<>
 <section className="rounded-[36px] bg-primary p-6 text-white"><p className="text-sm uppercase tracking-widest">Most played artist</p><h2 className="my-4 break-words font-serif italic text-5xl text-cream">{data.artists[0]?.name??"Start listening"}</h2>
 <div className="flex flex-wrap gap-6">{Object.entries(data.totals).map(([label,value])=><div key={label}><b className="block text-3xl">{value}</b>{label}</div>)}</div>
 <button className="chip mt-5" onClick={async()=>{const text="My Groove recap this "+period+" · "+data.totals.plays+" plays · "+data.totals.tracks+" tracks · "+(data.artists[0]?.name??"");try{if(navigator.share)await navigator.share({text});else{await navigator.clipboard.writeText(text);toast("Copied recap")}}catch{}}}>Share recap</button></section>
 {!!data.tracks.length&&<><h2 className="text-xl font-bold">Most played</h2>{data.tracks.map(s=><SongRow key={s.id} song={s} queue={data.tracks} showPlays={false}/>)}</>}
 <h2 className="text-xl font-bold">Listening history</h2>
 <div className="surface divide-y divide-softwhite/10">{data.history.map((h,i)=><Link className="flex flex-wrap justify-between gap-2 py-3" key={i} href={"/track/"+h.song_id}>{h.title}<small className="text-midgrey">{new Date(h.played_at).toLocaleString()}</small></Link>)}</div>
 </>}</div>
}
