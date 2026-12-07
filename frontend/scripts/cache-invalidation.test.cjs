const { test } = require('node:test');
const assert = require('node:assert/strict');
const { QueryClient, QueryObserver } = require('@tanstack/react-query');
const { cacheTarget, galleryCacheTargets, matchesCacheTarget, invalidateRelated, invalidateGallery, invalidateStoreOrders } = require('../lib/cache-invalidation.ts');
const makeClient = () => new QueryClient({defaultOptions:{queries:{staleTime:60000,gcTime:Infinity,retry:false}}});
const key = (...parts) => parts;

test('gallery writes invalidate list, affected galleries, image library, metadata, notifications and storage but not unrelated galleries', () => {
  const targets=galleryCacheTargets(['a','b','a'],{media:true,storage:true});
  for(const k of [key('collections'),key('collections','a'),key('collections','b','activity'),key('collection-images'),key('image-metadata','a','photo'),key('account-profile'),key('billing-capabilities'),key('dashboard-notifications'),key('client-gallery-dashboard-overview')]) assert.equal(matchesCacheTarget(k,targets),true,k.join('/'));
  for(const k of [key('collections','c'),key('collections','c','activity'),key('image-metadata','c','photo'),key('store-orders'),key('booking-overview')]) assert.equal(matchesCacheTarget(k,targets),false,k.join('/'));
});

test('successful writes refresh active queries only and stale inactive data without fetching it', async () => {
  const c=makeClient();let calls=0,otherCalls=0;
  c.setQueryData(['collections'],['old']); c.setQueryData(['collections','a'],{name:'old'});c.setQueryData(['collections','b'],{name:'untouched'});
  const observer=new QueryObserver(c,{queryKey:['collections'],queryFn:async()=>{calls++;return ['new']}});
  const other=new QueryObserver(c,{queryKey:['collections','b'],queryFn:async()=>{otherCalls++;return {name:'unexpected'}}});
  const unsubscribe=observer.subscribe(()=>{}), stopOther=other.subscribe(()=>{});
  try {await invalidateGallery(c,['a']);assert.deepEqual(c.getQueryData(['collections']),['new']);assert.equal(calls,1);assert.equal(otherCalls,0);assert.equal(c.getQueryState(['collections','a']).isInvalidated,true);assert.equal(c.getQueryState(['collections','b']).isInvalidated,false);}
  finally{unsubscribe();stopOther();c.clear();}
});

test('a slow pre-write GET cannot overwrite the post-write result', async () => {
  const c=makeClient();let resolveOld;let calls=0;
  const observer=new QueryObserver(c,{queryKey:['collections','a'],queryFn:()=>{calls++;return calls===1?new Promise(resolve=>{resolveOld=resolve}):Promise.resolve({name:'saved'})}});
  const unsubscribe=observer.subscribe(()=>{});
  try {assert.equal(calls,1);await invalidateRelated(c,[cacheTarget(['collections','a'],true),cacheTarget(['collections','a'],true)]);assert.equal(calls,2);resolveOld({name:'old'});await new Promise(resolve=>setImmediate(resolve));assert.deepEqual(c.getQueryData(['collections','a']),{name:'saved'});}
  finally{unsubscribe();c.clear();}
});

test('failed mutation does not invalidate successful cached data',async()=>{
  const c=makeClient();c.setQueryData(['collections','a'],{name:'old'});
  try{const mutation=c.getMutationCache().build(c,{mutationFn:async()=>{throw new Error('failed')},onSuccess:()=>invalidateGallery(c,['a'])});await assert.rejects(mutation.execute(undefined),/failed/);assert.equal(c.getQueryState(['collections','a']).isInvalidated,false);assert.deepEqual(c.getQueryData(['collections','a']),{name:'old'});}finally{c.clear();}
});

test('order changes stale global and collection-specific order data, dashboard and notifications',async()=>{
  const c=makeClient();const keys=[['store-orders'],['store-orders','a'],['store-customers'],['store-dashboard'],['dashboard-notifications'],['client-gallery-dashboard-overview'],['store-activity','a']];
  for(const k of [...keys,['collections','a']])c.setQueryData(k,[]);
  try{await invalidateStoreOrders(c);for(const k of keys)assert.equal(c.getQueryState(k).isInvalidated,true,k.join('/'));assert.equal(c.getQueryState(['collections','a']).isInvalidated,false);}finally{c.clear();}
});
