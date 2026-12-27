"use client";

import { writeBrowserCookie } from "@/lib/browser-storage.mjs";

import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { studioGetLanguageOverrides } from "@/actions/studio";
import { translateStudioText } from "@/lib/studio-language";
import { Languages } from "lucide-react";

type Language = "en" | "el";
type Translate = (value: string | number | null | undefined, params?: readonly (string|number)[]) => string;
type Context = { language: Language; locale: string; t: Translate; setLanguage: (language: Language) => void; refresh: () => Promise<void> };
const english: Translate = (value, params) => interpolate(String(value ?? ""), params);
const StudioLanguageContext = createContext<Context>({ language:"en", locale:"en-US", t:english, setLanguage:()=>{}, refresh:async()=>{} });
function interpolate(value:string, params?: readonly (string|number)[]) {
  return params ? value.replace(/\{(\d+)\}/g, (match,i)=>params[Number(i)]===undefined?match:String(params[Number(i)])) : value;
}
export function StudioLanguageProvider({initialLanguage,initialOverrides,children}:{
  initialLanguage:Language; initialOverrides:Array<{key:string;value:string}>; children:ReactNode;
}) {
  const [language,setCurrentLanguage]=useState<Language>(initialLanguage);
  const [overrides,setOverrides]=useState(()=>new Map(initialOverrides.map(item=>[item.key,item.value])));
  const refresh=useCallback(async()=>{setOverrides(new Map((await studioGetLanguageOverrides()).map(item=>[item.key,item.value])));},[]);
  const setLanguage=useCallback((next:Language)=>{
    setCurrentLanguage(next);
    writeBrowserCookie("studio_ui_language="+next+"; path=/dashboard/studio-management; max-age=31536000; SameSite=Lax"+(location.protocol==="https:"?"; Secure":""));
    if(next==="el")void refresh().catch(()=>{});
  },[refresh]);
  const t=useCallback<Translate>((value,params)=>translateStudioText(language,overrides,value,params),[language,overrides]);
  const context=useMemo(()=>({language,locale:language==="el"?"el-GR":"en-US",t,setLanguage,refresh}),[language,t,setLanguage,refresh]);
  return <StudioLanguageContext.Provider value={context}>{children}</StudioLanguageContext.Provider>;
}
export function useStudioLanguage(){return useContext(StudioLanguageContext);}
export function StudioLanguageSwitch({compact=false}:{compact?:boolean}={}){
  const {language,setLanguage,t}=useStudioLanguage();
  return <div className="flex items-center gap-2 rounded-md border border-[#eae7ef] bg-[#faf9fc] p-2" lang={language}>
    <Languages className="size-4 shrink-0 text-[#777]"/>
    {!compact&&<span className="min-w-0 flex-1 text-xs font-semibold text-[#555]">{t("Language")}</span>}
    <div className="flex gap-1" role="group" aria-label={t("Studio language")}>
      <button type="button" aria-pressed={language==="en"} onClick={()=>setLanguage("en")} lang="en" className={"rounded px-2 py-1 text-xs font-semibold "+(language==="en"?"bg-[#6337d8] text-white":"text-[#555]")}>EN</button>
      <button type="button" aria-pressed={language==="el"} onClick={()=>setLanguage("el")} lang="el" className={"rounded px-2 py-1 text-xs font-semibold "+(language==="el"?"bg-[#6337d8] text-white":"text-[#555]")} aria-label="Ελληνικά">EL</button>
    </div>
  </div>;
}
