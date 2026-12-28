// Isolated browser test against the real gallery route and a mock store API.
// Set CHECKOUT_BROWSER_MODULE to a local Puppeteer installation.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const http = require("node:http");
const path = require("node:path");
const { spawn, execFileSync } = require("node:child_process");
const { setTimeout: delay } = require("node:timers/promises");
const puppeteer = require(process.env.CHECKOUT_BROWSER_MODULE || "puppeteer");
const root = path.resolve(__dirname,"..");
const galleryId="507f1f77bcf86cd799439011", photoId="507f1f77bcf86cd799439012";
const catalogRequests=[];
let origin, next, browser, log="", failCatalog=false, slowCatalog=1000, completed=0, activeRequests=0;
const photo=()=>({_id:photoId,setId:"highlights",url:origin+"/fixture-photo.svg",thumbnailUrl:origin+"/fixture-thumb.svg",width:600,height:800,mediaType:"image",originalName:"photo.jpg"});
const collection=()=>({_id:galleryId,name:"Test gallery",slug:"event",images:[photo()],imagesPage:{total:1,limit:20,offset:0,hasMore:false},sets:[{id:"highlights",name:"Highlights"}],design:{cover:"Center",gridStyle:"Horizontal",navigationStyle:"Icon & Text"},settings:{store:{enabled:true,showBuyPhotoButton:true},general:{slideshow:false,socialSharing:false}},planCapabilities:{aiFaceSearch:false}});
const product=(id,name,category,type,price,extra={})=>({_id:id,slug:id,name,category,type,price,active:true,images:[origin+"/fixture-"+id+".svg"],...extra});
const products=()=>[
 product("print","Fine art prints","Prints","self-fulfilled",7,{variants:[{id:"small",label:"10 x 15",price:7,options:{}},{id:"large",label:"20 x 30",price:12,options:{}}]}),
 product("wall","Wall frame","Wall Art","self-fulfilled",25),
 product("gift","Photo gift","Gifts","self-fulfilled",15),
 product("digital","Digital file","Digital Downloads","digital-download",9),
];
const server=http.createServer(async(req,res)=>{
 const url=new URL(req.url,origin);
 const json=(data,status=200)=>{res.writeHead(status,{"Content-Type":"application/json"});res.end(JSON.stringify(data));};
 if(url.pathname.endsWith(".svg")){
  res.writeHead(200,{"Content-Type":"image/svg+xml","Cache-Control":"public, max-age=300"});
  res.end('<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800" viewBox="0 0 600 800"><rect width="600" height="800" fill="#d4c8b4"/><rect x="45" y="65" width="510" height="670" fill="#f5eee4"/><rect x="85" y="105" width="430" height="590" fill="#8b9f9c"/><circle cx="370" cy="250" r="83" fill="#f3dfab"/><path d="M85 695V490L230 340 360 520 515 375V695Z" fill="#586d60"/></svg>');return;
 }
 if(url.pathname.includes("/store/activity"))return json({data:{saved:true}});
 if(url.pathname.endsWith("/store")&&url.pathname.startsWith("/public/collections/")){
  catalogRequests.push(Object.fromEntries(url.searchParams));activeRequests++;
  await delay(slowCatalog);activeRequests--;completed++;
  if(failCatalog)return json({message:"Unavailable"},503);
  return json({data:{collection:{_id:galleryId,name:"Test gallery",images:[]},store:{enabled:true,currency:"EUR",allowBulkBuy:true},products:products(),shipping:[]}});
 }
 if(url.pathname.endsWith("/images"))return json({data:{items:[photo()],hasMore:false}});
 if(url.pathname.startsWith("/public/collections/"))return json({data:collection()});
 if(url.pathname.startsWith("/home-cms"))return json({data:{}});
 if(url.pathname.includes("browser-state"))return json({data:{entries:[],authenticated:false}});
 return json({data:[]});
});
const listen=server=>new Promise(resolve=>server.listen(0,"127.0.0.1",()=>resolve(server.address().port)));
(async()=>{
 origin="http://127.0.0.1:"+await listen(server);
 const probe=http.createServer(),port=await listen(probe);await new Promise(resolve=>probe.close(resolve));
 const app="http://127.0.0.1:"+port;
 next=spawn(process.execPath,[require.resolve("next/dist/bin/next"),"dev","--hostname","127.0.0.1","--port",String(port)],{
  cwd:root,windowsHide:true,env:{...process.env,BASE_URL:origin,NEXT_PUBLIC_BASE_URL:origin,ROOT_DOMAIN:"store.invalid",NEXT_PUBLIC_ROOT_DOMAIN:"store.invalid",NEXT_TELEMETRY_DISABLED:"1"},stdio:["ignore","pipe","pipe"]});
 for(const stream of [next.stdout,next.stderr])stream.on("data",chunk=>log=(log+chunk).slice(-16000));
 const start=Date.now();
 while(true){try{if((await fetch(app+"/icon.svg",{signal:AbortSignal.timeout(2000)})).ok)break;}catch{}if(next.exitCode!==null||Date.now()-start>120000)throw Error("Next startup failed");await delay(300);}
 const chrome="C:/Program Files/Google/Chrome/Application/chrome.exe";
 browser=await puppeteer.launch({headless:true,...(fs.existsSync(chrome)?{executablePath:chrome}:{})});
 const page=await browser.newPage();page.setDefaultTimeout(15000);page.setDefaultNavigationTimeout(120000);
 const errors=[];page.on("pageerror",e=>errors.push(e.message));
 await page.setViewport({width:1440,height:900});
 const visit=async()=>{
  const r=await page.goto(app+"/collection/fixture-studio/event",{waitUntil:"domcontentloaded"});
  assert.equal(r.status(),200,log.slice(-2500));
  await page.waitForSelector("#photo-"+photoId+" button");
  await page.evaluate(()=>[...document.querySelectorAll("button")].find(b=>b.textContent.trim()==="Reject optional")?.click());
 };
 const until=async(fn)=>{const start=Date.now();while(!fn()){if(Date.now()-start>15000)throw Error("Timed out waiting for catalog");await delay(25);}};
 const open=async()=>{
  await page.evaluate(id=>document.querySelector("#photo-"+id+" button").click(),photoId);
  await page.waitForSelector('[data-photo-viewer] button[aria-label="Print order"]');
  await page.$eval('[data-photo-viewer] button[aria-label="Print order"]',el=>el.click());
  await page.waitForSelector("[data-buy-photo-dialog]");
 };
 const close=async()=>{await page.$eval("[data-buy-photo-close]",el=>el.click());await page.waitForSelector("[data-buy-photo-dialog]",{hidden:true});};
 const openAgain=async()=>{await page.$eval('[data-photo-viewer] button[aria-label="Print order"]',el=>el.click());await page.waitForSelector("[data-buy-photo-dialog]");};
 await visit();await until(()=>completed===1);
 assert.equal(catalogRequests.length,1);assert.equal(catalogRequests[0].siteSlug,"fixture-studio");assert.equal(catalogRequests[0].catalogOnly,"1");assert.equal(catalogRequests[0].prefetch,"1");
 console.log("PASS gallery preloads catalog before opening the order dialog");
 const t=Date.now();await open();await page.waitForSelector('[data-buy-photo-product="print"]');
 console.log("PASS prefetched product card visible in "+(Date.now()-t)+" ms including photo viewer opening");
 assert.equal(await page.$('[aria-label="Loading products"]'),null);
 const card=await page.$eval('[data-buy-photo-product="print"]',el=>el.textContent);
 assert.match(card,/Fine art prints/);assert.match(card,/7[.,]00/);
 assert.equal(await page.$eval("[data-buy-photo-dialog]",el=>el.textContent.includes("10 x 15")),false);
 await page.waitForFunction(()=>document.querySelector('[data-buy-photo-product="print"] img')?.naturalWidth>0);
 for(const [category,id] of [["Wall Art","wall"],["Gifts","gift"],["Digital","digital"],["Prints","print"]]){
  await page.evaluate(label=>[...document.querySelectorAll('[aria-label="Product categories"] button')].find(b=>b.textContent.trim()===label).click(),category);
  await page.waitForSelector('[data-buy-photo-product="'+id+'"]');
 }
 assert.equal(catalogRequests.length,1);
 await close();await openAgain();await page.waitForSelector('[data-buy-photo-product="print"]');
 assert.equal(catalogRequests.length,1);assert.equal(await page.$('[aria-label="Loading products"]'),null);
 console.log("PASS category switching and reopening use the same catalog without loading again");
 if(process.env.GALLERY_STORE_SCREENSHOT)await page.screenshot({path:process.env.GALLERY_STORE_SCREENSHOT});
 await page.$eval('[data-buy-photo-product="print"]',el=>el.click());
 await page.waitForFunction(()=>[...document.querySelectorAll('h2')].some(e=>e.textContent==="Fine art prints"));
 assert.match(await page.evaluate(()=>document.body.innerText),/10 x 15/);
 console.log("PASS print card opens existing size and variant builder");
 await page.reload({waitUntil:"domcontentloaded"});await until(()=>completed>=2);
 await page.setViewport({width:390,height:844});await open();await page.waitForSelector('[data-buy-photo-product="print"]');
 const layout=await page.$eval("[data-buy-photo-dialog]",el=>({width:el.scrollWidth,viewport:window.innerWidth,box:el.getBoundingClientRect().width}));
 assert.ok(layout.width<=layout.viewport+1,JSON.stringify(layout));await close();
 console.log("PASS mobile layout fits viewport");
 assert.deepEqual(errors,[]);
 console.log("PASS no uncaught browser errors");
})().catch(e=>{console.error(e.stack);console.error(log.slice(-5000));process.exitCode=1;}).finally(async()=>{
 if(browser)await browser.close();
 if(next&&next.exitCode===null){if(process.platform==="win32"){try{execFileSync("taskkill",["/pid",String(next.pid),"/t","/f"],{stdio:"ignore",windowsHide:true});}catch{}}else next.kill("SIGTERM");}
 server.closeAllConnections();await new Promise(resolve=>server.close(resolve));
});
