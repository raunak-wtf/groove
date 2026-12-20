"use client";
import {usePlayer,useToast} from "./providers";
import {useEffect,useState} from "react";
import {SlidersHorizontal} from "lucide-react";

export function SoundControls(){
 const {sound:s,tune,sleep,sleepUntil,jam}=usePlayer();
 const {toast}=useToast();
 const [cap,setCap]=useState(512);
 useEffect(()=>{try{setCap(Number(localStorage.getItem("groove-cap"))||512)}catch{}},[]);
 return <section className="surface space-y-5">
 <h2 className="flex items-center gap-2 text-xl font-bold"><SlidersHorizontal/> Playback</h2>
 <div className="flex flex-wrap gap-2">{(["gapless","level","repeatAll","saver","haptics"] as const).map((key,i)=><button key={key} className="chip" aria-pressed={s[key]} onClick={()=>tune({[key]:!s[key]})}>{["Preload next","Volume leveling","Repeat queue","Data saver","Haptics"][i]}</button>)}</div>
 <label className="block">Crossfade · {s.fade?s.fade+" s":"Off"}<input className="block my-3 w-full" type="range" value={s.fade} min={0} max={12} onChange={e=>tune({fade:+e.target.value,gapless:true})}/></label>
 <p className="text-sm text-midgrey">{s.saver?"Data saver pauses previews and preloading.":"Transitions use the next buffered track. Jams keep their own timing."}</p>
 <div className="flex flex-wrap gap-2">{Object.entries({Flat:[0,0,0],Bass:[6,0,-1],Vocals:[-2,4,2],Bright:[0,1,5]}).map(([name,[bass,mid,treble]])=><button key={name} className="chip" aria-pressed={s.bass===bass&&s.mid===mid&&s.treble===treble} onClick={()=>tune({bass,mid,treble})}>{name}</button>)}</div>
 {(["bass","mid","treble"] as const).map(key=><label key={key} className="flex items-center gap-4 capitalize"><span className="w-14">{key}</span><input className="min-w-0 flex-1" type="range" min={-10} max={10} value={s[key]} onChange={e=>tune({[key]:+e.target.value})}/><small className="w-12">{s[key]} dB</small></label>)}
 <h3 className="font-bold">Sleep timer {sleepUntil>0 && "· "+new Date(sleepUntil).toLocaleTimeString([], {hour:"2-digit",minute:"2-digit"})}</h3>
 <div className="flex flex-wrap gap-2">{[0,15,30,45,60].map(n=><button disabled={!!jam&&!!n} className="chip" key={n} onClick={()=>sleep(n)}>{n?n+" min":"Off"}</button>)}</div>
 <div className="flex flex-wrap gap-2">{["indigo","light","midnight","oled"].map(theme=><button className="chip capitalize" aria-pressed={s.theme===theme} onClick={()=>tune({theme})} key={theme}>{theme}</button>)}</div>
 <div className="flex flex-wrap items-center gap-3">
 <label>Streaming cache <select className="chip" value={cap} onChange={e=>{const mb=Number(e.target.value);setCap(mb);localStorage.setItem("groove-cap",String(mb));navigator.serviceWorker?.controller?.postMessage({cap:mb})}}>{[128,256,512,1024,1536].map(n=><option key={n} value={n}>{n} MB</option>)}</select></label>
 <button className="chip" onClick={async()=>{try{await caches.delete("groove-media-v2");toast("Streaming cache cleared")}catch{toast("Cache unavailable","error")}}}>Clear cache</button></div>
 </section>
}
