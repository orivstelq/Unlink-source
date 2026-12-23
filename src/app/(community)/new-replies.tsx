"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { ReplyState } from "@/lib/reader-preferences";
import reading from "./reading.module.css";

export function NewReplies({ id, owner, initial, replies }: {
  id:string; owner:string; initial:ReplyState; replies:string[];
}) {
  const [state, setState] = useState(initial);
  const [error, setError] = useState("");
  const [saving,setSaving]=useState(false);
  const [notice,setNotice]=useState("");
  const latestLink=useRef<HTMLAnchorElement>(null);
  const epoch=useRef(0);
  const busy = useRef(false);
  const mounted = useRef(true);
  const pending = useRef(new Set<string>());
  const url = "/api/posts/" + id + "/reply-state";
  const query = new URLSearchParams(replies.map(reply => ["reply", reply])).toString();

  useEffect(() => {
    mounted.current = true;
    const refresh = async () => {
      if(busy.current)return;
      const request=++epoch.current;
      try {
        const response = await fetch(url + "?" + query, {cache:"no-store",headers:{"X-Unlinked-Profile":owner}});
        if (response.ok) { const next = await response.json(); if (mounted.current && request===epoch.current) setState(next); }
        else if ([401,403,404].includes(response.status) && mounted.current && request===epoch.current) {
          pending.current.clear();
          setState({first:null,latest:null,unread:0,visibleUnread:[]});
        }
      } catch { /* Current state stays visible on a failed background refresh. */ }
    };
    let channel: BroadcastChannel | undefined;
    try { channel = new BroadcastChannel("unlink:reply-reads:" + owner); } catch { /* Focus refresh remains available. */ }
    const receive = (event: MessageEvent) => { if (event.data === id) void refresh(); };
    channel?.addEventListener("message",receive);
    const local=(event:Event)=>{if((event as CustomEvent).detail===id)void refresh();};
    window.addEventListener("unlink:reply-subscription-changed",local);
    window.addEventListener("focus",refresh);
    window.addEventListener("pageshow",refresh);
    void refresh();
    const invalidate=()=>{epoch.current++;};
    const clear=()=>{invalidate();mounted.current=false;pending.current.clear();setState({first:null,latest:null,unread:0,visibleUnread:[]});};
    window.addEventListener("unlinked:session-changed",clear);
    return () => {
      mounted.current = false;
      invalidate();
      channel?.close();
      window.removeEventListener("unlink:reply-subscription-changed",local);
      window.removeEventListener("focus",refresh);
      window.removeEventListener("pageshow",refresh);
      window.removeEventListener("unlinked:session-changed",clear);
    };
  }, [id, owner, query, url]);

  const mark = useCallback(async (all: boolean, ids: string[] = []) => {
    if (busy.current || (!all && !ids.length)) return;
    busy.current = true;
    const request=++epoch.current;
    setSaving(true);setNotice("");setError("");
    try {
      const response=await fetch(url,{method:"POST",headers:{"Content-Type":"application/json","X-Unlinked-Profile":owner},
        body:JSON.stringify({all,replies:ids}),signal:AbortSignal.timeout(10000)});
      if(!response.ok) throw Error();
      const fresh=await fetch(url+"?"+query,{cache:"no-store",headers:{"X-Unlinked-Profile":owner}});
      if(!fresh.ok)throw Error();
      const next=await fresh.json() as ReplyState;
      if(mounted.current && request===epoch.current){setState(next);if(all){setNotice("Discussion marked as read.");requestAnimationFrame(()=>latestLink.current?.focus());}}
      try {
        const channel=new BroadcastChannel("unlink:reply-reads:"+owner);
        channel.postMessage(id);channel.close();
      } catch { /* A successful receipt does not depend on browser messaging. */ }
    }catch{if(mounted.current)setError("Couldn’t mark replies as read. Try again.")}
    finally{busy.current=false;if(mounted.current)setSaving(false);}
  }, [id, owner, query, url]);

  // Receipt only when a genuine eligible reply occupies a meaningful portion of
  // the visible page for a sustained interval. No visits to arbitrary posts.
  useEffect(() => {
    const unread=new Set(state.visibleUnread);
    const queued=pending.current;
    const timers=new Map<string,number>();
    let batch=0;
    const flush=()=>{
      batch=0;
      if(document.hidden||document.documentElement.dataset.quiet==="true"||busy.current||!queued.size)return;
      const ids=[...queued];queued.clear();
      void mark(false,ids);
    };
    const observer=new IntersectionObserver(entries=>{
      for(const entry of entries){
        const reply=entry.target.id.slice(6);
        clearTimeout(timers.get(reply));
        timers.delete(reply);
        if(entry.isIntersecting && entry.intersectionRect.height>=Math.min(160,entry.boundingClientRect.height*0.3) && unread.has(reply) && !document.hidden &&
          document.documentElement.dataset.quiet!=="true"){
          timers.set(reply,window.setTimeout(()=>{
            if(document.hidden||document.documentElement.dataset.quiet==="true")return;
            queued.add(reply);
            if(!batch)batch=window.setTimeout(flush,200);
          },900));
        }
      }
    },{threshold:[0,0.02,0.05,0.1,0.2,0.3,0.5]});
    const observed=new Map<string,HTMLElement>();
    function bind(){
      for(const reply of replies){
        const old=observed.get(reply);
        const article=document.getElementById("reply-"+reply);
        if(old!==article&&old){observer.unobserve(old);observed.delete(reply);clearTimeout(timers.get(reply));}
        if(article){
          const marker=article.querySelector<HTMLElement>("[data-unread-label]");
          if(marker)marker.hidden=!unread.has(reply);
          if(unread.has(reply)&&old!==article){observer.observe(article);observed.set(reply,article);}
        }
      }
    }
    bind();
    const changes=new MutationObserver(bind);
    const thread=document.getElementById("replies");
    if(thread)changes.observe(thread,{childList:true,subtree:true});
    return ()=>{
      observer.disconnect();changes.disconnect();
      timers.forEach(timer=>clearTimeout(timer));
      clearTimeout(batch);
      queued.clear();
    };
    // State changes rebind the observer to the remaining unread replies.
  },[mark,replies,state.visibleUnread]);

  const link = (reply:string) => "/posts/"+id+"?reply="+reply+"#reply-"+reply;
  if (!state.latest && !state.unread && !error) return null;
  return <div className={reading.unreadTools}>
    {!!state.unread && <>
      <strong aria-live="polite">{state.unread} unread {state.unread===1?"reply":"replies"}</strong>
      {state.first && <a href={link(state.first)}>First unread</a>}
      <button type="button" className={reading.flatButton} disabled={saving} onClick={()=>void mark(true)}>Mark discussion as read</button>
    </>}
    {state.latest && <a ref={latestLink} href={link(state.latest)}>Jump to latest</a>}
    {(error||notice) && <p role="status">{error||notice}</p>}
  </div>;
}
