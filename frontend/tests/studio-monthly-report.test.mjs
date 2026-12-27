import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import ts from "typescript";
const source=fs.readFileSync(new URL("../lib/studio-monthly-report.ts",import.meta.url),"utf8");
const exports={};
new Function("exports",ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText)(exports);
const {selectMonthlyComparison,MONTHLY_REPORT_METRICS}=exports;
const report={monthly:[{month:11,events:2,previousEvents:1,appointments:4,previousAppointments:3,communications:7,previousCommunications:5},{month:12,events:1,previousEvents:0,appointments:1,previousAppointments:0,communications:2,previousCommunications:1}]};
test("each monthly comparison selects its own current and previous year records",()=>{
  const expected={events:[2,1,3,1],appointments:[4,3,5,3],communications:[7,5,9,6]};
  for(const [metric,values] of Object.entries(expected)){
    const data=selectMonthlyComparison(report,metric);
    assert.deepEqual([data.rows[10].current,data.rows[10].previous,data.currentTotal,data.previousTotal],values);
    assert.equal(data.rows.length,12);
    assert.equal(data.title,MONTHLY_REPORT_METRICS[metric].title);
  }
});
test("missing records and legacy communication counts render as zero without mixing categories",()=>{
  const data=selectMonthlyComparison({monthly:[{month:1,events:5,previousEvents:3,appointments:2,previousAppointments:1}]},"communications");
  assert.equal(data.currentTotal,0);assert.equal(data.previousTotal,0);assert.equal(data.max,1);
  assert.ok(data.rows.every(row=>row.current===0&&row.previous===0));
});
