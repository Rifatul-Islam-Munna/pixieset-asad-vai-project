import { BadRequestException, ConflictException, Injectable, UnauthorizedException } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { createHash } from 'node:crypto';
import { Model } from 'mongoose';
import { BrowserState, BrowserStateEntry } from './browser-state.entity';

const DAY = 86_400_000;
const MAX_PUBLIC_VALUE_BYTES = 600_000;
const MAX_PRIVATE_VALUE_BYTES = 4_000_000;
const MAX_SESSION_BYTES = 6_000_000;
const MAX_ENTRIES = 160;

export function browserStatePolicy(key: string) {
  if (key.length > 240 || /[\x00-\x1f]/.test(key)) return null;
  if (/^gallerista:studio-document-preview:[a-f0-9]{32}$/.test(key) || key === 'gallerista:studio-document-preview-updated') return { private: true, ttl: 5 * 60_000 };
  if (['gallerista-mail-preview', 'gallerista-favorite-download'].includes(key)) return { private: true, ttl: 30 * 60_000 };
  if (key === 'dashboard-notification-read-ids') return { private: true, ttl: 30 * DAY };
  if (['gallerista-cookie-preferences', 'home_selected_language', 'pixieset-download-email', 'pixieset-favorite-email', 'gallery-marketing-email'].includes(key)) return { private: false, ttl: 30 * DAY };
  if (/^(pixieset-store-cart|pixieset-public-favorites|pixieset-print-shop-submission|mobile-gallery-favorites):[^\s]+$/.test(key)) return { private: false, ttl: 30 * DAY };
  if (/^pixieset-store-pending:[^\s]+$/.test(key)) return { private: false, ttl: 7 * DAY };
  if (/^(collection-access-pin|collection-access-email|collection-private-photos|gallery-logo-reveal):[^\s]+$/.test(key)) return { private: false, ttl: DAY };
  return null;
}

type Change = { area: 'local' | 'session'; key: string; value: string | null };

@Injectable()
export class BrowserStateService {
  constructor(@InjectModel(BrowserState.name) private readonly states: Model<BrowserState>) {}

  identity(token: string, origin: string) {
    if (!/^[a-f0-9]{64}$/.test(token ?? '')) throw new UnauthorizedException('Missing browser session.');
    let url: URL;
    try { url = new URL(origin); } catch { throw new BadRequestException('Invalid browser origin.'); }
    if (!['http:', 'https:'].includes(url.protocol) || url.origin !== origin || url.username || url.password) throw new BadRequestException('Invalid browser origin.');
    return createHash('sha256').update(origin + '\n' + token).digest('hex');
  }

  async read(id: string, userId = '', key?: string, area?: string) {
    const state = await this.states.findById(id).lean().exec();
    const now = Date.now();
    return {
      authenticated: Boolean(userId),
      account: userId || null,
      entries: (state?.entries ?? []).filter((entry) => {
        const policy = browserStatePolicy(entry.key);
        return policy && new Date(entry.expiresAt).getTime() > now
          && (policy.private ? Boolean(userId) && entry.userId === userId : entry.userId === '')
          && (!key || entry.key === key) && (!area || entry.area === area);
      }).map(({ area, key, value, expiresAt }) => ({ area, key, value, expiresAt })),
    };
  }

  async write(id: string, input: unknown, userId = '') {
    if (!Array.isArray(input) || input.length < 1 || input.length > 40) throw new BadRequestException('Invalid browser state changes.');
    const changes: Change[] = input.map((change: unknown) => {
      if (!change || typeof change !== 'object') throw new BadRequestException('Invalid browser state change.');
      const { area, key, value } = change as Change;
      const policy = typeof key === 'string' ? browserStatePolicy(key) : null;
      if (!policy || !['local', 'session'].includes(area) || (value !== null && typeof value !== 'string')) throw new BadRequestException('Invalid browser state change.');
      if (value !== null && Buffer.byteLength(value, 'utf8') > (policy.private ? MAX_PRIVATE_VALUE_BYTES : MAX_PUBLIC_VALUE_BYTES)) throw new BadRequestException('Saved state is too large.');
      if (policy.private && !userId) throw new UnauthorizedException('Please log in to save this state.');
      return { area, key, value };
    });
    // Compare-and-swap preserves unrelated keys when tabs save concurrently.
    for (let attempt = 0; attempt < 5; attempt++) {
      const current = await this.states.findById(id).lean().exec();
      const now = Date.now();
      const entries: BrowserStateEntry[] = (current?.entries ?? []).filter((entry) => new Date(entry.expiresAt).getTime() > now);
      for (const change of changes) {
        const policy = browserStatePolicy(change.key)!;
        const actor = policy.private ? userId : '';
        const index = entries.findIndex((entry) => entry.area === change.area && entry.key === change.key && entry.userId === actor);
        const next = { ...change, userId: actor, expiresAt: new Date(now + Math.min(policy.ttl, change.area === 'session' ? DAY : policy.ttl)) };
        // Keep deletion tombstones so a stale device cache cannot restore cleared data.
        if (index < 0) entries.push(next);
        else entries[index] = next;
      }
      if (entries.length > MAX_ENTRIES || Buffer.byteLength(JSON.stringify(entries), 'utf8') > MAX_SESSION_BYTES) throw new BadRequestException('Browser session storage limit reached.');
      const expiresAt = new Date(Math.max(...entries.map((entry) => new Date(entry.expiresAt).getTime())));
      if (current) {
        const updated = await this.states.updateOne({ _id: id, revision: current.revision }, { $set: { entries, expiresAt }, $inc: { revision: 1 } }).exec();
        if (updated.matchedCount) return { saved: true };
      } else {
        try {
          await this.states.create({ _id: id, revision: 1, entries, expiresAt });
          return { saved: true };
        } catch (error) {
          if ((error as { code?: number }).code !== 11000) throw error;
        }
      }
    }
    throw new ConflictException('State changed in another tab. Please try again.');
  }
}
