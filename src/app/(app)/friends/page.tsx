"use client";
import {useEffect,useState} from "react";
import Link from "next/link";
import {api} from "@/lib/client";
import {Avatar} from "@/components/avatar";
import {useToast} from "@/components/providers";
type Community={profile:{public_profile:boolean;share_activity:boolean;bio:string};people:{id:string;name:string;image:string|null;bio:string;following:boolean;track:string|null}[];lists:{id:string;name:string;owner:string;description:string}[]};
export default function Friends(){
 const [data,setData]=useState<Community>(),[q,setQ]=useState("");
 const {toast}=useToast();
 const load=()=>api<Community>("/api/community").then(setData).catch(()=>toast("Community unavailable","error"));
 useEffect(()=>{void load()},[]);
 async function update(body:object){try{await api("/api/community",{method:"POST",body:JSON.stringify(body)});await load();toast("Saved")}catch{toast("Couldn’t save","error")}}
 return <div className="space-y-6"><h1 className="title">Friends</h1>
 <div className="flex gap-2"><Link className="chip primary" href="/jam">Listen together</Link><Link className="chip" href="/blend">Blend tastes</Link><button className="chip" onClick={load}>Refresh</button></div>
 {data&&<>
 <details className="surface"><summary className="cursor-pointer font-bold">My profile · {data.profile.public_profile?"Visible in Groove":"Private"}</summary>
 <form className="mt-4 space-y-4" onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);void update({public_profile:form.has("public"),share_activity:form.has("share"),bio:form.get("bio")})}}>
 <textarea className="field" maxLength={180} name="bio" placeholder="What's on repeat?" defaultValue={data.profile.bio}/>
 <label className="block"><input name="public" type="checkbox" defaultChecked={data.profile.public_profile}/> Show my name, photo and bio to Groove members</label>
 <label className="block"><input name="share" type="checkbox" defaultChecked={data.profile.share_activity}/> Share my latest track from the past 24 hours with followers when visible</label><button className="chip primary">Save profile</button></form></details>
 <input className="field" value={q} onChange={e=>setQ(e.target.value)} placeholder="Search public profiles"/>
 <div className="grid gap-3 lg:grid-cols-2">{data.people.filter(p=>p.name.toLowerCase().includes(q.toLowerCase())).map(p=><article key={p.id} className="surface flex items-center gap-3"><Avatar className="size-14" image={p.image} name={p.name}/><div className="min-w-0 flex-1"><b>{p.name}</b><p className="break-words text-sm">{p.bio}</p>{p.track&&<p className="text-cream">♫ {p.track}</p>}</div>
 <button aria-pressed={p.following} className="chip" onClick={()=>update({target:p.id,follow:!p.following})}>{p.following?"Following":"Follow"}</button></article>)}</div>
 {!data.people.length&&<p className="text-midgrey">No public profiles yet. Invite friends to a Jam or Blend.</p>}
 <h2 className="text-xl font-bold">Community playlists</h2>
 {!data.lists.length&&<p>Set a playlist to Public in your Library to feature it here.</p>}
 {data.lists.map(l=><Link className="surface block" key={l.id} href={"/collection/"+l.id}><b>{l.name}</b> · {l.owner}<p>{l.description}</p></Link>)}
 </>}</div>
}
