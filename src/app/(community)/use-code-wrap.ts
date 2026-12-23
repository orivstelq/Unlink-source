"use client";
import { useState,useSyncExternalStore } from "react";
const key="unlink:code-wrap";
const event="unlink:code-wrap-change";
function subscribe(change:()=>void){
  const query=matchMedia("(max-width: 700px), (max-height:480px) and (pointer:coarse)");
  query.addEventListener("change",change);
  window.addEventListener("storage",change);
  window.addEventListener(event,change);
  return ()=>{query.removeEventListener("change",change);window.removeEventListener("storage",change);window.removeEventListener(event,change);};
}
function read(){
  try{const stored=localStorage.getItem(key);if(stored==="true"||stored==="false")return stored==="true";}catch{}
  return matchMedia("(max-width: 700px), (max-height:480px) and (pointer:coarse)").matches;
}
export function useCodeWrap(){
  const [fallback,setFallback]=useState<boolean>();
  const wrap=useSyncExternalStore(subscribe,read,()=>undefined);
  return [fallback??wrap??false,(value:boolean)=>{try{localStorage.setItem(key,String(value));window.dispatchEvent(new Event(event));}catch{setFallback(value);}},fallback===undefined&&wrap===undefined] as const;
}
