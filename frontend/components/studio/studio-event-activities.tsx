"use client";
import { CalendarDays, Check, Clock3 } from "lucide-react";
import { type StudioEventActivity, type StudioEventDetails } from "@/actions/studio";
import { useStudioLanguage } from "./studio-language-provider";

const kinds = [{ kind: "next-day", label: "Next Day" }, { kind: "pre-wedding", label: "Pre-wedding" }] as const;
const input = "w-full rounded border border-[#dfe2e7] bg-white px-3 py-2 text-sm outline-none focus:border-[#a67b3d]";

export function StudioEventActivities({ details, onChange }: { details: StudioEventDetails; onChange: (details: StudioEventDetails) => void }) {
  const { t } = useStudioLanguage();
  const activities = details.activities || [];
  const update = (kind: StudioEventActivity["kind"], patch: Partial<StudioEventActivity>) => {
    const existing = activities.find(row => row.kind === kind);
    if (!existing) return;
    onChange({ ...details, activities: activities.map(row => row.kind === kind ? { ...row, ...patch, kind } : row) });
  };
  return <section className="overflow-hidden rounded border border-[#dfe2e7] bg-white">
    <h3 className="bg-[#19232e] px-4 py-2.5 text-xs font-semibold text-white">{t("Event activities")}</h3>
    <div className="grid gap-3 p-4 sm:grid-cols-2">{kinds.map(({kind,label}) => {
      const activity = activities.find(row => row.kind === kind);
      return <div key={kind} className="rounded border border-[#dfe2e7] bg-[#f8f9fa] p-3">
        <div className="flex items-center justify-between gap-2"><div><h4 className="text-sm font-semibold">{t(label)}</h4><p className="mt-1 text-xs text-[#68727e]">{t(activity ? activity.status === "completed" ? "Completed" : "Planned" : "Not added")}</p></div>
          <button type="button" role="switch" aria-checked={Boolean(activity)} aria-label={t(label)} onClick={() => onChange({...details,activities:activity ? activities.filter(row=>row.kind!==kind) : [...activities,{kind,date:"",time:"",status:"planned",notes:""}]})} className={"relative h-6 w-11 rounded-full transition-colors "+(activity?"bg-[#39786e]":"bg-[#aeb5be]")}><span className={"absolute top-0.5 size-5 rounded-full bg-white shadow transition-transform "+(activity?"left-0.5 translate-x-5":"left-0.5")}/></button>
        </div>
        {activity && <div className="mt-3 space-y-3 border-t border-[#dfe2e7] pt-3">
          <label className="block space-y-1 text-xs font-medium"><span className="flex items-center gap-1"><CalendarDays className="size-3"/>{t("Date")}</span><input type="date" className={input} value={activity.date} onChange={e=>update(kind,{date:e.target.value})}/></label>
          <label className="block space-y-1 text-xs font-medium"><span className="flex items-center gap-1"><Clock3 className="size-3"/>{t("Time")}</span><input type="time" className={input} value={activity.time} onChange={e=>update(kind,{time:e.target.value})}/></label>
          {activity.time&&<label className="block space-y-1 text-xs font-medium">{t("Duration (minutes)")}<input type="number" min={15} max={1440} step={15} className={input} value={activity.durationMinutes??60} onChange={e=>update(kind,{durationMinutes:Number(e.target.value)})}/></label>}
          <label className="block space-y-1 text-xs font-medium">{t("Notes")}<textarea rows={2} maxLength={2000} className={input} value={activity.notes} onChange={e=>update(kind,{notes:e.target.value})}/></label>
          <button type="button" className="inline-flex items-center gap-1.5 rounded border bg-white px-3 py-2 text-xs font-medium" onClick={()=>update(kind,{status:activity.status==="completed"?"planned":"completed"})}><Check className="size-4"/>{t(activity.status==="completed"?"Mark as planned":"Mark Complete")}</button>
        </div>}
      </div>;
    })}</div>
    <p className="px-4 pb-4 text-xs text-[#68727e]">{t("Dated activities appear on your calendar and reserve availability. They are not counted as separate billable events.")}</p>
  </section>;
}
