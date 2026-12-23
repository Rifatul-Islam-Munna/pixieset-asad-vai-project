const {test}=require("node:test");
const assert=require("node:assert/strict");
const fs=require("node:fs");
const path=require("node:path");
const vm=require("node:vm");
const ts=require("typescript");

function route(upstream=async()=>Response.json({data:{entries:[],authenticated:false,account:null}})){
  class NextResponse extends Response{
    cookies={set:(name,value,options)=>this.headers.append("set-cookie",`${name}=${value}; Path=${options.path}; HttpOnly; SameSite=Lax${options.secure?"; Secure":""}`)};
    static json(body,options){return new NextResponse(JSON.stringify(body),options);}
  }
  const source=fs.readFileSync(path.join(__dirname,"../app/api/browser-state/route.ts"),"utf8");
  const compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2021,module:ts.ModuleKind.CommonJS}}).outputText;
  const module={exports:{}};
  vm.runInNewContext(compiled,{module,exports:module.exports,require:(name)=>name==="next/server"?{NextResponse}:name==="@/lib/api-base-url"?{apiBaseUrl:()=>"https://backend.test"}:require(name),URLSearchParams,Buffer,AbortSignal,fetch:upstream});
  return module.exports;
}
function request({cookie,origin="https://gallery.test",body="{\"changes\":[]}"}={}){
  return{headers:new Headers({host:"gallery.test","x-forwarded-proto":"https",...(origin?{origin}:{}),"sec-fetch-site":"same-origin"}),nextUrl:new URL("https://gallery.test/api/browser-state"),cookies:{get:(name)=>name==="gallerista_browser_session"&&cookie?{value:cookie}:undefined},text:async()=>body};
}

test("first-party reads issue secure HttpOnly host cookies and never cache browser state",async()=>{
  let seen;
  const api=route(async(url,options)=>{seen={url,...options};return Response.json({data:{entries:[]}});});
  const response=await api.GET(request());
  assert.equal(response.status,200);
  assert.match(response.headers.get("set-cookie"),/gallerista_browser_session=[a-f0-9]{64}; Path=\/; HttpOnly; SameSite=Lax; Secure/);
  assert.match(response.headers.get("cache-control"),/no-store/);
  assert.equal(response.headers.get("vary"),"Cookie");
  assert.equal(seen.headers["x-browser-origin"],"https://gallery.test");
  assert.match(seen.headers["x-browser-session"],/^[a-f0-9]{64}$/);
  assert.equal(seen.cache,"no-store");
});

test("writes reject cross-site requests and absent cookies instead of creating competing sessions",async()=>{
  let calls=0;
  const api=route(async()=>{calls++;return Response.json({data:{saved:true}});});
  assert.equal((await api.PUT(request({origin:"https://attacker.test",cookie:"a".repeat(64)}))).status,403);
  assert.equal((await api.PUT(request())).status,409);
  assert.equal(calls,0);
});

test("writes retain their browser identity, bound body size, and return service failures safely",async()=>{
  let seen;
  const api=route(async(url,options)=>{seen=options;return Response.json({data:{saved:true}});});
  const response=await api.PUT(request({cookie:"a".repeat(64)}));
  assert.equal(response.status,200);
  assert.equal(seen.headers["x-browser-session"],"a".repeat(64));
  assert.equal(response.headers.get("set-cookie"),null);
  assert.equal((await api.PUT(request({cookie:"a".repeat(64),body:"x".repeat(5_000_001)}))).status,413);
  assert.equal((await route(async()=>{throw new Error("offline");}).GET(request())).status,503);
});
