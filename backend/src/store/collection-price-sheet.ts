import { Model, Types } from 'mongoose';
import { StorePriceSheetDocument } from './entities/store-price-sheet.entity';

type StoreSettings = Record<string, unknown>;

/** A present modern value is authoritative, even when explicitly cleared. */
export function explicitCollectionSheet(raw: StoreSettings): { present: boolean; id: string } {
  if (Object.hasOwn(raw, 'priceSheetId')) return { present: true, id: normalizeCollectionSheetId(raw.priceSheetId) };
  // Old preset editors also saved hard-coded display names in priceSheet. Those are not identifiers.
  const legacyId = normalizeCollectionSheetId(raw.priceSheet);
  return /^[a-f0-9]{24}$/i.test(legacyId) ? { present: true, id: legacyId } : { present: false, id: '' };
}

function normalizeCollectionSheetId(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (value instanceof Types.ObjectId) return value.toHexString();
  return value == null ? '' : 'invalid';
}

export async function resolveCollectionPriceSheet(
  sheets: Model<StorePriceSheetDocument>,
  userId: string,
  collectionId: string,
  raw: StoreSettings,
  useOwnerDefault = false,
) {
  const assignment = explicitCollectionSheet(raw);
  if (assignment.present) {
    return /^[a-f0-9]{24}$/i.test(assignment.id)
      ? await sheets.findOne({ userId, _id: assignment.id }).lean()
      : null;
  }
  const legacyLinked = await sheets.findOne({ userId, collectionIds: collectionId })
    .sort({ isDefault: -1, createdAt: -1, _id: 1 }).lean();
  if (legacyLinked || !useOwnerDefault) return legacyLinked;
  return sheets.findOne({ userId, isDefault: true }).sort({ createdAt: 1, _id: 1 }).lean();
}
