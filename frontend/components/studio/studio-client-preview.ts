"use client";

import type { StudioPublicPreviewData, StudioPublicPreviewKind } from "./studio-public";
import { browserStorageReady, flushBrowserStorage, localStore, refreshBrowserValue, sessionStore } from "@/lib/browser-storage.mjs";

const PREFIX="gallerista:studio-document-preview:";
const UPDATED="gallerista:studio-document-preview-updated";
const LIFETIME_MS=5*60*1000;
const MAX_SERIALIZED_LENGTH=450_000;

export type StudioClientPreviewSnapshot={
  version:1;
  createdAt:number;
  kind:StudioPublicPreviewKind;
  data:StudioPublicPreviewData;
  contract?:{
    recordId?:string;
    baseUpdatedAt?:string;
    draft:Record<string,unknown>;
    canSign:boolean;
  };
};

/** Keep unsent documents out of URLs. Server copies require the same browser
 * session and authenticated account, and expire after five minutes. */
export function openStudioClientPreview(
  kind:StudioPublicPreviewKind,
  data:StudioPublicPreviewData,
  contract?:StudioClientPreviewSnapshot["contract"],
):string{
  const id=crypto.randomUUID().replace(/-/g,"");
  const snapshot:StudioClientPreviewSnapshot={
    version:1,createdAt:Date.now(),kind,data,...(contract?{contract}:{}),
  };
  const serialized=JSON.stringify(snapshot);
  if(serialized.length>MAX_SERIALIZED_LENGTH)
    throw new Error("The document is too large to preview in a separate tab.");
  const key=PREFIX+id;
  // Opportunistically delete snapshots left behind by closed/blocked tabs.
  for(let i=localStore.length-1;i>=0;i--){
    const oldKey=localStore.key(i);
    if(!oldKey?.startsWith(PREFIX))continue;
    const old=localStore.getItem(oldKey);
    try{
      if(!old||Date.now()-Number(JSON.parse(old).createdAt)>LIFETIME_MS)
        localStore.removeItem(oldKey);
    }catch{localStore.removeItem(oldKey);}
  }
  localStore.setItem(key,serialized);
  const url="/dashboard/studio-management/preview#"+id;
  // Reserve the tab inside the click gesture: Safari blocks popups after awaits.
  const tab=window.open("about:blank","_blank");
  if(!tab){
    localStore.removeItem(key);
    throw new Error("Your browser blocked the preview tab. Allow pop-ups for this site.");
  }
  try{tab.opener=null;}catch{/* same-origin preview still works without an opener */}
  tab.focus();
  void browserStorageReady().then(()=>flushBrowserStorage()).finally(()=>{
    if(!tab.closed)tab.location.replace(url);
  });
  return id;
}

export function readStudioClientPreview(id:string):StudioClientPreviewSnapshot|null{
  if(!/^[0-9a-f]{32}$/.test(id))return null;
  const key=PREFIX+id;
  let raw=sessionStore.getItem(key);
  if(!raw){
    raw=localStore.getItem(key);
    if(raw){
      sessionStore.setItem(key,raw);
      localStore.removeItem(key);
    }
  }
  if(!raw)return null;
  try{
    const value:unknown=JSON.parse(raw);
    if(!value||typeof value!=="object"||Array.isArray(value))return null;
    const snapshot=value as Partial<StudioClientPreviewSnapshot>;
    if(snapshot.version!==1||!snapshot.createdAt||
      Date.now()-snapshot.createdAt>LIFETIME_MS||
      !["contract","questionnaire","quote","invoice","form"].includes(String(snapshot.kind))||
      !snapshot.data||typeof snapshot.data!=="object"||Array.isArray(snapshot.data))
      return null;
    return snapshot as StudioClientPreviewSnapshot;
  }catch{return null;}
}

export function updateStudioClientPreview(id:string,snapshot:StudioClientPreviewSnapshot){
  sessionStore.setItem(PREFIX+id,JSON.stringify(snapshot));
}

export function broadcastStudioPreviewSave(id:string,recordId:string){
  const update={id,recordId,at:Date.now()};
  localStore.setItem(UPDATED,JSON.stringify(update));
  void flushBrowserStorage();
  try{
    const channel=new BroadcastChannel(UPDATED);
    channel.postMessage(update);
    channel.close();
  }catch{/* Server state and storage events cover browsers without BroadcastChannel. */}
}

export function listenForStudioPreviewSave(
  id:string,
  callback:(recordId:string)=>void,
):()=>void{
  let lastUpdate="";
  const deliver=(raw:string|null)=>{
    if(!raw||raw===lastUpdate)return;
    try{
      const update=JSON.parse(raw);
      if(update.id===id&&typeof update.recordId==="string"){
        lastUpdate=raw;callback(update.recordId);
      }
    }catch{/* Ignore malformed notifications. */}
  };
  const listener=(event:StorageEvent)=>{
    if(event.key!==UPDATED||!event.newValue)return;
    deliver(event.newValue);
  };
  let channel:BroadcastChannel|undefined;
  try{channel=new BroadcastChannel(UPDATED);channel.onmessage=(event)=>deliver(JSON.stringify(event.data));}catch{/* Optional cross-tab transport. */}
  let focusTimer:ReturnType<typeof setTimeout>|undefined;
  const focus=()=>{clearTimeout(focusTimer);focusTimer=setTimeout(()=>{void refreshBrowserValue("local",UPDATED).then(deliver);},400);};
  window.addEventListener("storage",listener);
  window.addEventListener("focus",focus);
  return ()=>{window.removeEventListener("storage",listener);window.removeEventListener("focus",focus);clearTimeout(focusTimer);channel?.close();};
}
