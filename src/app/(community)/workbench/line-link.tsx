"use client";
import { useEffect, useState } from "react";
import { reviewedLines } from "@/lib/review-lines";
import { LocalTime } from "@/components/local-time";
import s from "../network.module.css";

export function LineLink({versions,times}:{versions:string[];times:string[]}){
 const [hash,set]=useState("");
 useEffect(()=>{
   const read=()=>set(location.hash);
   const frame=requestAnimationFrame(read);
   window.addEventListener("hashchange",read);
   return ()=>{cancelAnimationFrame(frame);window.removeEventListener("hashchange",read)};
 },[]);
 const match=/^#revision-([1-9]\d{0,5})-(source|lines-([1-9]\d{0,3}(?:-[1-9]\d{0,3})?))$/.exec(hash);
 const n=Number(match?.[1]);
 const source=versions[n-1];
 const lines=match?.[3]&&source?reviewedLines(source,match[3]):null;
 const direct=match?.[2]==="source"&&!!source;
 useEffect(()=>{
   if(!direct&&!lines)return;
   // Source anchors already exist inside the revision disclosure. Open that
   // disclosure explicitly for engines that do not auto-expand hash targets.
   const target=document.getElementById(hash.slice(1));
   const details=target?.closest("details");
   if(details)details.open=true;
   target?.focus({preventScroll:true});
   target?.scrollIntoView({block:"center"});
 },[hash,direct,lines]);
 if(!lines||!match)return null;
 return <section id={hash.slice(1)} tabIndex={-1} className={s.section}>
   <h3>Revision {n} · Lines {match[3]}</h3>
   {times[n-1]&&<p><LocalTime value={times[n-1]}/></p>}
   <pre className={s.reviewedRange}>{lines}</pre>
   {n!==versions.length&&<a href={"#revision-"+versions.length+"-source"}>Latest revision</a>}
 </section>;
}
