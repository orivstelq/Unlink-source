"use client";

import { useEffect,useSyncExternalStore, useRef, useState, type ReactNode } from "react";
import { Minus } from "lucide-react";
import { useRouter } from "next/navigation";
import type { DiscoveryPreferences } from "@/lib/reader-preferences";
import s from "../reading.module.css";

// Guest dismissals last only for this document. Member preferences are
// explicit account-scoped choices, independent of optional reading history.
const dismissed = new Map<string,Set<string>>();
let generation=0;
function scoped(owner?:string){const key=owner??"guest";let items=dismissed.get(key);if(!items){items=new Set();dismissed.set(key,items);}return items;}
const changed = "unlink:recommendations";
function subscribe(refresh: () => void) {
  const clear = () => { generation++;dismissed.clear(); refresh(); };
  window.addEventListener(changed, refresh);
  window.addEventListener("unlinked:session-changed", clear);
  return () => { window.removeEventListener(changed,refresh); window.removeEventListener("unlinked:session-changed",clear); };
}
async function change(owner:string, input:Record<string,string>):Promise<DiscoveryPreferences> {
  const response=await fetch("/api/me/discovery-preferences",{
    method:"POST",headers:{"Content-Type":"application/json","X-Unlinked-Profile":owner},
    body:JSON.stringify(input),signal:AbortSignal.timeout(10000),
  });
  if(!response.ok)throw Error("Couldn’t save your choice. Try again.");
  return response.json();
}

export function Recommendation({id,owner,children}:{id:string;owner?:string;children:ReactNode}){
  const hidden=useSyncExternalStore(subscribe,()=>dismissed.get(owner??"guest")?.has(id)??false,()=>false);
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");
  const button=useRef<HTMLButtonElement>(null);
  const busy=useRef(false);
  async function toggle(){
    if(busy.current)return;
    busy.current=true;setPending(true);setError("");
    const started=generation;
    try {
      if(owner)await change(owner,{action:hidden?"restore":"dismiss",id});
      if(started!==generation)return;
      const items=scoped(owner);
      if(hidden)items.delete(id);
      else {
        if(items.size>=100)items.delete(items.values().next().value!);
        items.add(id);
      }
      window.dispatchEvent(new Event(changed));
      requestAnimationFrame(()=>button.current?.focus({preventScroll:true}));
    }catch(e){setError(e instanceof Error?e.message:"Couldn’t save your choice.");}
    finally{busy.current=false;setPending(false);}
  }
  return <li className={s.recommendation}>
    {hidden?<div className={s.dismissed}><span role="status">{owner?"Recommendation hidden":"Hidden for this visit"}</span><button ref={button} disabled={pending} onClick={()=>void toggle()}>Undo</button></div>:<>
      {children}
      <button className={s.less} ref={button} title="Show less like this" aria-label="Show less like this" disabled={pending} onClick={()=>void toggle()}><Minus size={16} aria-hidden/></button>
    </>}
    {error&&<p role="alert">{error}</p>}
  </li>;
}

export function RecommendationPreferences({owner,initial}:{owner:string;initial:DiscoveryPreferences}){
  const [pending,setPending]=useState(false);
  const [notice,setNotice]=useState("");
  const busy=useRef(false);
  const router=useRouter();
  const preferences=useRef<HTMLElement>(null);
  useEffect(()=>{const muted=(event:Event)=>{const data=(event as CustomEvent).detail;if(data?.owner===owner){setNotice("Topic muted: "+data.topic.split(":")[1]);preferences.current?.focus();}};window.addEventListener("unlink:topic-muted",muted);return()=>window.removeEventListener("unlink:topic-muted",muted)},[owner]);

  async function update(input:Record<string,string>){
    if(busy.current)return;
    busy.current=true;setPending(true);setNotice("");
    try{
      await change(owner,input);
      if(input.action==="reset"){dismissed.delete(owner);window.dispatchEvent(new Event(changed));}
      setNotice(input.action==="reset"?"Recommendations reset.":"Topic unmuted.");
      requestAnimationFrame(()=>preferences.current?.focus({preventScroll:true}));
      router.refresh();
    }catch(e){setNotice(e instanceof Error?e.message:"Try again.");}
    finally{busy.current=false;setPending(false);}
  }
  return <details className={s.recommendationPrefs}>
    <summary ref={preferences}>Preferences</summary>
    <div>
      <h2>Muted topics</h2>
      {initial.muted.length===0?<p>No muted topics.</p>:<ul>{initial.muted.map(topic=><li key={topic}><span>{topic.split(":")[1].replaceAll("-"," ")}</span><button type="button" aria-label={"Unmute "+topic.split(":")[1].replaceAll("-"," ")} disabled={pending} onClick={()=>void update({action:"unmute",topic})}>Unmute</button></li>)}</ul>}
      <button type="button" disabled={pending} onClick={()=>void update({action:"reset"})}>Reset recommendations</button>
      <p role="status">{notice}</p>
    </div>
  </details>;
}


export function MuteTopic({owner,topic}:{owner:string;topic:string}){
  const router=useRouter();
  const [pending,setPending]=useState(false);
  const [error,setError]=useState("");
  const busy=useRef(false);
  async function mute(){
    if(busy.current)return;
    busy.current=true;setPending(true);setError("");
    try{await change(owner,{action:"mute",topic});window.dispatchEvent(new CustomEvent("unlink:topic-muted",{detail:{owner,topic}}));router.refresh();}
    catch(e){setError(e instanceof Error?e.message:"Try again.");}
    finally{busy.current=false;setPending(false);}
  }
  return <div><button type="button" className={s.flatButton} disabled={pending} onClick={()=>void mute()}>Mute topic</button>{error&&<p role="alert">{error}</p>}</div>;
}
