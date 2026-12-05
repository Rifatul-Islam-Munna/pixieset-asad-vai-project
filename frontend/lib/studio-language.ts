import catalog from "./studio-greek.json";

export const studioGreek: Record<string,string> = catalog;
export function translationKey(text:string){return text.trim().replace(/\s+/g," ");}
export function studioTranslationRows(overrides: Array<{key:string;value:string}>) {
  const map=new Map(overrides.map(entry=>[entry.key,entry.value]));
  return [...new Set([...Object.keys(studioGreek),...map.keys()])].sort((a,b)=>a.localeCompare(b,"en")).map(key=>({
    key, defaultGreek: Object.hasOwn(studioGreek,key)?studioGreek[key]:"", override: map.get(key)
  }));
}

export function translateStudioText(language:"en"|"el",overrides:ReadonlyMap<string,string>,value:string|number|null|undefined,params?:readonly (string|number)[]) {
  const raw=String(value??"");
  let result=raw;
  if(language==="el"&&raw.trim()){
    const key=translationKey(raw);
    const translated=overrides.get(key)??(Object.hasOwn(studioGreek,key)?studioGreek[key]:undefined);
    if(translated!==undefined)result=(raw.match(/^\s*/)?.[0]||"")+translated+(raw.match(/\s*$/)?.[0]||"");
  }
  return params?result.replace(/\{(\d+)\}/g,(match,i)=>params[Number(i)]===undefined?match:String(params[Number(i)])):result;
}
