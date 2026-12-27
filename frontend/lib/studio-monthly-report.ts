import type { StudioYearlyWorkflowReport } from "@/actions/studio";

export const MONTHLY_REPORT_METRICS = {
  events: { title: "Events per month", label: "Events", previous: "previousEvents" },
  appointments: { title: "Appointments per month", label: "Appointments", previous: "previousAppointments" },
  communications: { title: "Communications per month", label: "Communications", previous: "previousCommunications" },
} as const;

export type MonthlyReportMetric = keyof typeof MONTHLY_REPORT_METRICS;

export function selectMonthlyComparison(report: Pick<StudioYearlyWorkflowReport,"monthly">, metric: MonthlyReportMetric) {
  const definition = MONTHLY_REPORT_METRICS[metric];
  const rows = Array.from({length:12}, (_, index) => {
    const month = index + 1;
    const row = report.monthly.find(item => item.month === month);
    return {month,current:row?.[metric] ?? 0,previous:row?.[definition.previous] ?? 0};
  });
  const currentTotal = rows.reduce((sum,row)=>sum+row.current,0);
  const previousTotal = rows.reduce((sum,row)=>sum+row.previous,0);
  return { ...definition, rows, currentTotal, previousTotal, max:Math.max(1,...rows.flatMap(row=>[row.current,row.previous])) };
}
