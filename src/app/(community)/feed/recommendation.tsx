"use client";
import {useSyncExternalStore,useRef,type ReactNode} from "react";
import {Minus} from "lucide-react";
import s from "../reading.module.css";

// Intentional dismissals live only in this document. Never record an author or query.
const dismissed=new Set<string>();
const changed="unlink:recommendations";
function subscribe(refresh:()=>void) {
 const clear=()=>{dismissed.clear();refresh()};
 window.addEventListener(changed,refresh);
 window.addEventListener("unlinked:session-changed",clear);
 return ()=>{window.removeEventListener(changed,refresh);window.removeEventListener("unlinked:session-changed",clear)};
}
export function Recommendation({id,children}:{id:string;children:ReactNode}){
 const hidden=useSyncExternalStore(subscribe,()=>dismissed.has(id),()=>false);
 const button=useRef<HTMLButtonElement>(null);
 function toggle(){
 if(hidden) dismissed.delete(id);
 else {
   if(dismissed.size>=64)dismissed.delete(dismissed.values().next().value!);
   dismissed.add(id);
 }
 window.dispatchEvent(new Event(changed));
 requestAnimationFrame(()=>button.current?.focus({preventScroll:true}));
 }
 return <li className={s.recommendation}>
 {hidden?<div className={s.dismissed}><span role="status">Hidden for this visit</span><button ref={button} onClick={toggle}>Undo</button></div>:<>
 {children}
 <button className={s.less} ref={button} title="Show less like this" aria-label="Show less like this" onClick={toggle}><Minus size={16} aria-hidden/></button></>}
 </li>;
}
