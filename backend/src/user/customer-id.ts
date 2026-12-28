import { randomUUID } from 'node:crypto';
import { setTimeout as sleep } from 'node:timers/promises';
import type { Model, Types } from 'mongoose';
import type { UserDocument } from './entities/user.entity';

type Counter = { _id: string; seq: number; backfillToken?: string; backfillUntil?: Date };
type Account = { _id: Types.ObjectId; customerId?: number | null; createdAt?: Date };
const counterKey = 'customer-id';
const leaseMs = 120_000;

function collections(users: Model<UserDocument>) {
  const db = users.db.db;
  if (!db) throw new Error('Database is not connected');
  return { counters: db.collection<Counter>('account_counters'), accounts: db.collection<Account>(users.collection.name) };
}

function duplicateKey(error: unknown) {
  return (error as {code?: number} | null)?.code === 11000;
}

/** The counter is never reduced or removed when an account is deleted. */
export async function allocateCustomerId(users: Model<UserDocument>): Promise<number> {
  const { counters } = collections(users);
  const next = async () => counters.findOneAndUpdate(
    { _id: counterKey }, { $inc: { seq: 1 } }, { upsert: true, returnDocument: 'after' },
  );
  let counter: Counter | null;
  try { counter = await next(); }
  catch (error) { if (!duplicateKey(error)) throw error; counter = await next(); }
  if (!counter || !Number.isSafeInteger(counter.seq) || counter.seq < 1) throw new Error('Invalid customer ID counter');
  return counter.seq;
}

/** Idempotent startup migration, serialized across API instances. */
export async function backfillCustomerIds(users: Model<UserDocument>): Promise<void> {
  const { counters, accounts } = collections(users);
  await accounts.createIndex({ customerId: 1 }, {
    name: 'customerId_unique', unique: true, partialFilterExpression: { customerId: { $type: 'number' } },
  });
  try { await counters.updateOne({ _id: counterKey }, { $max: { seq: 0 } }, { upsert: true }); }
  catch (error) { if (!duplicateKey(error)) throw error; }

  const token = randomUUID();
  // All API instances wait for the same migration before accepting signups.
  for (;;) {
    const now = new Date();
    const claimed = await counters.findOneAndUpdate(
      { _id: counterKey, $or: [{ backfillUntil: { $exists: false } }, { backfillUntil: { $lte: now } }] },
      { $set: { backfillToken: token, backfillUntil: new Date(now.getTime() + leaseMs) } },
      { returnDocument: 'after' },
    );
    if (claimed) break;
    await sleep(250);
  }

  try {
    const highest = await accounts.find({ customerId: { $gte: 1 } }).sort({ customerId: -1 }).limit(1).next();
    if (highest?.customerId != null) {
      await counters.updateOne({ _id: counterKey, backfillToken: token }, { $max: { seq: highest.customerId } });
    }
    const missing = accounts.find({ customerId: null }, { projection: { _id: 1 } }).sort({ createdAt: 1, _id: 1 });
    try {
      for await (const account of missing) {
        const lease = await counters.updateOne(
          { _id: counterKey, backfillToken: token },
          { $set: { backfillUntil: new Date(Date.now() + leaseMs) } },
        );
        if (!lease.matchedCount) throw new Error('Customer ID migration lease lost');
        const customerId = await allocateCustomerId(users);
        await accounts.updateOne({ _id: account._id, customerId: null }, { $set: { customerId } });
      }
    } finally { await missing.close(); }
  } finally {
    await counters.updateOne({ _id: counterKey, backfillToken: token }, { $unset: { backfillToken: '', backfillUntil: '' } });
  }
}
