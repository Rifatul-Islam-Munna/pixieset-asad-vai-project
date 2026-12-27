"use client";

import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { ChevronDown, ChevronLeft, ChevronRight, ArrowRight, CalendarDays, Wallet, Users, ListChecks, CircleDollarSign, RefreshCw } from "lucide-react";
import { studioGetYearlyWorkflowReport, type StudioYearlyWorkflowReport } from "@/actions/studio";
import { useStudioLanguage } from "./studio-language-provider";
import { eventTypeLabel, StudioEventReport } from "./studio-event-workflow";
import { MONTHLY_REPORT_METRICS, selectMonthlyComparison, type MonthlyReportMetric } from "@/lib/studio-monthly-report";

type Metric = MonthlyReportMetric;
type ReportTab = "overview" | Metric | "financial";
const button = "inline-flex h-8 items-center justify-center gap-1.5 rounded border border-[#dedce4] bg-white px-3 text-xs font-medium hover:bg-[#f3f1f7] disabled:opacity-40";
const panel = "min-w-0 rounded-md border border-[#e7e5eb] bg-white p-4 sm:p-5";
const money = (amount: number, currency: string, locale: string) =>
  new Intl.NumberFormat(locale, { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(amount) + " " + currency;

export function StudioYearlyReport({financialContent}:{financialContent?:ReactNode}={}) {
  const { t, locale } = useStudioLanguage();
  const [year, setYear] = useState<number | undefined>();
  const [report, setReport] = useState<StudioYearlyWorkflowReport | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(true);
  const [revision, setRevision] = useState(0);
  const [metric, setMetric] = useState<Metric>("events");
  const [section,setSection]=useState<ReportTab>("overview");
  const sectionLabels:Record<ReportTab,string>={overview:"Overview",events:"Events",appointments:"Appointments",communications:"Communications",financial:"Financials"};
  const activeMetric:Metric=section==="overview"||section==="financial"?metric:section;
  const [table, setTable] = useState(false);
  const [allTime, setAllTime] = useState(false);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setError("");
    studioGetYearlyWorkflowReport(year).then(data => {
      if (active) setReport(data);
    }).catch(e => {
      if (active) setError(e instanceof Error ? e.message : "Could not load event report");
    }).finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [year, revision]);

  const selectedYear = year ?? report?.year ?? new Date().getFullYear();
  const visible = report?.year === selectedYear ? report : null;
  const monthName = (m: number) => new Intl.DateTimeFormat(locale, { month: "short", timeZone: "UTC" }).format(new Date(Date.UTC(2020, m - 1, 1)));
  const monthlyComparison = visible ? selectMonthlyComparison(visible,activeMetric) : null;
  const hasCommunicationData=Boolean(visible&&(visible.totals.communications||visible.totals.previousCommunications));
  const contactCount=hasCommunicationData?visible?.totals.communications:visible?.totals.contacts;
  const contactConversion=contactCount?Math.round(100*(hasCommunicationData?visible?.totals.convertedCommunications||0:visible?.totals.convertedContacts||0)/contactCount):null;
  const contactSources=hasCommunicationData?visible?.communicationSources||[]:visible?.sources||[];
  const conversion = visible?.totals.appointments ? Math.round(100 * visible.totals.convertedAppointments / visible.totals.appointments) : null;
  const changeYear = (value: number) => { if (value >= 1900 && value <= 2100) setYear(value); };
  const typeCounts = visible ? Object.entries(visible.types.reduce<Record<string, number>>((result, row) => {
    result[row.eventType] = (result[row.eventType] ?? 0) + row.events; return result;
  }, {})).sort((a,b) => b[1]-a[1]) : [];
  const typeMax = Math.max(1, ...typeCounts.map(row => row[1]));

  return <section className="mb-8 space-y-4" aria-busy={loading}>
    <nav aria-label={t("Report sections")} className="flex overflow-x-auto border-b border-[#dfe3e5] bg-white">{(Object.keys(sectionLabels) as ReportTab[]).map(id=><button type="button" key={id} onClick={()=>setSection(id)} aria-pressed={section===id} className={"shrink-0 border-b-2 px-4 py-3 text-xs font-semibold sm:px-5 "+(section===id?"border-[#6337d8] text-[#6337d8]":"border-transparent text-[#68727e] hover:text-[#6337d8]")}>{t(sectionLabels[id])}</button>)}</nav>
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-xl font-semibold tracking-tight text-[#25222d]">{t(section==="overview"?"Studio overview":sectionLabels[section])}</h2><p className="mt-1 text-xs text-[#78727f]">{t("Annual activity and event performance")}{visible ? " · " + visible.timezone : ""}</p></div>
      <div className="flex items-center gap-1.5">
        <span className="mr-1 text-xs text-[#78727f]">{t("Year")}</span>
        <button type="button" className={button + " px-2"} disabled={selectedYear <= 1900} aria-label={t("Previous year")} onClick={() => changeYear(selectedYear - 1)}><ChevronLeft className="size-4"/></button>
        <select aria-label={t("Year")} className={button} value={selectedYear} onChange={e => changeYear(Number(e.target.value))}>
          {Array.from({ length: 201 }, (_, i) => 2100 - i).map(value => <option key={value} value={value}>{value}</option>)}
        </select>
        <button type="button" className={button + " px-2"} disabled={selectedYear >= 2100} aria-label={t("Next year")} onClick={() => changeYear(selectedYear + 1)}><ChevronRight className="size-4"/></button>
        <button type="button" className={button + " px-2"} disabled={loading} aria-label={t("Refresh")} onClick={() => setRevision(v => v + 1)}><RefreshCw className={"size-3.5 " + (loading ? "animate-spin" : "")}/></button>
      </div>
    </div>
    {error ? <div role="alert" className={panel + " text-sm text-red-700"}>{t(error)} <button type="button" className={button + " ml-2"} onClick={() => setRevision(v => v + 1)}>{t("Retry")}</button></div> :
     !visible ? <div role="status" className={panel + " py-10 text-center text-sm text-[#78727f]"}>{t("Loading event report...")}</div> : <>
      {section==="overview"&&<><div>
        <div className="mb-2 flex flex-wrap items-baseline gap-2"><h3 className="text-sm font-semibold">{t("Needs attention")}</h3><span className="text-xs text-[#78727f]">{t("Today, regardless of the selected year")}</span></div>
        <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
          <div className={panel}><Wallet className="mb-2 size-4 text-[#78727f]"/><div className="space-y-0.5 text-xl font-semibold tabular-nums">{visible.attention.overduePayments?.length?visible.attention.overduePayments.map(row=><p key={row.currency}>{money(row.amount,row.currency,locale)}</p>):<p>0</p>}</div><p className="mt-1 text-xs font-semibold">{t("Overdue scheduled payments")}</p><div className="mt-2 border-t pt-2 text-[11px] text-[#78727f]">{t("Outstanding event balances")}: {visible.attention.balances.length?visible.attention.balances.map(row=>money(row.amount,row.currency,locale)).join(" · "):"0"}</div></div>
          <div className={panel}><Users className="mb-2 size-4 text-[#78727f]"/><p className="text-xl font-semibold tabular-nums">{visible.attention.unassignedTasks??visible.attention.unassigned}</p><p className="mt-1 text-xs font-semibold">{t("Tasks without collaborators")}</p><p className="mt-1 text-[11px] text-[#78727f]">{t("Next 30 days")} · {t("Events without collaborators")}: {visible.attention.unassigned}</p></div>
          <div className={panel}><ListChecks className="mb-2 size-4 text-[#78727f]"/><p className="text-xl font-semibold tabular-nums">{visible.attention.undatedEvents??0}</p><p className="mt-1 text-xs font-semibold">{t("Events with undated activities")}</p><p className="mt-1 text-[11px] text-[#78727f]">{t("Today onward")} · {t("Open tasks without a due date")}: {visible.attention.undatedTasks}</p></div>
          <div className={panel}><CircleDollarSign className="mb-2 size-4 text-[#78727f]"/><p className="text-xl font-semibold tabular-nums">{visible.attention.unpriced}</p><p className="mt-1 text-xs font-semibold">{t("Events without a price")}</p><p className="mt-1 text-[11px] text-[#78727f]">{t("Today onward")}</p></div>
        </div>
      </div>
      <div className={panel}>
        <h3 className="mb-3 text-sm font-semibold">{t(hasCommunicationData?"From communication to event":"From contact to event")} · {selectedYear}</h3>
        <div className="grid gap-2 sm:grid-cols-[1fr_auto_1fr_auto_1fr] sm:items-stretch">
          <div className="rounded bg-[#f1ecfc] p-4"><p className="text-xs font-medium">{t(hasCommunicationData?"Communications":"Contacts")}</p><p className="mt-2 text-3xl font-semibold tabular-nums">{contactCount||0}</p><p className="mt-2 text-xs text-[#78727f]">{selectedYear-1}: {hasCommunicationData?visible.totals.previousCommunications||0:visible.totals.previousContacts}</p></div>
          <div className="flex flex-col items-center justify-center px-2 py-1 text-center"><span className="text-lg font-semibold tabular-nums">{contactConversion === null ? "—" : contactConversion + "%"}</span><span className="max-w-24 text-[10px] text-[#78727f]">{t(hasCommunicationData?"Communications converted":"Contacts converted")}</span><ArrowRight className="mt-1 size-4 rotate-90 text-[#78727f] sm:rotate-0"/></div>
          <div className="rounded bg-[#f1ecfc] p-4"><p className="text-xs font-medium">{t("Appointments")}</p><p className="mt-2 text-3xl font-semibold tabular-nums">{visible.totals.appointments}</p><p className="mt-2 text-xs text-[#78727f]">{selectedYear-1}: {visible.totals.previousAppointments}</p></div>
          <div className="flex flex-col items-center justify-center px-2 py-1 text-center"><span className="text-lg font-semibold tabular-nums">{conversion === null ? "—" : conversion + "%"}</span><span className="max-w-24 text-[10px] text-[#78727f]">{t("Appointments converted")}</span><ArrowRight className="mt-1 size-4 rotate-90 text-[#78727f] sm:rotate-0"/></div>
          <div className="rounded bg-[#6337d8] p-4 text-white"><p className="text-xs font-medium">{t("Events")}</p><p className="mt-2 text-3xl font-semibold tabular-nums">{visible.totals.events}</p><p className="mt-2 text-xs text-white/70">{selectedYear-1}: {visible.totals.previousEvents}</p><p className="mt-1 text-xs text-white/70">{t("Completed")}: {visible.types.reduce((sum,row)=>sum+row.completed,0)}</p></div>
        </div>
        <p className="mt-3 text-[11px] text-[#78727f]">{t(hasCommunicationData?"Conversion uses linked communications, appointments and events, including links across years.":"Counts are by calendar year. Conversion uses actual contact-to-appointment and appointment-to-event links, including links across years.")}</p>
      </div>
      </>}
      {section!=="overview"&&section!=="financial"&&<div className="grid gap-3 sm:grid-cols-3">{[[t(sectionLabels[section])+" · "+selectedYear,section==="events"?visible.totals.events:section==="appointments"?visible.totals.appointments:visible.totals.communications||0],[t(sectionLabels[section])+" · "+(selectedYear-1),section==="events"?visible.totals.previousEvents:section==="appointments"?visible.totals.previousAppointments:visible.totals.previousCommunications||0],[t(section==="events"?"Completed":section==="appointments"?"Appointments converted":"Communications converted"),section==="events"?visible.types.reduce((sum,row)=>sum+row.completed,0):section==="appointments"?visible.totals.convertedAppointments:visible.totals.convertedCommunications||0]].map(([label,value])=><div key={label} className={panel}><p className="text-xs text-[#68727e]">{label}</p><p className="mt-2 text-3xl font-semibold tabular-nums">{value}</p></div>)}</div>}
      {section!=="financial"&&monthlyComparison&&<section className={panel} aria-labelledby="studio-monthly-heading">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
          <h3 id="studio-monthly-heading" className="text-sm font-semibold" aria-live="polite">{t(monthlyComparison.title)}</h3>
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center gap-4 text-xs text-[#78727f]">
              <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-[#6337d8]"/>{selectedYear}</span>
              <span className="flex items-center gap-1.5"><i className="size-2.5 rounded-sm bg-[#b6a1eb]"/>{selectedYear-1}</span>
            </div>
            {section==="overview"&&<div role="group" aria-label={t("Monthly comparison")} className="inline-flex flex-wrap gap-1 rounded-md border border-[#e7e5eb] p-0.5">
              {(["events","appointments","communications"] as const).map(value=><button type="button" key={value} aria-pressed={activeMetric===value} className={"inline-flex h-8 items-center justify-center rounded px-3 text-xs font-medium transition-colors focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#6337d8] "+(activeMetric===value?"bg-[#6337d8] text-white hover:bg-[#5124bf]":"text-[#514b59] hover:bg-[#f1ecfc] hover:text-[#6337d8]")} onClick={()=>setMetric(value)}>{t(MONTHLY_REPORT_METRICS[value].label)}</button>)}
            </div>}
            <button type="button" className={button+" focus-visible:outline-[#6337d8]"} aria-controls="studio-monthly-content" onClick={()=>setTable(value=>!value)}>{t(table?"Chart":"Table")}</button>
          </div>
        </div>
        <div id="studio-monthly-content">
          {table?<div className="overflow-x-auto"><table className="w-full text-left text-xs tabular-nums" aria-label={t(monthlyComparison.title)}><thead className="border-b bg-[#f8f7fa]"><tr>{[t("Month"),selectedYear,selectedYear-1].map(h=><th key={h} scope="col" className="p-2">{h}</th>)}</tr></thead><tbody className="divide-y">{monthlyComparison.rows.map(row=><tr key={row.month}><th scope="row" className="p-2 font-medium">{monthName(row.month)}</th><td className="p-2">{row.current}</td><td className="p-2">{row.previous}</td></tr>)}</tbody></table></div>:
          <div className="overflow-x-auto pb-1"><div className="grid min-w-[540px] grid-cols-12 gap-2" role="img" aria-label={t(monthlyComparison.title)}>
            {monthlyComparison.rows.map(row=><div key={row.month} className="flex min-w-0 flex-col items-center gap-2"><div className="flex h-48 w-full items-end justify-center gap-1 border-b border-[#e7e5eb]">
              {(["current","previous"] as const).map((key,i)=><div key={key} title={monthName(row.month)+" "+(i===0?selectedYear:selectedYear-1)+": "+row[key]} className="flex h-full w-[38%] max-w-7 flex-col justify-end"><span className="mb-1 text-center text-[10px] tabular-nums text-[#78727f]">{row[key]}</span><div className={i===0?"rounded-t-sm bg-[#6337d8]":"rounded-t-sm bg-[#b6a1eb]"} style={{height:Math.max(row[key]?3:0,row[key]/monthlyComparison.max*84)+"%"}}/></div>)}
            </div><span className="text-[10px] text-[#78727f]">{monthName(row.month)}</span></div>)}
          </div></div>}
        </div>
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-[#e7e5eb] pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-x-5 gap-y-1 text-[#78727f]" aria-live="polite"><span className="font-semibold text-[#514b59]">{t("Total")}</span><span>{selectedYear}: <strong className="tabular-nums text-[#6337d8]">{monthlyComparison.currentTotal}</strong></span><span>{selectedYear-1}: <strong className="tabular-nums text-[#514b59]">{monthlyComparison.previousTotal}</strong></span></div>
          <Link href={"/dashboard/studio-management/"+activeMetric} className="inline-flex items-center gap-1 font-semibold text-[#6337d8] hover:underline">{t("View records")} <ArrowRight className="size-3.5"/></Link>
        </div>
      </section>}
      {(section==="overview"||section==="events")&&<div className="grid gap-3 xl:grid-cols-[1.5fr_1fr]">
        <div className={panel}><h3 className="mb-4 text-sm font-semibold">{t("Events by type")} · {selectedYear}</h3>
          {typeCounts.length ? <div className="space-y-3">{typeCounts.map(([type,count])=><div key={type}><div className="mb-1 flex justify-between gap-2 text-xs"><span>{t(eventTypeLabel(type))}</span><strong className="tabular-nums">{count}</strong></div><div className="h-2 rounded bg-[#f0edf5]"><div className="h-full rounded bg-[#6337d8]" style={{width:count/typeMax*100+"%"}}/></div></div>)}</div> : <p className="text-xs text-[#78727f]">{t("No confirmed events yet.")}</p>}
          {visible.types.length > 0 && <div className="mt-5 overflow-x-auto"><table className="w-full min-w-[350px] text-left text-xs"><thead className="border-b text-[#78727f]"><tr>{["Type","Events","Completed","Booked value"].map(label=><th scope="col" className="p-2" key={label}>{t(label)}</th>)}</tr></thead><tbody className="divide-y">{visible.types.map(row=><tr key={row.eventType+"-"+row.currency}><td className="p-2">{t(eventTypeLabel(row.eventType))}</td><td className="p-2">{row.events}</td><td className="p-2">{row.completed}</td><td className="p-2 whitespace-nowrap">{money(row.bookedValue,row.currency,locale)}</td></tr>)}</tbody></table></div>}
        </div>
        <div className="space-y-3">
          <div className={panel}><h3 className="text-sm font-semibold">{t("Repeat clients within the year")}</h3><p className="mt-3 text-2xl font-semibold tabular-nums">{visible.returningClients} / {visible.linkedClients}</p><p className="mt-2 text-xs text-[#78727f]">{t("Linked contacts with more than one confirmed or completed event this year.")}</p></div>
          <div className={panel}><h3 className="mb-2 text-sm font-semibold">{t("How clients contact you")}</h3><div className="divide-y">{contactSources.map(row=><div key={row.method} className="flex justify-between gap-2 py-2 text-xs"><span>{t(row.method)}</span><strong>{row.count}</strong></div>)}</div>{!contactSources.length&&<p className="text-xs text-[#78727f]">{t("No contact methods recorded yet.")}</p>}</div>
        </div>
      </div>
      }
      {(section==="events"||section==="appointments")&&<div className={panel}><h3 className="mb-3 text-sm font-semibold">{t("Status breakdown")}</h3>{(visible.statusCounts||[]).filter(row=>row.kind===(section==="events"?"event":"booking")).map(row=><div key={row.status} className="flex justify-between border-b py-2 text-xs"><span>{t(row.status.replaceAll("-"," "))}</span><strong>{row.count}</strong></div>)}{!(visible.statusCounts||[]).some(row=>row.kind===(section==="events"?"event":"booking"))&&<p className="text-xs text-[#68727e]">{t("No records found.")}</p>}<Link href={"/dashboard/studio-management/"+section} className="mt-4 inline-flex text-xs font-semibold text-[#6337d8]">{t("View records")} <ArrowRight className="ml-1 size-3.5"/></Link></div>}
      {section==="communications"&&<div className={panel}><h3 className="mb-3 text-sm font-semibold">{t("How clients contact you")}</h3>{(visible.communicationSources||[]).map(row=><div key={row.method} className="flex justify-between border-b py-2 text-xs"><span>{t(row.method)}</span><strong>{row.count}</strong></div>)}{!visible.communicationSources?.length&&<p className="text-xs text-[#68727e]">{t("No contact methods recorded yet.")}</p>}<Link href="/dashboard/studio-management/communications" className="mt-4 inline-flex text-xs font-semibold text-[#6337d8]">{t("View records")} <ArrowRight className="ml-1 size-3.5"/></Link></div>}
      {section==="financial"&&<div className={panel}><h3 className="mb-2 text-sm font-semibold">{t("Event financial report")} · {selectedYear}</h3><p className="mb-4 text-xs text-[#68727e]">{t("Payments and balances for events scheduled in the selected year, grouped by currency.")}</p><div className="overflow-x-auto"><table className="w-full min-w-[400px] text-left text-xs"><thead className="border-b text-[#68727e]"><tr>{["Currency","Booked value","Event payments received","Outstanding event balances"].map(label=><th key={label} className="p-2">{t(label)}</th>)}</tr></thead><tbody className="divide-y">{(visible.finance||[]).map(row=><tr key={row.currency}><th className="p-2">{row.currency}</th><td className="p-2">{money(row.booked,row.currency,locale)}</td><td className="p-2">{money(row.received,row.currency,locale)}</td><td className="p-2">{money(row.outstanding,row.currency,locale)}</td></tr>)}</tbody></table>{!visible.finance?.length&&<p className="p-4 text-center text-xs text-[#68727e]">{t("No confirmed events yet.")}</p>}</div></div>}
      <p className="text-xs text-[#78727f]">{t("Event balances and booked value are separate from invoice revenue. Contacts use the recorded contact date, record date, or creation date.")}</p>
    </>}
    {(section==="overview"||section==="events")&&<><button type="button" className={button} aria-expanded={allTime} onClick={() => setAllTime(v => !v)}><CalendarDays className="size-3.5"/>{t("All-time event report")}<ChevronDown className={"size-4 transition-transform "+(allTime?"rotate-180":"")}/></button>
    {allTime && <StudioEventReport/>}</>}
    {section==="financial"&&(financialContent||<Link href="/dashboard/studio-management/reports" className="text-xs font-semibold text-[#6337d8]">{t("View invoice reports")}</Link>)}
  </section>;
}
