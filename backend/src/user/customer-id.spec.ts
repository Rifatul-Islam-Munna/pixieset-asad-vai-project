import { allocateCustomerId, backfillCustomerIds } from './customer-id';
import { UserSchema } from './entities/user.entity';

type Row = { _id: string; customerId?: number | null; createdAt: number };
function fixture(rows: Row[] = [], initialSeq = 0) {
  const counter: {seq:number; backfillToken?:string; backfillUntil?:Date} = {seq:initialSeq};
  const counters = {
    findOneAndUpdate: jest.fn(async (filter, update) => {
      if (update.$inc) { counter.seq += update.$inc.seq; return {...counter}; }
      if (counter.backfillUntil && counter.backfillUntil > new Date()) return null;
      Object.assign(counter, update.$set);
      return {...counter};
    }),
    updateOne: jest.fn(async (filter, update) => {
      if (filter.backfillToken && filter.backfillToken !== counter.backfillToken) return {matchedCount:0};
      if (update.$max) counter.seq = Math.max(counter.seq, update.$max.seq);
      if (update.$set) Object.assign(counter, update.$set);
      if (update.$unset) { delete counter.backfillToken; delete counter.backfillUntil; }
      return {matchedCount:1};
    }),
  };
  const accounts = {
    createIndex: jest.fn(async () => 'customerId_unique'),
    find: jest.fn((filter) => {
      const selected = rows.filter(r => filter.customerId === null ? r.customerId == null : (r.customerId ?? 0) >= 1);
      const cursor = {
        sort: jest.fn((sort) => {
          selected.sort((a,b) => sort.customerId ? (b.customerId ?? 0)-(a.customerId ?? 0) : a.createdAt-b.createdAt || a._id.localeCompare(b._id));
          return cursor;
        }),
        limit: jest.fn(() => cursor),
        next: jest.fn(async () => selected[0] ?? null),
        close: jest.fn(async () => {}),
        async *[Symbol.asyncIterator]() { yield* selected; },
      };
      return cursor;
    }),
    updateOne: jest.fn(async (filter, update) => {
      const row = rows.find(r=>r._id === filter._id && r.customerId == null);
      if (!row) return {matchedCount:0};
      if (rows.some(r=>r.customerId === update.$set.customerId)) throw new Error('Duplicate ID');
      Object.assign(row, update.$set);
      return {matchedCount:1};
    }),
  };
  const model = {collection:{name:'users'},db:{db:{collection:(name:string)=>name==='account_counters'?counters:accounts}}} as any;
  return {model,rows,counter,accounts,counters};
}

describe('permanent numeric customer IDs',()=>{
  it('assigns existing accounts oldest first and is idempotent',async()=>{
    const {model,rows,counter}=fixture([{_id:'c',createdAt:30},{_id:'a',createdAt:10},{_id:'b',createdAt:10}]);
    await backfillCustomerIds(model);
    expect(rows.map(r=>r.customerId)).toEqual([3,1,2]);
    await backfillCustomerIds(model);
    expect(rows.map(r=>r.customerId)).toEqual([3,1,2]);
    expect(counter.seq).toBe(3);
    expect(await allocateCustomerId(model)).toBe(4);
  });
  it('preserves existing IDs and advances a missing or outdated counter',async()=>{
    const {model,rows}=fixture([{_id:'old',createdAt:1,customerId:40},{_id:'new',createdAt:2,customerId:null}],5);
    await backfillCustomerIds(model);
    expect(rows.map(r=>r.customerId)).toEqual([40,41]);
    expect(await allocateCustomerId(model)).toBe(42);
  });
  it('never reuses a removed account number',async()=>{
    const {model,rows}=fixture([{_id:'old',createdAt:1},{_id:'new',createdAt:2}]);
    await backfillCustomerIds(model);
    rows.pop();
    await backfillCustomerIds(model);
    expect(await allocateCustomerId(model)).toBe(3);
  });
  it('uses one atomic increment per allocation even for concurrent signups',async()=>{
    const {model,counters}=fixture();
    expect(await Promise.all(Array.from({length:50},()=>allocateCustomerId(model)))).toEqual(Array.from({length:50},(_,i)=>i+1));
    expect(counters.findOneAndUpdate).toHaveBeenCalledWith({_id:'customer-id'},{$inc:{seq:1}},{upsert:true,returnDocument:'after'});
  });
  it('serializes simultaneous migration attempts without assigning IDs twice',async()=>{
    const {model,rows,counter}=fixture([{_id:'a',createdAt:1},{_id:'b',createdAt:2}]);
    await Promise.all([backfillCustomerIds(model),backfillCustomerIds(model)]);
    expect(rows.map(r=>r.customerId)).toEqual([1,2]);
    expect(counter.seq).toBe(2);
  });
  it('declares a unique partial index and immutable numeric field',()=>{
    expect(UserSchema.path('customerId').options.immutable).toBe(true);
    expect(UserSchema.indexes()).toEqual(expect.arrayContaining([[{customerId:1},expect.objectContaining({unique:true,partialFilterExpression:{customerId:{$type:'number'}}})]]));
  });
});
