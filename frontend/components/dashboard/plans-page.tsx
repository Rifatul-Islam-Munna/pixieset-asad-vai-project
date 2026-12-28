"use client";

import { useEffect, useMemo, useState, useSyncExternalStore, useTransition } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, ArrowUpRight, BriefcaseBusiness, Check, Images, Loader2, Search } from "lucide-react";
import { checkoutPlan, getPublicPaymentMethods, type StudioOffer, type BillingPaymentMethods } from "@/actions/billing";
import type { AdminPlan, AdminFreePlanSetting } from "@/actions/admin";
import { cn } from "@/lib/utils";
import { planCheckoutHref } from "@/lib/plan-checkout";

import { planAmount, studioOfferAmount } from "@/lib/studio-offer";

type Product = "client-gallery" | "studio-manager";
type ComparisonRow = {label:string;value:(plan:AdminPlan)=>string|boolean};
const formatMoney=(n:number)=>n.toLocaleString("en-IE",{maximumFractionDigits:2});
const subscribeToHydration = () => () => {};
const limit=(n?:number)=>Number(n??0)===0?"Unlimited":Number(n).toLocaleString("en-IE");
const studioRows:ComparisonRow[]=[
  {label:"Contacts",value:p=>limit(p.studioContactLimit)},
  {label:"Projects",value:p=>limit(p.studioProjectLimit)},
  {label:"Products / session types",value:p=>limit(p.studioProductLimit)},
  {label:"Questionnaires",value:p=>limit(p.studioQuestionnaireLimit)},
  {label:"Quotes",value:p=>limit(p.studioQuoteLimit)},
  {label:"Emails per month",value:p=>Number(p.studioMonthlyEmails??0).toLocaleString("en-IE")},
];
const galleryRows:ComparisonRow[]=[
  {label:"Photo storage",value:p=>formatMoney(p.storageGb)+" GB"},
  {label:"Galleries",value:p=>limit(p.galleryLimit)},
  {label:"Monthly emails",value:p=>Number(p.monthlyEmails??0).toLocaleString("en-IE")},
  {label:"AI metadata images",value:p=>p.features?.aiImageMetadata?limit(p.aiImageMetadataLimit)+" / month":"Not included"},
  {label:"Video uploads",value:p=>Number(p.videoMinutes??0)>0?formatMoney(p.videoMinutes??0)+" min · "+(p.videoQuality==="4k"?"4K":"HD"):"Not included"},
  {label:"PIN set",value:p=>Boolean(p.features?.pinSet)},
  {label:"Download limit",value:p=>Boolean(p.features?.downloadLimit)},
  {label:"Store",value:p=>Boolean(p.features?.store)},
  {label:"Marketing email",value:p=>Boolean(p.features?.marketingEmails)},
];
const products=[{key:"client-gallery",label:"Client Gallery",icon:Images},{key:"studio-manager",label:"Studio Manager",icon:BriefcaseBusiness}] as const;
function freeStudio(free:AdminFreePlanSetting):AdminPlan{
  return {_id:"studio-free",name:"Free",productType:"studio-manager",storageGb:0,monthlyEmails:0,priceMonthly:0,active:true,sortOrder:-1,studioContactLimit:free.studioContactLimit,studioProjectLimit:free.studioProjectLimit,studioProductLimit:free.studioProductLimit,studioQuestionnaireLimit:free.studioQuestionnaireLimit,studioQuoteLimit:free.studioQuoteLimit,studioMonthlyEmails:free.studioMonthlyEmails};
}

type PlansPageProps = {
  plans: AdminPlan[];
  freePlan?: AdminFreePlanSetting | null;
  offer?: StudioOffer | null;
  loadError?: string;
  fixedProduct?: Product;
  initialInterval?: "month" | "year";
  initialProvider?: "stripe" | "paypal";
  initialMethods?: BillingPaymentMethods;
};

export function PlansPage({plans,freePlan,offer,loadError="",fixedProduct,initialInterval="month",initialProvider="stripe",initialMethods}:PlansPageProps){
  const router=useRouter();
  const hydrated=useSyncExternalStore(subscribeToHydration,()=>true,()=>false);
  const [selectedProduct,setProduct]=useState<Product>("client-gallery");
  const product=fixedProduct??selectedProduct;
  const dedicated=fixedProduct==="studio-manager";
  const [interval,setInterval]=useState<"month"|"year">(initialInterval);
  const [query,setQuery]=useState("");
  const [provider,setProvider]=useState<"stripe"|"paypal">(initialMethods?.paypal&&(!initialMethods.stripe||initialProvider==="paypal")?"paypal":"stripe");
  const [methods,setMethods]=useState<BillingPaymentMethods>(initialMethods??{stripe:false,paypal:false});
  const [pending,startTransition]=useTransition();
  const [pendingId,setPendingId]=useState("");
  const [error,setError]=useState("");
  useEffect(()=>{
    if(fixedProduct&&initialMethods)return;
    const params=new URLSearchParams(window.location.search);
    if(!fixedProduct&&params.get("product")==="studio-manager"){
      // Read the initial tab from the URL without requiring a server-side searchParams boundary.
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setProduct("studio-manager");
    }
    // eslint-disable-next-line react-hooks/set-state-in-effect
    if(params.get("interval")==="year")setInterval("year");
    void getPublicPaymentMethods().then(m=>{setMethods(m);if(m.paypal&&(!m.stripe||params.get("provider")==="paypal"))setProvider("paypal");});
  },[fixedProduct,initialMethods]);
  const filtered=useMemo(()=>{
    const selected=plans.filter(p=>p.active&&(p.productType??"client-gallery")===product);
    if(product==="studio-manager"&&freePlan&&!selected.some(p=>Number(p.priceMonthly??0)===0&&!p.yearlyEnabled))selected.push(freeStudio(freePlan));
    if(product==="client-gallery"&&freePlan&&!selected.some(p=>Number(p.priceMonthly??0)===0))selected.push({_id:'gallery-free',name:'Free',productType:'client-gallery',storageGb:freePlan.storageGb,galleryLimit:10,subdomainLimit:freePlan.subdomainLimit,monthlyEmails:freePlan.monthlyEmails,priceMonthly:0,active:true,sortOrder:-1,features:{marketingEmails:freePlan.monthlyEmails>0}});
    return selected.filter(p=>p.name.toLowerCase().includes(query.trim().toLowerCase())).sort((a,b)=>(a.sortOrder??0)-(b.sortOrder??0));
  },[plans,freePlan,product,query]);
  const rows=product==="studio-manager"?studioRows:galleryRows;
  const isFree=(p:AdminPlan)=>Number(p.priceMonthly??0)===0&&!p.yearlyEnabled;
  const available=(p:AdminPlan)=>included(p)||isFree(p)||interval==="month"||Boolean(p.yearlyEnabled&&Number(p.priceYearly??0)>0);
  const price=(p:AdminPlan)=>isFree(p)?0:planAmount(p,interval,offer)/(interval==="year"?12:1);
  const included=(p:AdminPlan)=>p.productType==="studio-manager"&&offer?.studioPlanId===p._id&&offer.discountPercent===100;
  const offerCard=(p:AdminPlan)=>{
    const target=plans.find(item=>item.active&&item.productType==="studio-manager"&&item._id===p.studioOfferPlanId);
    const percent=Number(p.studioDiscountPercent??0);
    if(!target||!percent)return null;
    const yearly=interval==="year"&&target.yearlyEnabled;
    const original=Number(yearly?target.priceYearly:target.priceMonthly);
    return <div className="mt-4 border border-emerald-200 bg-emerald-50 p-3 text-emerald-900"><p className="text-[11px] font-bold uppercase tracking-wide">{percent===100?"Included free":percent+"% off Studio Manager"}</p><p className="mt-1 text-sm font-semibold">{target.name}</p><p className="mt-1 text-sm"><span className="mr-2 text-emerald-700 line-through">&#8364;{formatMoney(original)}</span><strong>&#8364;{formatMoney(studioOfferAmount(original,percent))}</strong> / {yearly?"year":"month"}</p><p className="mt-1 text-[11px]">With this active Gallery plan{percent===100?" - automatic access":""}</p></div>;
  };
  const buy=(plan:AdminPlan)=>{
    if(!hydrated)return;
    setPendingId(plan._id);setError("");
    if(plan._id==="studio-free"||plan._id==="gallery-free"){window.location.href=plan._id==='studio-free'?'/dashboard/studio-management/subscription':'/dashboard/client-gallery/storage';return;}
    if(included(plan)){router.push("/dashboard/studio-management/subscription");return;}
    if(!isFree(plan)){router.push(planCheckoutHref(plan._id,interval,provider,dedicated?"studio-pricing":window.location.pathname==="/pricing"?"pricing":"plans"));return;}
    startTransition(async()=>{
      try{
        const result=await checkoutPlan(plan._id,"month",provider,product,undefined,0);
        if(result.checkoutUrl)window.location.href=result.checkoutUrl;
        else if(result.activated)window.location.href=product==="studio-manager"?"/dashboard/studio-management/subscription":"/dashboard/client-gallery/storage";
        else setError("Checkout URL missing.");
      }catch(err){setError(err instanceof Error?err.message:"Checkout failed.");}
    });
  };
  const renderValue=(value:string|boolean)=>typeof value==="boolean"?(value?<Check className="mx-auto size-4 text-[#6337d8]" aria-label="Included"/>:<span className="text-[#aaa]">—</span>):value;
  const planHeader=(p:AdminPlan)=><>
    <div className="h-5 text-xs font-semibold uppercase tracking-[.12em] text-[#6337d8]">{p.recommended?"Recommended":""}</div>
    <h2 className="mt-3 text-xl font-medium">{p.name}</h2>
    <p className="mt-5 flex items-baseline gap-1">{available(p)?<><span className="text-4xl font-semibold tracking-tight">€{formatMoney(price(p))}</span><span className="text-sm text-[#777]">/mo</span></>:<span className="text-sm font-medium">Not available yearly</span>}</p>
    <p className="mt-3 min-h-8 text-xs text-[#777]">{included(p)?"Included with your Gallery subscription":isFree(p)?"No payment required":interval==="year"&&available(p)?"€"+formatMoney(planAmount(p,"year",offer))+" for 365 days":interval==="month"?"30-day access":"Choose monthly billing"}</p>
    <button type="button" disabled={!hydrated||pending||!available(p)||(!isFree(p)&&!included(p)&&!methods.stripe&&!methods.paypal)} onClick={()=>buy(p)} className="mt-6 flex h-11 w-full items-center justify-center gap-2 bg-[#6337d8] px-3 text-sm font-semibold text-white transition hover:bg-[#532ac2] disabled:cursor-not-allowed disabled:opacity-50">{pending&&pendingId===p._id?<Loader2 className="size-4 animate-spin"/>:included(p)?"Open Studio Manager":isFree(p)?"Start Free":"Choose Plan"}</button>
    {offerCard(p)}
    {p.productType==="studio-manager"&&offer?.studioPlanId===p._id&&<div className="mt-4 border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900"><strong>{offer.discountPercent===100?"Included with your Gallery plan":offer.discountPercent+"% Gallery discount applied"}</strong><p className="mt-1 text-xs">{offer.galleryPlanName}{offer.discountPercent<100&&<span className="block mt-1">Regular price: <s>{new Intl.NumberFormat("en-IE",{style:"currency",currency:"EUR"}).format(Number(interval==="year"?p.priceYearly:p.priceMonthly))}</s> / {interval==="year"?"year":"month"}</span>}</p></div>}
  </>;
  return <main className="min-h-screen bg-white px-4 py-8 text-[#222] sm:px-8">
    <div className="mx-auto max-w-[1500px]">
      <Link href={dedicated?"/pricing":"/"} className="inline-flex items-center gap-2 text-sm text-[#666] hover:text-black"><ArrowLeft className="size-4"/> {dedicated?"All pricing plans":"Back"}</Link>
      {dedicated?<header className="mx-auto max-w-3xl py-10 text-center sm:py-14">
        <span className="mx-auto grid size-12 place-items-center rounded-full bg-[#e3f6e8] text-[#159547]"><BriefcaseBusiness className="size-6" aria-hidden="true"/></span>
        <p className="mt-5 text-xs font-bold uppercase tracking-[.18em] text-[#6337d8]">Studio Manager</p>
        <h1 className="mt-3 text-3xl font-semibold tracking-tight sm:text-5xl">Studio Manager pricing</h1>
        <p className="mx-auto mt-4 max-w-xl text-sm leading-6 text-[#777] sm:text-base">Manage your photography business with the right plan for contacts, projects, session types, quotes and questionnaires.</p>
        <p className="mt-3 text-xs text-[#777]">Choose monthly or yearly access. No automatic renewal.</p>
      </header>:<header className="py-8 text-center"><h1 className="text-3xl font-semibold tracking-tight sm:text-4xl">Choose your plan</h1><p className="mt-3 text-sm text-[#777]">Choose Client Gallery, Studio Manager, or both. Each product has its own plan.</p></header>}
      {!fixedProduct&&<div role="tablist" aria-label="Products" className="mx-auto flex w-fit max-w-full border-b border-[#e9e6ed]">
        {products.map(({key,label,icon:Icon})=><button role="tab" aria-selected={product===key} key={key} onClick={()=>{setProduct(key);setQuery("");setError("");}} className={cn("flex items-center gap-2 border-b-2 px-5 py-4 text-sm font-semibold transition sm:px-10 sm:text-base",product===key?"border-[#6337d8] text-[#222]":"border-transparent text-[#85818b] hover:text-[#6337d8]")}><span className={cn("grid size-8 shrink-0 place-items-center rounded-full",key==="client-gallery"?"bg-[#e2f5f4] text-[#008b88]":"bg-[#e3f6e8] text-[#159547]")}><Icon className="size-4"/></span>{label}</button>)}
      </div>}
      {!fixedProduct&&<div className="mt-4 text-center"><Link href="/pricing/studio-manager" className="inline-flex items-center gap-1.5 text-sm font-semibold text-[#6337d8] hover:underline">View Studio Manager pricing <ArrowUpRight className="size-4" aria-hidden="true"/></Link></div>}
      {dedicated&&offer&&plans.some(p=>p.active&&p._id===offer.studioPlanId)&&<div className="mb-6 flex flex-wrap items-center justify-between gap-3 border border-emerald-200 bg-emerald-50 px-5 py-4 text-emerald-900"><div><p className="text-xs font-semibold uppercase tracking-wide">Your Client Gallery benefit</p><p className="mt-1 font-semibold">{offer.studioPlanName} {offer.discountPercent===100?"included free":offer.discountPercent+"% off"}</p><p className="mt-1 text-sm">Available with your active {offer.galleryPlanName} plan.</p></div><span className="text-xs font-medium">{offer.discountPercent===100?"No payment needed":"Automatically applied at checkout"}</span></div>}
      <div className="my-7 flex flex-wrap items-center justify-between gap-4">
        <div className="inline-flex border border-[#e5e0ed] p-1">{(["month","year"] as const).map(value=><button key={value} onClick={()=>setInterval(value)} className={cn("px-5 py-2 text-sm font-medium",interval===value?"bg-[#6337d8] text-white":"text-[#666] hover:bg-[#f7f5fa]")}>{value==="month"?"Monthly":"Yearly"}</button>)}</div>
        <div className="flex flex-wrap items-center gap-3">
          {(methods.stripe||methods.paypal)&&<select aria-label="Payment method" value={provider} onChange={e=>setProvider(e.target.value as "stripe"|"paypal")} className="h-10 border border-[#e5e0ed] px-3 text-sm">{methods.stripe&&<option value="stripe">Stripe</option>}{methods.paypal&&<option value="paypal">PayPal</option>}</select>}
          <label className="flex h-10 items-center gap-2 border border-[#e5e0ed] px-3"><Search className="size-4 text-[#888]"/><input aria-label="Search plans" value={query} onChange={e=>setQuery(e.target.value)} placeholder="Search plans" className="w-32 bg-transparent text-sm outline-none"/></label>
        </div>
      </div>
      {(loadError||error)&&<p role="alert" className="mb-5 border-l-2 border-red-500 bg-red-50 p-3 text-sm text-red-700">{error||loadError}</p>}
      {filtered.length===0?<div className="border p-8 text-center text-sm text-[#777]">No plans are currently available for this product.</div>:<>
        <div className="grid gap-4 md:hidden">{filtered.map(p=><article key={p._id} className={cn("border p-5",p.recommended?"border-[#d9cffa] bg-[#faf8ff]":"border-[#e9e6ed]")}>{planHeader(p)}<dl className="mt-5 divide-y border-t">{rows.map(row=><div key={row.label} className="flex items-center justify-between gap-4 py-3 text-sm"><dt className="text-[#666]">{row.label}</dt><dd className="font-medium">{renderValue(row.value(p))}</dd></div>)}</dl></article>)}</div>
        <div className="hidden overflow-x-auto md:block"><div className="grid border-l border-t border-[#e9e6ed]" style={{gridTemplateColumns:"200px repeat("+filtered.length+",minmax(185px,1fr))",minWidth:200+filtered.length*185}}>
          <div className="border-b border-r border-[#e9e6ed]"/>
          {filtered.map(p=><article key={p._id} className={cn("border-b border-r border-[#e9e6ed] p-5",p.recommended&&"bg-[#f7f3ff]")}>{planHeader(p)}</article>)}
          <div className="flex min-h-16 items-center border-b border-r border-[#e9e6ed] p-4 font-semibold">{product==="studio-manager"?"Studio Manager":"Client Gallery"}</div>
          {filtered.map(p=><div key={p._id} className={cn("border-b border-r border-[#e9e6ed]",p.recommended&&"bg-[#f7f3ff]")}/>)}
          {rows.flatMap(row=>[<div key={row.label} className="flex min-h-16 items-center border-b border-r border-[#e9e6ed] px-4 text-sm">{row.label}</div>,...filtered.map(p=><div key={row.label+p._id} className={cn("flex min-h-16 items-center justify-center border-b border-r border-[#e9e6ed] px-3 text-center text-sm font-medium",p.recommended&&"bg-[#f7f3ff]")}>{renderValue(row.value(p))}</div>)])}
        </div></div>
      </>}
      {dedicated&&<footer className="mt-10 flex flex-col gap-3 border-t border-[#e9e6ed] py-6 text-sm sm:flex-row sm:items-center sm:justify-between"><div><p className="font-semibold">Already have a Client Gallery plan?</p><p className="mt-1 text-[#777]">Eligible Studio Manager offers are automatically applied when you sign in.</p></div><Link href="/pricing" className="inline-flex shrink-0 items-center gap-1 text-[#6337d8] font-semibold hover:underline">Compare Client Gallery plans <ArrowUpRight className="size-4" aria-hidden="true"/></Link></footer>}
    </div>
  </main>;
}
