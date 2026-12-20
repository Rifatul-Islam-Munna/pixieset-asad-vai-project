import { createHash, createHmac, randomBytes, scrypt, timingSafeEqual } from 'crypto';
import { promisify } from 'util';

const derive = promisify(scrypt);
const fallbackSecret = randomBytes(32);
export const HOMEPAGE_ACCESS_SECONDS = 12 * 60 * 60;
const HOMEPAGE_PIN_DIGITS = '[0-9]{4,10}';
export const HOMEPAGE_PIN_PATTERN = new RegExp('^' + HOMEPAGE_PIN_DIGITS + '$');
export const HOMEPAGE_PIN_OR_EMPTY_PATTERN = new RegExp('^(?:' + HOMEPAGE_PIN_DIGITS + ')?$');
export const HOMEPAGE_PIN_ERROR = 'PIN must contain 4 to 10 digits';

// Undefined preserves legacy password protection; empty explicitly makes the site public.
export function homepageCredential(pinHash: string | undefined, legacyHash?: string) {
  return pinHash === undefined ? { hash: legacyHash || '', kind: 'password' as const } : { hash: pinHash, kind: 'pin' as const };
}

export async function hashHomepagePin(pin: string): Promise<string> {
  if (typeof pin !== 'string' || !HOMEPAGE_PIN_PATTERN.test(pin)) throw new Error('Invalid PIN');
  const salt = randomBytes(16).toString('hex');
  const key = await derive(pin, salt, 32) as Buffer;
  return salt + ':' + key.toString('hex');
}

function equal(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  return left.length === right.length && timingSafeEqual(left, right);
}

export async function verifyHomepageCredential(credential: ReturnType<typeof homepageCredential>, userId: string, input: string) {
  if (!credential.hash || typeof input !== 'string' || !input || input.length > 100) return false;
  if (credential.kind === 'password') return equal(createHash('sha256').update(userId + ':' + input).digest('hex'), credential.hash);
  if (!HOMEPAGE_PIN_PATTERN.test(input)) return false;
  const [salt, expected] = credential.hash.split(':');
  if (!/^[a-f0-9]{32}$/.test(salt || '') || !/^[a-f0-9]{64}$/.test(expected || '')) return false;
  const key = await derive(input, salt, 32) as Buffer;
  return equal(key.toString('hex'), expected);
}

function signature(hash: string, scope: string, expires: number) {
  const secret = process.env.HOMEPAGE_ACCESS_SECRET || process.env.ACCESS_TOKEN || fallbackSecret;
  return createHmac('sha256', secret).update(JSON.stringify(['homepage-access:v1', scope, hash, expires])).digest('hex');
}

export function issueHomepageAccess(hash: string, scope: string, now = Date.now()) {
  const expires = now + HOMEPAGE_ACCESS_SECONDS * 1000;
  return expires + '.' + signature(hash, scope, expires);
}

export function verifyHomepageAccess(hash: string, scope: string, token?: string, now = Date.now()) {
  if (!hash || typeof token !== 'string' || !/^\d{13}\.[a-f0-9]{64}$/.test(token)) return false;
  const [rawExpires, mac] = token.split('.');
  const expires = Number(rawExpires);
  return expires > now && expires <= now + HOMEPAGE_ACCESS_SECONDS * 1000 && equal(mac, signature(hash, scope, expires));
}

/** Additional site-wide cap, independent of client-supplied IP headers. */
export class HomepageAttemptLimiter {
  private readonly buckets = new Map<string, { count: number; until: number }>();
  constructor(private readonly limit = 40, private readonly windowMs = 60_000, private readonly capacity = 10_000) {}
  allow(scope: string, now = Date.now()) {
    let bucket = this.buckets.get(scope);
    if (!bucket || bucket.until <= now) {
      if (this.buckets.size >= this.capacity) {
        for (const [key, entry] of this.buckets) if (entry.until <= now) this.buckets.delete(key);
        if (this.buckets.size >= this.capacity && !this.buckets.has(scope)) return false;
      }
      bucket = { count: 0, until: now + this.windowMs };
      this.buckets.set(scope, bucket);
    }
    if (bucket.count >= this.limit) return false;
    bucket.count++;
    return true;
  }
}
