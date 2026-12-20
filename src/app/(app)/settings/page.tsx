"use client";
import {useState,useEffect} from "react";
import {api} from "@/lib/client";
import {authClient,useSession} from "@/lib/auth-client";
import {SoundControls} from "@/components/sound-controls";
import {useToast,usePlayer} from "@/components/providers";
import type {SongDTO} from "@/lib/types";
type Account={sessions:{id:string;current:boolean;user_agent:string;created_at:string}[];hidden:{id:string;title:string}[];email:boolean};
type Device={id:string;name:string;title:string;updated_at:string;playing:boolean;position_sec:number};
export default function Settings(){
 const [account,setAccount]=useState<Account>(),[devices,setDevices]=useState<Device[]>([]);
 const {data}=useSession(),{toast}=useToast(),player=usePlayer();
 const load=()=>Promise.all([api<Account>("/api/account"),api<{devices:Device[]}>("/api/devices")]).then(([a,d])=>{setAccount(a);setDevices(d.devices)}).catch(()=>toast("Couldn’t load account","error"));
 useEffect(()=>{void load()},[]);
 async function act(fn:()=>Promise<unknown>,message:string){
 try{const out=await fn() as {error?:{message?:string}}|undefined;if(out?.error)throw Error(out.error.message||"Request failed");toast(message);void load()}catch(e){toast((e as Error).message,"error")}
 }
 const command=(target:string,command:string)=>api("/api/devices",{method:"POST",body:JSON.stringify({target,command})});
 return <div className="mx-auto max-w-4xl space-y-6"><h1 className="title">Settings</h1><SoundControls/>
 <section className="surface space-y-4"><h2 className="text-xl font-bold">Listen across devices</h2>
 <p>Play a song on another signed-in browser to see it here. Remote controls need the other player open.</p><button className="chip" onClick={load}>Refresh devices</button>
 {devices.map(d=><div key={d.id} className="space-y-2"><b>{d.name} · {d.title}</b><p className="text-sm text-midgrey">{new Date(d.updated_at).toLocaleString()}</p>
 <div className="flex flex-wrap gap-2"><button className="chip primary" disabled={!!player.jam} onClick={()=>act(async()=>{
 const r=await api<{songs:SongDTO[];id:string;seconds:number}>("/api/devices?from="+encodeURIComponent(d.id));
 if(!r.songs.some(s=>s.id===r.id))throw Error("Track unavailable");
 player.resumeQueue(r.songs,r.id,r.seconds);
 if(d.playing)await command(d.id,"pause").catch(()=>{});
 },"Queue loaded here")}>Continue here</button>
 {["play","pause","next"].map(c=><button key={c} className="chip capitalize" onClick={()=>act(()=>command(d.id,c),"Sent to device")}>{c}</button>)}</div></div>)}</section>
 <section className="surface space-y-4"><h2 className="text-xl font-bold">Account</h2><p>{data?.user.email}</p>
 <form className="flex gap-2" onSubmit={e=>{e.preventDefault();const name=String(new FormData(e.currentTarget).get("name")).trim();if(name)void act(()=>authClient.updateUser({name}),"Profile updated")}}><input className="field" name="name" required maxLength={80} defaultValue={data?.user.name} aria-label="Display name"/><button className="chip">Save</button></form>
 {account?.email&&!data?.user.emailVerified&&<button className="chip" onClick={()=>act(()=>authClient.sendVerificationEmail({email:data!.user.email,callbackURL:"/settings"}),"Check your inbox")}>Verify email</button>}
 <details><summary className="cursor-pointer">Change password</summary>
 <form className="mt-3 space-y-3" onSubmit={e=>{e.preventDefault();const form=e.currentTarget,f=new FormData(form);void act(async()=>{const r=await authClient.changePassword({currentPassword:String(f.get("current")),newPassword:String(f.get("password")),revokeOtherSessions:true});if(!r.error)form.reset();return r},"Password changed")}}>
 <input type="password" className="field" name="current" required autoComplete="current-password" placeholder="Current password"/><input type="password" className="field" name="password" required minLength={8} autoComplete="new-password" placeholder="New password"/><button className="chip">Update & sign out other devices</button></form></details>
 <a href="/api/account?export=1" className="chip">Export library & history</a>
 <h3 className="font-bold">Signed-in sessions</h3>
 {account?.sessions.map(s=><div className="flex flex-wrap gap-2 items-center" key={s.id}><div className="min-w-0 flex-1"><p className="truncate">{s.current?"This device":s.user_agent||"Browser"}</p><small>{new Date(s.created_at).toLocaleString()}</small></div>
 {!s.current&&<button className="chip" onClick={()=>act(()=>api("/api/account?id="+encodeURIComponent(s.id),{method:"DELETE"}),"Session revoked")}>Sign out</button>}</div>)}
 <button className="chip" onClick={()=>act(()=>authClient.revokeOtherSessions(),"Other sessions revoked")}>Sign out other devices</button>
 <button className="chip" onClick={async()=>{await authClient.signOut();location.assign("/login")}}>Sign out</button>
 </section>
 {!!account?.hidden?.length&&<section className="surface space-y-3"><h2 className="font-bold">Hidden recommendations</h2>{account.hidden.map(t=><div key={t.id} className="flex justify-between gap-2">{t.title}<button className="chip" onClick={()=>act(()=>api("/api/signals",{method:"POST",body:JSON.stringify({id:t.id,action:"restore"})}),"Restored")}>Restore</button></div>)}</section>}
 </div>
}
