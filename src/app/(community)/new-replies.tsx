"use client";
import {useEffect,useState} from "react";
import {lastDiscussionVisit} from "@/components/reading-history";

export function NewReplies({id,owner,latest}:{id:string;owner:string;latest:{id:string;created:string}|null}){
 const [jump,set]=useState("");
 useEffect(()=>{
  const key="unlink:last-thread:"+owner;
  const clear=()=>{try{sessionStorage.removeItem(key)}catch{} set("")};
  if(document.documentElement.dataset.quiet==="true"){clear();return}
  const prior=lastDiscussionVisit(id);
  const mark=()=>{
    if(document.hidden)return;
    document.removeEventListener("visibilitychange",mark);
    try{
     const visits=JSON.parse(sessionStorage.getItem(key)??"[]");
     if(!Array.isArray(visits))return;
     const rows=visits.filter(x=>Array.isArray(x)&&typeof x[0]==="string"&&Number.isSafeInteger(x[1])&&x[1]<=Date.now()&&x[1]>Date.now()-86400000);
     const since=rows.find(x=>x[0]===id)?.[1]??prior;
     if(since&&latest&&Date.parse(latest.created)>since)set(latest.id);
     sessionStorage.setItem(key,JSON.stringify([[id,Date.now()],...rows.filter(x=>x[0]!==id)].slice(0,24)));
    }catch{/* Reading is still available without browser storage. */}
  };
  const frame=requestAnimationFrame(mark);
  document.addEventListener("visibilitychange",mark);
  window.addEventListener("unlinked:session-changed",clear);
  return ()=>{cancelAnimationFrame(frame);document.removeEventListener("visibilitychange",mark);window.removeEventListener("unlinked:session-changed",clear)};
 },[id,owner,latest]);
 return jump&&latest?.id===jump?<p><a href={"/posts/"+id+"?reply="+jump+"#reply-"+jump}>New replies · Jump to latest</a></p>:null;
}
