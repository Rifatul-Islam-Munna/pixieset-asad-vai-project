import type { Model } from 'mongoose';
import type { PlanDocument } from './entities/plan.entity';

type GalleryOwner = { planId?: string; planName?: string; planExpiresAt?: Date | string | null };
export type StudioOffer = {
  galleryPlanId: string;
  galleryPlanName: string;
  studioPlanId: string;
  studioPlanName: string;
  discountPercent: number;
  expiresAt: Date | string | null;
};

export function discountedStudioAmount(amount: number, percent: number): number {
  const cents = Math.round(amount * 100);
  if (percent === 100 || cents === 0) return 0;
  return Math.max(1, Math.round(cents * (100 - percent) / 100)) / 100;
}

export async function resolveStudioOffer(plans: Model<PlanDocument>, user: GalleryOwner | null): Promise<StudioOffer | null> {
  if (!user?.planId || (user.planExpiresAt && !(new Date(user.planExpiresAt).getTime() > Date.now()))) return null;
  const gallery = await plans.findOne({ _id: user.planId, productType: { $ne: 'studio-manager' } }).lean();
  const percent = Number(gallery?.studioDiscountPercent ?? 0);
  if (!gallery?.studioOfferPlanId || !Number.isInteger(percent) || percent < 1 || percent > 100) return null;
  const studio = await plans.findOne({ _id: gallery.studioOfferPlanId, productType: 'studio-manager', active: true }).lean();
  if (!studio) return null;
  return { galleryPlanId: String(gallery._id), galleryPlanName: gallery.name, studioPlanId: String(studio._id),
    studioPlanName: studio.name, discountPercent: percent, expiresAt: user.planExpiresAt ?? null };
}
