"use client";

import { useMemo, useState, useTransition } from "react";
import { AdminResourceShell } from "@/components/dashboard/admin-resource-shell";
import { Button } from "@/components/ui/button";
import { studioTranslationRows } from "@/lib/studio-language";
import { updateAdminStudioLanguage } from "@/actions/admin";
import { Search, Save, RotateCcw } from "lucide-react";
import { toast } from "sonner";

type Entry={key:string;value:string};
export function AdminStudioTranslationsPage({initial}:{initial:Entry[]}){
  const [saved,setSaved]=useState(initial);
  const [draft,setDraft]=useState(new Map<string,string|null>());
  const [search,setSearch]=useState("");
  const [filter,setFilter]=useState("all");
  const [page,setPage]=useState(1);
  const [pending,startTransition]=useTransition();
  const rows=useMemo(()=>studioTranslationRows(saved),[saved]);
  const visible=useMemo(()=>rows.filter(row=>{
    const text=(row.key+" "+(draft.get(row.key)??row.override??row.defaultGreek)).toLowerCase();
    return text.includes(search.trim().toLowerCase()) && (filter==="all"||(filter==="custom"?(draft.has(row.key)?draft.get(row.key)!==null:row.override!==undefined):!row.defaultGreek));
  }),[rows,draft,search,filter]);
  const update=(key:string,value:string|null)=>setDraft(old=>new Map(old).set(key,value));
  const save=()=>startTransition(async()=>{
    let next=saved;
    let remaining=new Map(draft);
    try{
      const entries=[...draft];
      for(let i=0;i<entries.length;i+=200){
        const batch=entries.slice(i,i+200);
        next=await updateAdminStudioLanguage(batch.map(([key,value])=>({key,value})));
        for(const [key] of batch)remaining.delete(key);
      }
      toast.success("Greek wording saved");
    }catch(error){toast.error(error instanceof Error?error.message:"Could not save translations");}
    finally{setSaved(next);setDraft(new Map(remaining));}
  });
  const currentPage=Math.min(page,Math.max(1,Math.ceil(visible.length/40)));
  return <AdminResourceShell active="studio-translations" title="Studio Translations" subtitle="Customize Greek interface wording for Studio Management only. English is unchanged. Saved wording is loaded by studio users on refresh or when they switch to Greek."
    action={<Button disabled={pending||!draft.size} onClick={save}><Save className="size-4"/>{pending?"Saving...":"Save changes ("+draft.size+")"}</Button>}>
    <section className="rounded-xl border bg-white p-4 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div><h2 className="font-semibold">English → Greek</h2><p className="mt-1 text-sm text-[#777]">{rows.length.toLocaleString()} interface strings · {saved.length} customized</p></div>
        <Button variant="outline" disabled={pending||!draft.size} onClick={()=>setDraft(new Map())}>Discard unsaved changes</Button>
      </div>
      <div className="mt-5 flex flex-wrap gap-3">
        <label className="flex min-w-[200px] flex-1 items-center gap-2 rounded-md border px-3"><Search className="size-4 text-[#999]"/><input value={search} onChange={e=>{setSearch(e.target.value);setPage(1);}} className="min-h-10 w-full bg-transparent text-sm outline-none" placeholder="Search English or Greek wording"/></label>
        <select className="rounded-md border px-3 text-sm" value={filter} onChange={e=>{setFilter(e.target.value);setPage(1);}}><option value="all">All strings</option><option value="custom">Customized</option><option value="missing">Missing default</option></select>
      </div>
      <p className="mt-3 text-xs text-[#777]">Reset restores the built-in Greek translation. Keep placeholders such as {'{0}'} unchanged. Text is saved as plain text, not HTML.</p>
      <div className="mt-4 divide-y">
        {visible.slice((currentPage-1)*40,currentPage*40).map(row=>{
          const changed=draft.has(row.key);
          const value=changed?(draft.get(row.key)??row.defaultGreek):(row.override??row.defaultGreek);
          return <div key={row.key} className="grid items-start gap-3 py-4 md:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)_auto]">
            <div><p className="text-xs font-semibold uppercase text-[#999]">English</p><p className="mt-1 break-words text-sm">{row.key}</p></div>
            <label className="min-w-0"><span className="text-xs font-semibold uppercase text-[#999]">Greek {changed?"· Unsaved":row.override!==undefined?"· Customized":""}</span><textarea lang="el" rows={Math.max(2,Math.min(4,Math.ceil(row.key.length/75)))} value={value} maxLength={2000} disabled={pending} onChange={e=>update(row.key,e.target.value)} className="mt-1 w-full rounded-md border p-2 text-sm focus:border-[#6337d8] focus:outline-none"/></label>
            <Button variant="ghost" size="sm" disabled={pending||(!changed&&row.override===undefined)} onClick={()=>update(row.key,null)} className="md:mt-5"><RotateCcw className="size-4"/> Reset</Button>
          </div>;
        })}
        {!visible.length&&<p className="py-8 text-center text-sm text-[#777]">No matching wording.</p>}
      </div>
      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-4 text-sm"><span>{visible.length} results · Page {currentPage} of {Math.max(1,Math.ceil(visible.length/40))}</span><div className="flex gap-2"><Button variant="outline" disabled={currentPage<=1} onClick={()=>setPage(currentPage-1)}>Previous</Button><Button variant="outline" disabled={currentPage*40>=visible.length} onClick={()=>setPage(currentPage+1)}>Next</Button></div></div>
    </section>
  </AdminResourceShell>;
}
