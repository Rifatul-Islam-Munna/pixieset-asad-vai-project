import test from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import { createRequire } from "node:module";
import ts from "typescript";
const require=createRequire(new URL("../lib/studio-language.ts",import.meta.url));
const source=fs.readFileSync(new URL("../lib/studio-language.ts",import.meta.url),"utf8");
const code=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022,esModuleInterop:true}}).outputText;
const exports={};
new Function("exports","require",code)(exports,require);
const {studioGreek,translateStudioText,studioTranslationRows}=exports;
test("Greek catalog covers main workflows and role presets",()=>{
  assert.ok(Object.keys(studioGreek).length>=1800);
  for(const key of ["Calendar","Appointments","Events","Event Workflow","Contacts","Projects","Payments","Tasks","Notes","Financials","Groom","Bride","Organizer","Corporate Event","Product Photography","Save Event","Notify Collaborators","Language"]){
    assert.match(studioGreek[key],/[\u0370-\u03ff]/,key);
  }
});
test("English stays unchanged, Greek uses saved overrides and preserves fallback data",()=>{
  const overrides=new Map([["Calendar","custom calendar"],["Save","custom save"]]);
  assert.equal(translateStudioText("en",overrides,"Calendar"),"Calendar");
  assert.equal(translateStudioText("el",overrides," Calendar ")," custom calendar ");
  assert.equal(translateStudioText("el",new Map(),"Calendar"),studioGreek.Calendar);
  assert.equal(translateStudioText("el",overrides,"unknown customer name"),"unknown customer name");
  assert.equal(translateStudioText("el",overrides,0),"0");
  assert.equal(translateStudioText("el",overrides,"Value: {0}",["EUR 500"]),studioGreek["Value: {0}"].replace("{0}","EUR 500"));
});
test("admin rows show default and custom wording without modifying English keys",()=>{
  const rows=studioTranslationRows([{key:"Calendar",value:"override"}]);
  assert.equal(rows.find(row=>row.key==="Calendar").override,"override");
  assert.equal(rows.find(row=>row.key==="Calendar").defaultGreek,studioGreek.Calendar);
  assert.equal(rows.find(row=>row.key==="Save").override,undefined);
});
test("every literal translation lookup has an editable catalog entry",()=>{
  const dir=new URL("../components/studio/",import.meta.url);
  const missing=[];
  for(const f of fs.readdirSync(dir).filter(f=>f.endsWith(".tsx"))){
    const ast=ts.createSourceFile(f,fs.readFileSync(new URL(f,dir),"utf8"),ts.ScriptTarget.Latest,true,ts.ScriptKind.TSX);
    function visit(n){
      if(ts.isCallExpression(n)&&["__studioT","t"].includes(n.expression.getText(ast))&&n.arguments.length){
        const arg=n.arguments[0];
        if(ts.isStringLiteral(arg)){const key=arg.text.trim().replace(/\s+/g," ");if(!Object.hasOwn(studioGreek,key))missing.push(f+": "+key);}
      }
      ts.forEachChild(n,visit);
    }
    visit(ast);
  }
  assert.deepEqual(missing,[]);
});

 test("audio-confirmed workflow labels are available in both English and Greek",()=>{for(const key of ["Notifications","New task assignment","Mark all read","Clear all","Communications","New Communication","Google Maps link","Photographer 2","Videographer 1","Drone operator","Existing client found","Use this client","Create new","Assignment role"]){assert.equal(translateStudioText("en",new Map(),key),key);assert.match(translateStudioText("el",new Map(),key),/[\u0370-\u03ff]/,key);}});
