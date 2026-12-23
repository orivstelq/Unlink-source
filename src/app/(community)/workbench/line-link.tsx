"use client";
import {useEffect,useState} from "react";
import {reviewedLines} from "@/lib/review-lines";
import s from "../network.module.css";
export function LineLink({versions}:{versions:string[]}){
 const [hash,set]=useState("");
 useEffect(()=>{
 const read=()=>set(location.hash);
 const frame=requestAnimationFrame(read);
 window.addEventListener("hashchange",read);
 return ()=>{cancelAnimationFrame(frame);window.removeEventListener("hashchange",read)};
 },[]);
 const match=/^#revision-([1-9]\d{0,5})-lines-([1-9]\d{0,3}(?:-[1-9]\d{0,3})?)$/.exec(hash);
 const n=Number(match?.[1]);
 const source=versions[n-1];
 const lines=match&&source?reviewedLines(source,match[2]):null;
 useEffect(()=>{
 if(!lines)return;
 const target=document.getElementById(hash.slice(1));
 target?.focus({preventScroll:true});target?.scrollIntoView({block:"center"});
 },[hash,lines]);
 if(!lines||!match)return null;
 return <section id={hash.slice(1)} tabIndex={-1} className={s.section}>
 <h3>Revision {n} · Lines {match[2]}</h3>
 <pre className={s.unified}>{lines}</pre>
 {n!==versions.length&&<a href={"#revision-"+versions.length+"-source"}>Latest revision</a>}
 </section>;
}
