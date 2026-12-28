"use client";

import { useState,useTransition,type FormEvent } from "react";
import { AlertCircle,CheckCircle2,Clock,Eye,Loader2,Mail,RefreshCw,Save } from "lucide-react";
import { toast } from "sonner";
import { getAdminExpiryReminders,saveAdminExpiryReminders,previewAdminExpiryReminder } from "@/actions/admin";
import { AdminResourceShell } from "./admin-resource-shell";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Switch } from "@/components/ui/switch";
import { Textarea } from "@/components/ui/textarea";
import type { ExpiryReminderOverview,ExpiryReminderSettings,ExpiryReminderStatus } from "@/lib/expiry-reminders";

const tokens=["customer_name","plan_name","product","expiry_date","days_left","renewal_url"];
const statuses:ExpiryReminderStatus[]=["queued","sending","sent","failed","skipped"];
const statusClasses:Record<ExpiryReminderStatus,string>={
  queued:"bg-[#eee8ff] text-[#6337d8]",sending:"bg-amber-50 text-amber-800",
  sent:"bg-emerald-50 text-emerald-800",failed:"bg-red-50 text-red-700",skipped:"bg-[#efefed] text-[#666]",
};
const dateText=(value?:string|null)=>value?new Intl.DateTimeFormat("en-GB",{dateStyle:"medium",timeStyle:"short",timeZone:"UTC"}).format(new Date(value))+" UTC":"-";

export function AdminExpiryRemindersPage({initial}:{initial:ExpiryReminderOverview}){
  const [overview,setOverview]=useState(initial);
  const [draft,setDraft]=useState(initial.settings);
  const [preview,setPreview]=useState<{subject:string;html:string;text:string}|null>(null);
  const [pending,startTransition]=useTransition();
  const [error,setError]=useState("");
  const change=<K extends keyof ExpiryReminderSettings>(key:K,value:ExpiryReminderSettings[K])=>setDraft(old=>({...old,[key]:value}));
  const dirty=JSON.stringify(draft)!==JSON.stringify(overview.settings);
  const run=(work:()=>Promise<void>)=>{
    setError("");
    startTransition(async()=>{try{await work();}catch(e){setError(e instanceof Error?e.message:"Could not complete this request.");}});
  };
  const save=(event:FormEvent<HTMLFormElement>)=>{
    event.preventDefault();
    run(async()=>{
      const result=await saveAdminExpiryReminders(draft);
      setOverview(result);setDraft(result.settings);toast.success("Expiry reminder settings saved");
    });
  };
  const refresh=()=>run(async()=>{setOverview(await getAdminExpiryReminders());});
  const showPreview=()=>run(async()=>{setPreview(await previewAdminExpiryReminder(draft));});

  return <AdminResourceShell active="expiry-reminders" title="Plan expiry reminders"
    subtitle="Automatically notify customers before their Client Gallery or Studio Manager subscription ends. Edit the email, control delivery speed and monitor the persistent queue."
    action={<Button type="button" variant="outline" disabled={pending} onClick={refresh}><RefreshCw className="size-4"/> Refresh queue</Button>}>
    {error&&<div role="alert" className="mb-5 border border-red-200 bg-red-50 p-4 text-sm text-red-800">{error}</div>}
    <div className="mb-5 flex flex-wrap items-center gap-3 border border-[#e7e3ec] bg-white px-5 py-4">
      {overview.smtpConfigured?<CheckCircle2 className="size-5 text-emerald-700"/>:<AlertCircle className="size-5 text-amber-700"/>}
      <div className="min-w-0 flex-1"><p className="text-sm font-semibold">{overview.smtpConfigured?"Email delivery configured":"SMTP not configured"}</p><p className="mt-1 text-xs text-[#777]">{overview.smtpConfigured?"Uses the platform's existing email sender.":"Reminders will remain queued until the platform SMTP sender is configured."}</p></div>
      <span className="text-xs text-[#777]">Last worker run: {dateText(overview.lastRunAt)}</span>
    </div>
    <div className="mb-6 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
      {statuses.map(status=><div key={status} className="border border-[#e7e3ec] bg-white px-4 py-4"><p className="text-xs font-medium capitalize text-[#777]">{status}</p><p className="mt-2 text-2xl font-semibold tabular-nums">{overview.counts[status]??0}</p></div>)}
    </div>
    <form onSubmit={save} className="grid items-start gap-5 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]">
      <div className="grid gap-5">
        <section className="border border-[#e7e3ec] bg-white p-5 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <div><h2 className="text-lg font-semibold">Reminder schedule</h2><p className="mt-1 text-sm text-[#777]">Applies to both products. Reminders enter the queue a day early and become eligible at the selected lead time.</p></div>
            <Switch checked={draft.enabled} onCheckedChange={value=>change("enabled",value)} aria-label="Enable automatic expiry reminders"/>
          </div>
          <div className="mt-6 grid gap-5 sm:grid-cols-2">
            <label className="grid gap-2 text-sm font-medium">Days before expiry<Input type="number" min={3} max={30} step={1} required value={draft.daysBefore} onChange={e=>change("daysBefore",Number(e.target.value))}/><span className="text-xs font-normal text-[#777]">3 to 30 days before the subscription ends.</span></label>
            <label className="grid gap-2 text-sm font-medium">Emails per batch<Input type="number" min={1} max={25} step={1} required value={draft.batchSize} onChange={e=>change("batchSize",Number(e.target.value))}/><span className="text-xs font-normal text-[#777]">Maximum per minute; sent one at a time.</span></label>
          </div>
          <div className="mt-5 flex gap-3 bg-[#f7f5fc] p-4 text-sm text-[#514468]"><Clock className="mt-0.5 size-5 shrink-0"/><p>At {draft.batchSize||0} emails per minute, 1,000 due emails take at least {draft.batchSize>0?Math.ceil(1000/draft.batchSize):"-"} minutes. Slow SMTP, retries or background-worker pressure may extend this.</p></div>
        </section>
        <section className="border border-[#e7e3ec] bg-white p-5 sm:p-7">
          <div className="flex items-center gap-2"><Mail className="size-5 text-[#6337d8]"/><h2 className="text-lg font-semibold">Email template</h2></div>
          <p className="mt-2 text-sm leading-6 text-[#777]">Use placeholders to personalize the subject, heading and message. The renewal button automatically links to the correct product.</p>
          <div className="mt-4 flex flex-wrap gap-2">{tokens.map(token=><button key={token} type="button" title="Copy placeholder" className="border border-[#e6e1f0] bg-[#faf8ff] px-2 py-1 text-xs font-medium text-[#6337d8]" onClick={()=>{void navigator.clipboard.writeText("{{"+token+"}}").then(()=>toast.success("Placeholder copied"),()=>toast.error("Copy unavailable"));}}>{"{{"+token+"}}"}</button>)}</div>
          <div className="mt-6 grid gap-4">
            <label className="grid gap-2 text-sm font-medium">Subject<Input required maxLength={180} value={draft.subject} onChange={e=>change("subject",e.target.value)}/></label>
            <label className="grid gap-2 text-sm font-medium">Heading<Input required maxLength={180} value={draft.heading} onChange={e=>change("heading",e.target.value)}/></label>
            <label className="grid gap-2 text-sm font-medium">Email message<Textarea required maxLength={6000} rows={7} value={draft.message} onChange={e=>change("message",e.target.value)}/></label>
            <label className="grid gap-2 text-sm font-medium">Renewal button text<Input required maxLength={100} value={draft.buttonText} onChange={e=>change("buttonText",e.target.value)}/></label>
            <label className="grid gap-2 text-sm font-medium">Footer text<Textarea rows={2} maxLength={400} value={draft.footerText} onChange={e=>change("footerText",e.target.value)}/></label>
          </div>
          <div className="mt-6 flex flex-wrap items-center gap-3 border-t pt-5">
            <Button type="submit" disabled={pending||!dirty} className="bg-[#6337d8] text-white hover:bg-[#532ac2]">{pending?<Loader2 className="size-4 animate-spin"/>:<Save className="size-4"/>} Save changes</Button>
            <Button type="button" variant="outline" disabled={pending} onClick={showPreview}><Eye className="size-4"/> Preview email</Button>
            {dirty&&<span className="text-xs text-[#777]">Unsaved changes</span>}
          </div>
        </section>
      </div>
      <div className="grid gap-5">
        <section className="border border-[#e7e3ec] bg-white p-5 sm:p-7">
          <h2 className="text-lg font-semibold">Email preview</h2>
          <p className="mt-1 text-sm text-[#777]">Sample Client Gallery customer. No email is sent by previewing.</p>
          {preview?<><p className="mt-5 border-b pb-3 text-sm"><strong>Subject:</strong> {preview.subject}</p><iframe title="Rendered reminder email" sandbox="" srcDoc={preview.html} className="mt-3 h-[590px] w-full border-0 bg-[#f3f5f7]"/></>:<div className="mt-5 grid min-h-[280px] place-items-center border border-dashed border-[#dcd6e9] bg-[#faf9fc] p-6 text-center"><div><Mail className="mx-auto size-9 text-[#9a87c9]"/><p className="mt-3 text-sm font-medium">Preview your customized email</p><Button type="button" className="mt-4" variant="outline" disabled={pending} onClick={showPreview}>Generate preview</Button></div></div>}
        </section>
        <section className="border border-[#e7e3ec] bg-white p-5 sm:p-7">
          <h2 className="text-lg font-semibold">Delivery rules</h2>
          <p className="mt-3 text-sm leading-6 text-[#666]">A renewed, changed, expired or deleted subscription is checked again before sending. Free plans without an expiry date are excluded. Bundled Studio access does not generate a separate Studio reminder.</p>
          <p className="mt-3 text-sm leading-6 text-[#666]">Temporary failures retry with increasing delays, up to five attempts. Completed and failed queue records are retained for 90 days. Pausing the automation leaves existing queued reminders intact. Delivery may be later than the selected lead time if the queue is busy.</p>
        </section>
      </div>
    </form>
    <section className="mt-6 border border-[#e7e3ec] bg-white p-5 sm:p-7">
      <h2 className="text-lg font-semibold">Recent queue activity</h2>
      <p className="mt-1 text-sm text-[#777]">Latest 30 records. Sent means the SMTP server accepted the message, not confirmed inbox delivery.</p>
      <div className="mt-5 overflow-x-auto">
        <table className="w-full min-w-[760px] text-left text-sm"><thead className="bg-[#f7f7f5] text-xs text-[#777]"><tr>{["Customer ID","Subscription","Expiry","Status","Attempts","Result"].map(label=><th key={label} className="px-3 py-3 font-medium">{label}</th>)}</tr></thead>
          <tbody>{overview.recent.map(item=><tr key={item._id} className="border-b border-[#eee]"><td className="px-3 py-3 font-medium tabular-nums">{item.customerId??"-"}</td><td className="px-3 py-3"><p className="font-medium">{item.planName}</p><p className="mt-1 text-xs text-[#777]">{item.product==="studio-manager"?"Studio Manager":"Client Gallery"}</p></td><td className="px-3 py-3 whitespace-nowrap">{dateText(item.expiresAt)}</td><td className="px-3 py-3"><span className={"rounded px-2 py-1 text-xs font-medium capitalize "+statusClasses[item.status]}>{item.status}</span></td><td className="px-3 py-3 tabular-nums">{item.attempts}/5</td><td className="px-3 py-3 text-xs text-[#777]">{item.sentAt?dateText(item.sentAt):item.lastError||"-"}</td></tr>)}
          {!overview.recent.length&&<tr><td colSpan={6} className="px-3 py-10 text-center text-sm text-[#777]">No reminders have been queued yet.</td></tr>}</tbody>
        </table>
      </div>
    </section>
  </AdminResourceShell>;
}
