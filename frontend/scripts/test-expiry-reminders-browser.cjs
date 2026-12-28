// Run with CHECKOUT_BROWSER_MODULE pointing to Puppeteer.
// Isolated admin UI regression test; never sends email or writes to production.
const assert=require("node:assert/strict");
const fs=require("node:fs");
const http=require("node:http");
const path=require("node:path");
const {spawn,execFileSync}=require("node:child_process");
const {setTimeout:delay}=require("node:timers/promises");
const puppeteer=require(process.env.CHECKOUT_BROWSER_MODULE||"puppeteer");
const root=path.resolve(__dirname,"..");
const fixture={settings:{enabled:true,daysBefore:3,batchSize:10,subject:"Your {{product}} plan expires soon",heading:"Your subscription is ending soon",message:"Hi {{customer_name}}, renew your {{plan_name}} plan.",buttonText:"Renew your plan",footerText:"Need help? Contact support."},smtpConfigured:true,lastRunAt:null,counts:{queued:1000,sending:0,sent:15,failed:1,skipped:2},recent:[{_id:"job-1",customerId:42,product:"studio-manager",planName:"Studio Pro",expiresAt:"2027-01-01T12:00:00.000Z",status:"queued",attempts:0}]};
const calls=[];
let origin,next,browser,log="";
const server=http.createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,origin);
  const json=(data,status=200)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(data));};
  if(url.pathname==="/user/get-my-profile")return json({data:{_id:"fixture-admin",name:"Admin",email:"admin@example.test",role:"admin"}});
  if(url.pathname.startsWith("/home-cms"))return json({data:{}});
  if(url.pathname==="/browser-state")return json({data:{entries:[],authenticated:true,account:"fixture-admin",saved:true}});
  if(url.pathname.startsWith("/admin/plan-expiry-reminders")){
   if(req.headers.access_token!=="fixture-admin-token")return json({message:"Unauthorized"},401);
   if(req.method==="GET")return json({data:fixture});
   let raw="";for await(const chunk of req)raw+=chunk;
   const body=JSON.parse(raw);calls.push({method:req.method,path:url.pathname,body});
   if(req.method==="PATCH"){fixture.settings=body;return json({data:fixture});}
   if(url.pathname.endsWith("/preview")){
    const escape=s=>String(s).replace(/&/g,"&amp;").replace(/</g,"&lt;").replace(/>/g,"&gt;");
    return json({data:{subject:body.subject.replace("{{product}}","Client Gallery"),html:"<!doctype html><h1>"+escape(body.heading)+"</h1><p>"+escape(body.message.replace("{{customer_name}}","Alex"))+"</p>",text:body.message}});
   }
  }
  return json({data:[]});
 }catch(e){res.writeHead(500);res.end(String(e));}
});
const listen=server=>new Promise(resolve=>server.listen(0,"127.0.0.1",()=>resolve(server.address().port)));
(async()=>{
 origin="http://127.0.0.1:"+await listen(server);
 const probe=http.createServer(),port=await listen(probe);await new Promise(resolve=>probe.close(resolve));
 const app="http://127.0.0.1:"+port;
 next=spawn(process.execPath,[require.resolve("next/dist/bin/next"),"dev","--hostname","127.0.0.1","--port",String(port)],{cwd:root,windowsHide:true,env:{...process.env,BASE_URL:origin,NEXT_PUBLIC_BASE_URL:origin,ROOT_DOMAIN:"reminders.invalid",NEXT_PUBLIC_ROOT_DOMAIN:"reminders.invalid",NEXT_TELEMETRY_DISABLED:"1"},stdio:["ignore","pipe","pipe"]});
 for(const stream of [next.stdout,next.stderr])stream.on("data",chunk=>log=(log+chunk).slice(-16000));
 const start=Date.now();
 for(;;){try{if((await fetch(app+"/icon.svg",{signal:AbortSignal.timeout(2000)})).ok)break;}catch{}if(next.exitCode!==null||Date.now()-start>120000)throw Error("Next startup failed");await delay(300);}
 const chrome="C:/Program Files/Google/Chrome/Application/chrome.exe";
 browser=await puppeteer.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});
 const page=await browser.newPage();page.setDefaultTimeout(20000);page.setDefaultNavigationTimeout(120000);
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.setViewport({width:1440,height:1000});
 await page.setCookie({name:"access_token",value:"fixture-admin-token",url:app,httpOnly:true},{name:"user",value:encodeURIComponent(JSON.stringify({_id:"fixture-admin",name:"Admin",email:"admin@example.test",role:"admin"})),url:app,httpOnly:true});
 await page.goto(app+"/admin/plan-expiry-reminders",{waitUntil:"networkidle2"});
 const main='main[data-admin-resource="expiry-reminders"]';
 await page.waitForSelector(main);
 assert.match(await page.$eval(main,el=>el.innerText),/Plan expiry reminders/);
 assert.match(await page.$eval(main,el=>el.innerText),/Studio Pro/);
 console.log("PASS admin page shows delivery status and queue activity");
 const until=async fn=>{const start=Date.now();while(!fn()){if(Date.now()-start>15000)throw Error("Timed out waiting for fixture API");await delay(30);}};
 const clickButton=async text=>page.evaluate(text=>{const button=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===text);if(!button||button.disabled)throw Error("Button unavailable: "+text);button.click();},text);
 const setInput=async(selector,value)=>{
  await page.$eval(selector,(el,value)=>{const proto=el.tagName==="TEXTAREA"?HTMLTextAreaElement.prototype:HTMLInputElement.prototype;Object.getOwnPropertyDescriptor(proto,"value").set.call(el,value);el.dispatchEvent(new Event("input",{bubbles:true}));el.dispatchEvent(new Event("change",{bubbles:true}));},value);
 };
 await setInput('input[min="3"]',"5");
 await setInput('input[min="1"]',"7");
 await setInput('input[maxlength="180"]',"Reminder: {{product}}");
 await setInput('textarea[rows="7"]',"Hello {{customer_name}}, please renew.");
 await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==="Save changes"&&!b.disabled));
 await clickButton("Preview email");
 await page.waitForSelector('iframe[title="Rendered reminder email"]');
 assert.equal(calls.at(-1).path,"/admin/plan-expiry-reminders/preview");
 assert.equal(calls.at(-1).body.daysBefore,5);
 assert.equal(calls.at(-1).body.batchSize,7);
 assert.equal(calls.at(-1).body.subject,"Reminder: {{product}}");
 assert.match(await page.$eval('iframe[title="Rendered reminder email"]',el=>el.srcdoc),/Hello Alex/);
 console.log("PASS custom email preview uses unsaved template without sending");
 await clickButton("Save changes");
 await until(()=>calls.some(call=>call.method==="PATCH"&&call.body.daysBefore===5));
 await page.waitForFunction(()=>!document.querySelector('main[data-admin-resource="expiry-reminders"]').innerText.includes("Unsaved changes"));
 assert.equal(fixture.settings.subject,"Reminder: {{product}}");
 assert.equal(fixture.settings.daysBefore,5);
 assert.equal(fixture.settings.batchSize,7);
 await page.reload({waitUntil:"networkidle2"});
 assert.equal(await page.$eval('input[min="3"]',el=>el.value),"5");
 await page.$eval('button[aria-label="Enable automatic expiry reminders"]',el=>el.click());
 await page.waitForFunction(()=>[...document.querySelectorAll('button')].some(b=>b.textContent.trim()==="Save changes"&&!b.disabled));
 await clickButton("Save changes");
 await until(()=>fixture.settings.enabled===false);
 await page.waitForFunction(()=>!document.querySelector('main[data-admin-resource="expiry-reminders"]').innerText.includes("Unsaved changes"));
 assert.equal(fixture.settings.enabled,false);
 console.log("PASS settings save, survive reload, and pause delivery");
 fixture.counts.queued=500;
 await clickButton("Refresh queue");
 await page.waitForFunction(()=>document.querySelector('main[data-admin-resource="expiry-reminders"]').innerText.includes("500"));
 console.log("PASS queue status refreshes");
 await page.setViewport({width:390,height:844});
 const overflow=await page.evaluate(()=>document.documentElement.scrollWidth-window.innerWidth);
 assert.ok(overflow<=1,"mobile overflow: "+overflow);
 assert.deepEqual(errors,[]);
 console.log("PASS mobile layout and no uncaught browser errors");
})().catch(e=>{console.error(e.stack);console.error(log.slice(-5000));process.exitCode=1;}).finally(async()=>{
 if(browser)await browser.close();
 if(next&&next.exitCode===null){if(process.platform==="win32"){try{execFileSync("taskkill",["/pid",String(next.pid),"/t","/f"],{stdio:"ignore",windowsHide:true});}catch{}}else next.kill("SIGTERM");}
 server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
});
