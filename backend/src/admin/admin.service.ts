import { runtimeRole } from 'src/lib/runtime-role';
import { BadRequestException, Injectable, NotFoundException, OnModuleInit } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { JwtService } from '@nestjs/jwt';
import { ConfigService } from '@nestjs/config';
import { createHash, randomBytes } from 'node:crypto';
import { MailService } from 'src/mail/mail.service';
import bcrypt from 'bcrypt';
import { Model } from 'mongoose';
import Stripe from 'stripe';
import { Collection, CollectionDocument } from 'src/collections/entities/collection.entity';
import { CollectionImage, CollectionImageDocument } from 'src/collections/entities/collection-image.entity';
import { User, UserDocument, UserType } from 'src/user/entities/user.entity';
import { allocateCustomerId } from 'src/user/customer-id';
import { AdminCreatePlanDto, AdminUpdatePlanDto } from './dto/admin-plan.dto';
import { AdminStripeSettingDto } from './dto/admin-stripe-setting.dto';
import { AdminPayPalSettingDto } from './dto/admin-paypal-setting.dto';
import { AdminCreateUserDto, AdminUpdateUserDto } from './dto/admin-user.dto';
import { AdminSendLoginAccessDto } from './dto/admin-login-access.dto';
import { AdminStripeSetting, AdminStripeSettingDocument } from './entities/admin-stripe-setting.entity';
import { AdminPayPalSetting, AdminPayPalSettingDocument } from './entities/admin-paypal-setting.entity';
import { Plan, PlanDocument } from './entities/plan.entity';
import { StoreOrder, StoreOrderDocument } from 'src/store/entities/store-order.entity';
import { FaceSearchService } from 'src/face-search/face-search.service';
import { StoreDefaultProductService } from 'src/store/store-default-product.service';
import { FreePlanSettingDto } from './dto/free-plan-setting.dto';
import { FreePlanSettingService } from './free-plan-setting.service';
import { PlanPurchase, PlanPurchaseDocument } from './entities/plan-purchase.entity';
import { PlanCheckout, PlanCheckoutDocument } from './entities/plan-checkout.entity';
import { normalizePlanCheckoutCustomer } from './plan-checkout-customer';
import { discountedStudioAmount, resolveStudioOffer } from './studio-plan-offer';
import { capturePayPalOrder, createPayPalOrder, getPayPalOrder, paypalAccessToken, paypalCaptureCompleted, verifyPayPalWebhookSignature, type PayPalConfig, type PayPalWebhookHeaders } from '../lib/paypal';

@Injectable()
export class AdminService implements OnModuleInit {
  constructor(
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    @InjectModel(Collection.name) private readonly collectionModel: Model<CollectionDocument>,
    @InjectModel(CollectionImage.name) private readonly imageModel: Model<CollectionImageDocument>,
    @InjectModel(Plan.name) private readonly planModel: Model<PlanDocument>,
    @InjectModel(AdminStripeSetting.name)
    private readonly stripeSettingModel: Model<AdminStripeSettingDocument>,
    @InjectModel(AdminPayPalSetting.name)
    private readonly paypalSettingModel: Model<AdminPayPalSettingDocument>,
    @InjectModel(StoreOrder.name) private readonly orderModel: Model<StoreOrderDocument>,
    @InjectModel(PlanPurchase.name) private readonly planPurchaseModel: Model<PlanPurchaseDocument>,
    private readonly faceSearchService: FaceSearchService,
    private readonly defaultProducts: StoreDefaultProductService,
    private readonly freePlanSettings: FreePlanSettingService,
    private readonly jwtService: JwtService,
    private readonly configService: ConfigService,
    private readonly mailService: MailService,
    @InjectModel(PlanCheckout.name) private readonly planCheckoutModel: Model<PlanCheckoutDocument>,
  ) {}

  async onModuleInit() {
    if (runtimeRole() === "worker") return;
    const settings = await this.freePlanSettings.get();
    await this.syncFreeUsers(settings);
  }

  async createUserLoginAccess(id: string, expiresInHours: number) {
    const user = await this.userModel.findById(id);
    if (!user) throw new NotFoundException('User not found');
    if (!user.email) throw new BadRequestException('User does not have an email address');
    const hours = Math.min(24 * 365, Math.max(1, Math.floor(expiresInHours)));
    const pin = String(Math.floor(100000 + Math.random() * 900000));
    const token = randomBytes(32).toString('hex');
    const expiresAt = new Date(Date.now() + hours * 60 * 60 * 1000);
    user.loginPinHash = await bcrypt.hash(pin, 10);
    user.loginTokenHash = createHash('sha256').update(token).digest('hex');
    user.loginExpiresAt = expiresAt;
    user.loginAttempts = 0;
    await user.save();
    const appUrl = (this.configService.get<string>('FRONTEND_URL') || this.configService.get<string>('APP_URL') || 'https://gallerista.app').replace(/\/$/, '');
    const link = `${appUrl}/login?magic=${encodeURIComponent(token)}`;
    const validity = hours % 24 === 0 ? `${hours / 24} day${hours === 24 ? '' : 's'}` : `${hours} hour${hours === 1 ? '' : 's'}`;
    const subject = 'Your secure login access';
    const message = 'Hello {{name}},\n\nUse this one-time PIN to sign in: {{pin}}\n\nOr open this direct login link:\n{{link}}\n\nThis access is valid until {{expiresAt}} and can only be used once. After signing in, you can change your password from your account settings.\n\nIf you did not expect this message, you can ignore it.';
    return { email: user.email, pin, link, expiresAt, expiresInHours: hours, validity, subject, message, sent: false };
  }

  async sendUserLoginEmail(id: string, dto: AdminSendLoginAccessDto) {
    const user = await this.userModel.findById(id);
    if (!user) throw new NotFoundException('User not found');
    if (!user.email) throw new BadRequestException('User does not have an email address');
    if (!user.loginPinHash || !user.loginTokenHash || !user.loginExpiresAt) throw new BadRequestException('Create login access first');
    if (new Date(user.loginExpiresAt).getTime() <= Date.now()) throw new BadRequestException('This login access has expired. Generate a new one.');
    const pinMatches = await bcrypt.compare(dto.pin, user.loginPinHash);
    let token = '';
    try { token = new URL(dto.link).searchParams.get('magic') || ''; } catch { token = ''; }
    const tokenHash = token ? createHash('sha256').update(token).digest('hex') : '';
    if (!pinMatches || tokenHash !== user.loginTokenHash) throw new BadRequestException('The PIN or direct link no longer matches the active login access');
    const replacements: Record<string, string> = {
      '{{name}}': user.name || 'there',
      '{{email}}': user.email,
      '{{pin}}': dto.pin,
      '{{link}}': dto.link,
      '{{expiresAt}}': new Date(user.loginExpiresAt).toLocaleString(),
    };
    const render = (value: string) => Object.entries(replacements).reduce((output, [key, replacement]) => output.split(key).join(replacement), value);
    const subject = render(dto.subject.trim());
    const message = render(dto.message);
    const escapeHtml = (value: string) => value.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#039;');
    const safeLink = escapeHtml(dto.link);
    const escaped = escapeHtml(message).replace(/\n/g, '<br>');
    const htmlMessage = escaped.split(safeLink).join(`<a href="${safeLink}" style="color:#6337d8;font-weight:600;word-break:break-all">${safeLink}</a>`);
    const result = await this.mailService.send({
      to: user.email,
      subject,
      text: message,
      html: `<div style="font-family:Arial,sans-serif;max-width:620px;margin:auto;padding:32px;line-height:1.65;color:#1f1f1f">${htmlMessage}</div>`,
    });
    return { email: user.email, expiresAt: user.loginExpiresAt, sent: result.sent, skipped: result.skipped ?? false, reason: result.reason };
  }

  async dashboard() {
    const now = new Date();
    const startMonth = new Date(now.getFullYear(), now.getMonth() - 5, 1);
    const monthKeys = Array.from({ length: 6 }).map((_, index) => {
      const date = new Date(now.getFullYear(), now.getMonth() - (5 - index), 1);
      return date.toISOString().slice(0, 7);
    });

    const [users, collections, images, plans, orders, paidRevenue, usersByMonth, ordersByMonth, planMix, recentUsers] = await Promise.all([
      this.userModel.countDocuments(),
      this.collectionModel.countDocuments(),
      this.imageModel.countDocuments(),
      this.planModel.countDocuments(),
      this.orderModel.countDocuments(),
      this.orderModel.aggregate([
        { $match: { paymentStatus: 'paid' } },
        { $group: { _id: null, revenue: { $sum: '$total' } } },
      ]),
      this.userModel.aggregate([
        { $match: { createdAt: { $gte: startMonth } } },
        { $group: { _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } }, users: { $sum: 1 } } },
      ]),
      this.orderModel.aggregate([
        { $match: { createdAt: { $gte: startMonth } } },
        {
          $group: {
            _id: { $dateToString: { format: '%Y-%m', date: '$createdAt' } },
            orders: { $sum: 1 },
            revenue: { $sum: { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, '$total', 0] } },
          },
        },
      ]),
      this.userModel.aggregate([
        { $group: { _id: { $ifNull: ['$planName', 'Free'] }, value: { $sum: 1 } } },
        { $sort: { value: -1 } },
      ]),
      this.userModel.find().select('customerId name email phoneNumber role planName createdAt').sort({ createdAt: -1 }).limit(6).lean(),
    ]);

    const userMonthMap = new Map(usersByMonth.map((item) => [item._id, item.users]));
    const orderMonthMap = new Map(ordersByMonth.map((item) => [item._id, item]));
    const monthly = monthKeys.map((month) => ({
      month,
      users: userMonthMap.get(month) ?? 0,
      orders: orderMonthMap.get(month)?.orders ?? 0,
      revenue: orderMonthMap.get(month)?.revenue ?? 0,
    }));

    return {
      users,
      collections,
      images,
      plans,
      orders,
      revenue: paidRevenue[0]?.revenue ?? 0,
      monthly,
      planMix: planMix.map((item) => ({ name: item._id, value: item.value })),
      recentUsers,
    };
  }

  async findUsers() {
    const users = await this.userModel.find().select('-password').sort({ createdAt: -1 }).lean();
    const ids = users.map((user: any) => user._id.toString());
    const counts = await this.collectionModel.aggregate([
      { $match: { userId: { $in: ids } } },
      { $group: { _id: '$userId', count: { $sum: 1 } } },
    ]);
    const countMap = new Map(counts.map((item) => [item._id, item.count]));

    return users.map((user: any) => ({
      ...user,
      collectionCount: countMap.get(user._id.toString()) ?? 0,
    }));
  }

  async getUserDetails(id: string) {
    const user = await this.userModel.findById(id).select('-password -otpNumber').lean();
    if (!user) throw new NotFoundException('User not found');
    const [collections, images, orders] = await Promise.all([
      this.collectionModel.find({ userId: id }).sort({ createdAt: -1 }).lean(),
      this.imageModel.countDocuments({ userId: id }),
      this.orderModel.countDocuments({ userId: id }),
    ]);
    return { ...user, collectionCount: collections.length, imageCount: images, orderCount: orders, collections };
  }

  async impersonateUser(id: string, adminId: string) {
    const user = await this.userModel.findById(id).select('-password -otpNumber').lean();
    if (!user) throw new NotFoundException('User not found');
    if (user.role === UserType.ADMIN) throw new BadRequestException('Admin accounts cannot be impersonated');
    const accessToken = this.jwtService.sign({
      email: user.email ?? '',
      id: user._id.toString(),
      role: user.role,
      mobileNumber: user.phoneNumber,
      impersonatedBy: adminId,
    }, { expiresIn: '2h' });
    return { accessToken, user };
  }

  async updateCollection(id: string, dto: { name?: string; slug?: string; status?: string }) {
    const collection = await this.collectionModel.findById(id);
    if (!collection) throw new NotFoundException('Collection not found');
    if (dto.name !== undefined) collection.name = dto.name.trim();
    if (dto.slug !== undefined) collection.slug = dto.slug.trim();
    if (dto.status !== undefined) collection.status = dto.status.trim();
    await collection.save();
    return collection.toObject();
  }

  async createUser(dto: AdminCreateUserDto) {
    await this.ensureUnique(dto.phoneNumber);
    const { planId, studioPlanId, ...userDto } = dto;
    await this.validatePlanFamily(planId,'client-gallery');
    await this.validatePlanFamily(studioPlanId,'studio-manager');
    const freePlan = await this.freePlanSettings.get();
    const user = await this.userModel.create({
      ...userDto,
      customerId: await allocateCustomerId(this.userModel),
      email: userDto.email?.trim().toLowerCase(),
      role: userDto.role ?? UserType.USER,
      password: await bcrypt.hash(dto.password, 10),
      isOtpVerified: true,
      otpNumber: '000000',
      storageLimitGb: freePlan.storageGb,
      subdomainLimit: freePlan.subdomainLimit,
      aiImageMetadataLimit: 0,
      aiImageMetadataUsed: 0,
      aiImageMetadataUsageKey: this.currentMonthKey(),
      monthlyEmailLimit: freePlan.monthlyEmails,
      videoUploadLimitMinutes: 0,
      videoUploadQuality: 'hd',
      planFeatures: { marketingEmails: freePlan.monthlyEmails > 0 },
    });
    if (planId) await this.assignPlanToUser(user._id.toString(), planId);
    if (studioPlanId) await this.assignPlanToUser(user._id.toString(),studioPlanId);
    const { password, ...safeUser } = user.toObject();
    return (await this.userModel.findById(user._id).select('-password').lean()) ?? safeUser;
  }

  async updateUser(id: string, dto: AdminUpdateUserDto) {
    const user = await this.userModel.findById(id);
    if (!user) throw new NotFoundException('User not found');
    if (dto.phoneNumber && dto.phoneNumber !== user.phoneNumber) await this.ensureUnique(dto.phoneNumber, id);
    await this.validatePlanFamily(dto.planId,'client-gallery');
    await this.validatePlanFamily(dto.studioPlanId,'studio-manager');

    if (dto.name !== undefined) user.name = dto.name;
    if (dto.phoneNumber !== undefined) user.phoneNumber = dto.phoneNumber;
    if (dto.email !== undefined) user.email = dto.email?.trim().toLowerCase();
    if (dto.gender !== undefined) user.gender = dto.gender;
    if (dto.role !== undefined) user.role = dto.role;
    if (dto.password) user.password = await bcrypt.hash(dto.password, 10);

    await user.save();
    if (dto.planId !== undefined && (dto.planId || '') !== (user.planId || '')) {
      if (dto.planId) await this.assignPlanToUser(id, dto.planId);
      else await this.clearUserPlan(id);
    }
    if (dto.studioPlanId !== undefined && (dto.studioPlanId || '') !== (user.studioPlanId || '')) {
      if(dto.studioPlanId) await this.assignPlanToUser(id,dto.studioPlanId);
      else await this.userModel.updateOne({_id:id},{$set:{studioPlanName:'Free'},$unset:{studioPlanId:'',studioPlanActivatedAt:'',studioPlanExpiresAt:'',studioPlanBillingInterval:''}});
    }
    return this.userModel.findById(id).select('-password').lean();
  }

  private async validatePlanFamily(planId:string|undefined,product:'client-gallery'|'studio-manager') {
    if(!planId)return;
    const plan=await this.planModel.findById(planId).lean();
    if(!plan || (plan.productType??'client-gallery')!==product) throw new BadRequestException('Choose a valid '+product+' plan');
  }

  async deleteUser(id: string, currentAdminId: string) {
    if (id === currentAdminId) throw new BadRequestException('Admin cannot delete own account');
    const user = await this.userModel.findByIdAndDelete(id).select('-password').lean();
    if (!user) throw new NotFoundException('User not found');
    const collections = await this.collectionModel.find({ userId: id }).select('_id').lean();
    await Promise.all(collections.map((collection) => this.faceSearchService.deleteCollectionFaces(collection._id.toString())));
    await Promise.all([
      this.collectionModel.deleteMany({ userId: id }),
      this.imageModel.deleteMany({ userId: id }),
    ]);
    return user;
  }

  async findCollections(userId?: string) {
    const filter = userId ? { userId } : {};
    const collections = await this.collectionModel.find(filter).sort({ createdAt: -1 }).lean();
    const userIds = [...new Set(collections.map((collection) => collection.userId))];
    const users = await this.userModel.find({ _id: { $in: userIds } }).select('name email phoneNumber').lean();
    const userMap = new Map(users.map((user: any) => [user._id.toString(), user]));

    return collections.map((collection: any) => ({
      ...collection,
      user: userMap.get(collection.userId) ?? null,
    }));
  }

  async findPlans() {
    return this.planModel.find().sort({ sortOrder: 1, createdAt: 1 }).lean();
  }

  async findDefaultStoreProducts() {
    return this.defaultProducts.list();
  }

  async updateDefaultStoreProduct(id: string, dto: Record<string, unknown>) {
    return this.defaultProducts.update(id, dto);
  }

  private async validateStudioOffer(product: string, target: string, percent: number) {
    if (!Number.isInteger(percent) || percent < 0 || percent > 100) throw new BadRequestException('Studio discount must be between 0 and 100');
    if (!percent) return { studioOfferPlanId: '', studioDiscountPercent: 0 };
    if (product === 'studio-manager' || !/^[a-f\d]{24}$/i.test(target)) throw new BadRequestException('Choose a Studio Manager plan for this Gallery offer');
    const studio = await this.planModel.findOne({_id:target, productType:'studio-manager', active:true}).lean();
    if (!studio) throw new BadRequestException('Choose an active Studio Manager plan');
    return { studioOfferPlanId: target, studioDiscountPercent: percent };
  }

  async getStudioOffer(userId: string) {
    const user = await this.userModel.findById(userId).lean();
    if (!user) throw new NotFoundException('Account not found');
    return resolveStudioOffer(this.planModel, user);
  }

  async createPlan(dto: AdminCreatePlanDto) {
    const offer = await this.validateStudioOffer(dto.productType ?? 'client-gallery', dto.studioOfferPlanId ?? '', dto.studioDiscountPercent ?? 0);
    if (dto.recommended) await this.planModel.updateMany(dto.productType === 'studio-manager' ? {productType:'studio-manager'} : {productType:{$ne:'studio-manager'}}, { $set: { recommended: false } });
    if (dto.yearlyEnabled && Number(dto.priceYearly ?? 0) <= 0) {
      throw new BadRequestException('Yearly price must be greater than zero');
    }
    const plan = await this.planModel.create({
      name: dto.name.trim(),
      productType: dto.productType ?? 'client-gallery',
      ...offer,
      studioProjectLimit: Number(dto.studioProjectLimit ?? 0),
      studioContactLimit: Number(dto.studioContactLimit ?? 0),
      studioProductLimit: Number(dto.studioProductLimit ?? 0),
      studioQuestionnaireLimit: Number(dto.studioQuestionnaireLimit ?? 0),
      studioQuoteLimit: Number(dto.studioQuoteLimit ?? 0),
      studioMonthlyEmails: Number(dto.studioMonthlyEmails ?? 0),
      storageGb: Number(dto.storageGb ?? 0),
      galleryLimit: Number(dto.galleryLimit ?? 0),
      subdomainLimit: Number(dto.subdomainLimit ?? 1),
      aiImageMetadataLimit: Number(dto.aiImageMetadataLimit ?? 0),
      monthlyEmails: Number(dto.monthlyEmails ?? 0),
      videoMinutes: Number(dto.videoMinutes ?? 0),
      videoQuality: dto.videoQuality === '4k' ? '4k' : 'hd',
      priceMonthly: Number(dto.priceMonthly ?? 0),
      yearlyEnabled: Boolean(dto.yearlyEnabled),
      priceYearly: Number(dto.priceYearly ?? 0),
      features: this.cleanPlanFeatures((dto.features ?? {}) as Record<string, boolean>) as any,
      recommended: Boolean(dto.recommended),
      sortOrder: Number(dto.sortOrder ?? 0),
      active: dto.active ?? true,
    });
    return plan.toObject();
  }

  async reorderPlans(planIds: string[]) {
    if (!Array.isArray(planIds)) throw new BadRequestException('planIds must be an array');
    const uniqueIds = [...new Set(planIds.filter(Boolean))];
    await Promise.all(uniqueIds.map((id, index) => this.planModel.updateOne({ _id: id }, { $set: { sortOrder: index + 1 } })));
    return this.findPlans();
  }

  async updatePlan(id: string, dto: AdminUpdatePlanDto) {
    const plan = await this.planModel.findById(id);
    if (!plan) throw new NotFoundException('Plan not found');
    if (dto.recommended) await this.planModel.updateMany({_id:{$ne:id}, ...(plan.productType === 'studio-manager' ? {productType:'studio-manager'} : {productType:{$ne:'studio-manager'}})}, {$set:{recommended:false}});
    if (dto.productType && dto.productType !== (plan.productType ?? 'client-gallery')) throw new BadRequestException('Plan product cannot be changed');
    if (dto.studioOfferPlanId !== undefined || dto.studioDiscountPercent !== undefined) {
      const offer = await this.validateStudioOffer(plan.productType ?? 'client-gallery', dto.studioOfferPlanId ?? plan.studioOfferPlanId ?? '', dto.studioDiscountPercent ?? plan.studioDiscountPercent ?? 0);
      Object.assign(plan, offer);
    }
    if (dto.studioProjectLimit !== undefined) plan.studioProjectLimit = Number(dto.studioProjectLimit);
    if (dto.studioContactLimit !== undefined) plan.studioContactLimit = Number(dto.studioContactLimit);
    if (dto.studioProductLimit !== undefined) plan.studioProductLimit = Number(dto.studioProductLimit);
    if (dto.studioQuestionnaireLimit !== undefined) plan.studioQuestionnaireLimit = Number(dto.studioQuestionnaireLimit);
    if (dto.studioQuoteLimit !== undefined) plan.studioQuoteLimit = Number(dto.studioQuoteLimit);
    if (dto.studioMonthlyEmails !== undefined) plan.studioMonthlyEmails = Number(dto.studioMonthlyEmails);
    const yearlyEnabled = dto.yearlyEnabled ?? plan.yearlyEnabled;
    const priceYearly = dto.priceYearly ?? plan.priceYearly;
    if (yearlyEnabled && Number(priceYearly ?? 0) <= 0) {
      throw new BadRequestException('Yearly price must be greater than zero');
    }
    if (dto.name !== undefined) plan.name = dto.name.trim();
    if (dto.storageGb !== undefined) plan.storageGb = Number(dto.storageGb);
    if (dto.galleryLimit !== undefined) plan.galleryLimit = Number(dto.galleryLimit);
    if (dto.subdomainLimit !== undefined) plan.subdomainLimit = Number(dto.subdomainLimit);
    if (dto.aiImageMetadataLimit !== undefined) plan.aiImageMetadataLimit = Number(dto.aiImageMetadataLimit);
    if (dto.monthlyEmails !== undefined) plan.monthlyEmails = Number(dto.monthlyEmails);
    if (dto.videoMinutes !== undefined) plan.videoMinutes = Number(dto.videoMinutes);
    if (dto.videoQuality !== undefined) plan.videoQuality = dto.videoQuality === '4k' ? '4k' : 'hd';
    if (dto.priceMonthly !== undefined) plan.priceMonthly = Number(dto.priceMonthly);
    if (dto.yearlyEnabled !== undefined) plan.yearlyEnabled = Boolean(dto.yearlyEnabled);
    if (dto.priceYearly !== undefined) plan.priceYearly = Number(dto.priceYearly);
    if (dto.features !== undefined) plan.features = this.cleanPlanFeatures(dto.features as Record<string, boolean>) as any;
    if (dto.recommended !== undefined) plan.recommended = Boolean(dto.recommended);
    if (dto.sortOrder !== undefined) plan.sortOrder = Number(dto.sortOrder);
    if (dto.active !== undefined) plan.active = dto.active;
    await plan.save();

    if (plan.productType === 'studio-manager') {
      await this.userModel.updateMany({studioPlanId: plan._id.toString()}, {$set:{studioPlanName:plan.name}});
      return plan.toObject();
    }
    // A plan is the source of truth. Existing subscribers/users assigned to this
    // plan must receive changes immediately without repurchase or relogin.
    await this.userModel.updateMany(
      { planId: plan._id.toString() },
      {
        $set: {
          planName: plan.name,
          storageLimitGb: Number(plan.storageGb ?? 0),
          galleryLimit: Number(plan.galleryLimit ?? 0),
          subdomainLimit: Number(plan.subdomainLimit ?? 1),
          aiImageMetadataLimit: Number(plan.aiImageMetadataLimit ?? 0),
          monthlyEmailLimit: Number(plan.monthlyEmails ?? 0),
          videoUploadLimitMinutes: Number(plan.videoMinutes ?? 0),
          videoUploadQuality: plan.videoQuality ?? 'hd',
          planFeatures: this.normalizedPlanFeatures((plan.features ?? {}) as Record<string, boolean>),
        },
      },
    );

    return plan.toObject();
  }

  async deletePlan(id: string) {
    if (await this.planModel.exists({studioOfferPlanId:id,studioDiscountPercent:{$gt:0}})) throw new BadRequestException('Remove Gallery bundle offers before deleting this Studio plan');
    if (await this.userModel.exists({studioPlanId:id,$or:[{studioPlanExpiresAt:{$gt:new Date()}},{studioPlanExpiresAt:{$exists:false}},{studioPlanExpiresAt:null}]})) throw new BadRequestException('Deactivate this plan instead; it has active Studio Manager subscribers');
    const plan = await this.planModel.findByIdAndDelete(id).lean();
    if (!plan) throw new NotFoundException('Plan not found');
    return plan;
  }

  async getStripeSettings() {
    const settings = await this.getRawStripeSettings();
    return this.hideStripeSecrets(settings);
  }

  async getPayPalSettings() {
    const settings = await this.getRawPayPalSettings();
    return this.hidePayPalSecrets(settings);
  }

  async getBillingPaymentMethods() {
    const [stripe, paypal] = await Promise.all([this.getRawStripeSettings(), this.getRawPayPalSettings()]);
    return {
      stripe: Boolean(stripe.enabled && stripe.secretKey && stripe.publishableKey),
      paypal: Boolean(paypal.enabled && paypal.clientId && paypal.clientSecret),
    };
  }

  async getFreePlanSettings() {
    return this.freePlanSettings.get();
  }

  async updateFreePlanSettings(dto: FreePlanSettingDto) {
    const settings = await this.freePlanSettings.update(dto);
    await this.syncFreeUsers(settings);
    return settings;
  }

  private async syncFreeUsers(settings: { storageGb: number; subdomainLimit: number; monthlyEmails: number }) {
    await this.userModel.updateMany(
      { planName: 'Free' },
      {
        $set: {
          storageLimitGb: settings.storageGb,
          subdomainLimit: settings.subdomainLimit,
          aiImageMetadataLimit: 0,
          aiImageMetadataUsed: 0,
          aiImageMetadataUsageKey: this.currentMonthKey(),
          monthlyEmailLimit: settings.monthlyEmails,
          videoUploadLimitMinutes: 0,
          videoUploadQuality: 'hd',
          'planFeatures.marketingEmails': settings.monthlyEmails > 0,
        },
      },
    );
  }

  async updateStripeSettings(dto: AdminStripeSettingDto) {
    const existing = await this.getRawStripeSettings();
    const settings = await this.stripeSettingModel.findOneAndUpdate(
      { key: 'global' },
      {
        $set: {
          enabled: Boolean(dto.enabled),
          publishableKey: dto.publishableKey ?? existing.publishableKey ?? '',
          secretKey: dto.secretKey && dto.secretKey !== '********' ? dto.secretKey : existing.secretKey ?? '',
          webhookSecret: dto.webhookSecret && dto.webhookSecret !== '********' ? dto.webhookSecret : existing.webhookSecret ?? '',
        },
      },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    return this.hideStripeSecrets(settings.toObject());
  }

  async updatePayPalSettings(dto: AdminPayPalSettingDto) {
    const existing = await this.getRawPayPalSettings();
    const settings = await this.paypalSettingModel.findOneAndUpdate(
      { key: 'global' },
      { $set: {
        enabled: Boolean(dto.enabled),
        environment: dto.environment === 'live' ? 'live' : 'sandbox',
        clientId: dto.clientId ?? existing.clientId ?? '',
        clientSecret: dto.clientSecret && dto.clientSecret !== '********' ? dto.clientSecret : existing.clientSecret ?? '',
        webhookId: dto.webhookId ?? existing.webhookId ?? '',
      } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    return this.hidePayPalSecrets(settings.toObject());
  }

  async testPayPalSettings() {
    const config = this.paypalConfig(await this.getRawPayPalSettings());
    if (!config.clientId || !config.clientSecret) {
      throw new BadRequestException('Save a PayPal Client ID and Client Secret first');
    }
    await paypalAccessToken(config);
    return { success: true, environment: config.environment, message: `PayPal ${config.environment} credentials are valid` };
  }

  async createPlanCheckout(userId: string, planId: string, requestedInterval?: string, successUrl?: string, cancelUrl?: string, paymentProvider?: string, customerInput?: unknown, expectedAmount?: unknown) {
    const [plan, stripeSettings, paypalSettings] = await Promise.all([
      this.planModel.findOne({ _id: planId, active: true }).lean(),
      this.getRawStripeSettings(),
      this.getRawPayPalSettings(),
    ]);
    if (!plan) throw new NotFoundException('Plan not found');
    const billingInterval: 'month' | 'year' = requestedInterval === 'year' ? 'year' : 'month';
    const checkoutDestination=plan.productType==='studio-manager'?'/dashboard/studio-management/subscription':'/dashboard/client-gallery/storage';
    const productName=plan.productType==='studio-manager'?'Studio Manager':'Client Gallery';
    if (billingInterval === 'year' && (!plan.yearlyEnabled || Number(plan.priceYearly ?? 0) <= 0)) {
      throw new BadRequestException('Yearly billing is not available for this plan');
    }
    const baseAmount = Number(Number(billingInterval === 'year' ? plan.priceYearly ?? 0 : plan.priceMonthly ?? 0).toFixed(2));
    const offer = plan.productType === 'studio-manager' ? await this.getStudioOffer(userId) : null;
    const discount = offer?.studioPlanId === String(plan._id) ? offer.discountPercent : 0;
    const amount = discountedStudioAmount(baseAmount, discount);
    // A displayed quote is never authoritative, but do not silently charge a different amount.
    if (expectedAmount !== undefined && (typeof expectedAmount !== 'number' || !Number.isFinite(expectedAmount) || expectedAmount !== amount)) {
      throw new BadRequestException('Your plan price or discount changed. Please return to pricing and review the new total.');
    }
    // A fully included plan is a derived entitlement, not a permanent free purchase.
    if (discount === 100) return { activated: true, checkoutUrl: null, sessionId: null, plan };
    const offerSnapshot = discount && offer ? { originalAmount: baseAmount, discountPercent: discount, galleryPlanId: offer.galleryPlanId } : {};
    if (amount <= 0) {
      const activatedPlan = await this.assignPlanToUser(userId, plan._id.toString(), 'free', undefined, billingInterval);
      return { activated: true, checkoutUrl: null, sessionId: null, plan: activatedPlan };
    }
    const customer = normalizePlanCheckoutCustomer(customerInput);
    const stripeReady = Boolean(stripeSettings.enabled && stripeSettings.secretKey && stripeSettings.publishableKey);
    const paypalConfig = this.paypalConfig(paypalSettings);
    const paypalReady = Boolean(paypalConfig.enabled && paypalConfig.clientId && paypalConfig.clientSecret);
    let provider = paymentProvider === 'paypal' ? 'paypal' : paymentProvider === 'stripe' ? 'stripe' : '';
    if (!provider) {
      if (stripeReady && !paypalReady) provider = 'stripe';
      else if (paypalReady && !stripeReady) provider = 'paypal';
      else if (stripeReady && paypalReady) throw new BadRequestException('Choose Stripe or PayPal');
      else throw new BadRequestException('No payment method is configured');
    }

    if (provider === 'paypal') {
      if (!paypalReady) throw new BadRequestException('PayPal is not configured');
      const frontendUrl = process.env.FRONTEND_URL ?? 'https://gallerista.app';
      const result = await createPayPalOrder(paypalConfig, {
        amount,
        currency: 'EUR',
        description: `${productName} — ${plan.name} - ${billingInterval === 'year' ? '1 year' : '1 month'} access`,
        customId: `plan:${userId}:${plan._id.toString()}:${billingInterval}`,
        invoiceId: `PLAN-${userId}-${plan._id.toString()}-${Date.now()}`,
        returnUrl: successUrl || `${frontendUrl}${checkoutDestination}?plan=success&provider=paypal`,
        cancelUrl: cancelUrl || `${frontendUrl}${checkoutDestination}?plan=cancel`,
      });
      await this.planCheckoutModel.create({
        userId, planId: plan._id.toString(), paypalOrderId: result.order.id, amount, ...offerSnapshot, customer,
        expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
      });
      return { checkoutUrl: result.approveUrl, paypalOrderId: result.order.id, paymentProvider: 'paypal' };
    }

    if (!stripeReady) throw new BadRequestException('Stripe is not configured');
    const stripe = new Stripe(stripeSettings.secretKey);
    const session = await stripe.checkout.sessions.create({
      mode: 'payment',
      payment_method_types: ['card'],
      line_items: [{
        quantity: 1,
        price_data: {
          currency: 'eur',
          unit_amount: Math.round(amount * 100),
          product_data: {
            name: `${productName} — ${plan.name}`,
            description: plan.productType==='studio-manager'?`${plan.studioMonthlyEmails} emails/month, ${billingInterval === 'year' ? '1 year' : '1 month'} Studio Manager access`:`${plan.storageGb} GB storage, ${plan.monthlyEmails} emails/month, ${billingInterval === 'year' ? '1 year' : '1 month'} access`,
          },
        },
      }],
      customer_email: customer.email,
      success_url: successUrl || `${process.env.FRONTEND_URL ?? 'https://gallerista.app'}${checkoutDestination}?plan=success&session_id={CHECKOUT_SESSION_ID}`,
      cancel_url: cancelUrl || `${process.env.FRONTEND_URL ?? 'https://gallerista.app'}${checkoutDestination}?plan=cancel`,
      metadata: {
        type: 'plan',
        userId,
        planId: plan._id.toString(),
        billingInterval,
      },
    });
    await this.planCheckoutModel.create({
      userId, planId: plan._id.toString(), stripeSessionId: session.id, amount, ...offerSnapshot, customer,
      expiresAt: new Date(Date.now() + 30 * 24 * 60 * 60 * 1000),
    });
    return { checkoutUrl: session.url, sessionId: session.id, paymentProvider: 'stripe' };
  }

  async confirmPlanCheckout(sessionId: string, userId: string) {
    const settings = await this.getRawStripeSettings();
    if (!settings.secretKey) throw new BadRequestException('Stripe secret key is missing');
    const stripe = new Stripe(settings.secretKey);
    const session = await stripe.checkout.sessions.retrieve(sessionId);
    if (session.metadata?.type !== 'plan' || session.metadata.userId !== userId || !session.metadata.planId) {
      throw new BadRequestException('Invalid checkout session');
    }
    if (session.payment_status !== 'paid') {
      throw new BadRequestException('Checkout is not paid');
    }
    const billingInterval = session.metadata.billingInterval === 'year' ? 'year' : 'month';
    const plan = await this.assignPlanToUser(userId, session.metadata.planId, 'checkout', session.id, billingInterval);
    return plan;
  }

  async confirmPayPalPlanCheckout(orderId: string, userId: string) {
    const paypalSettings = await this.getRawPayPalSettings();
    const config = this.paypalConfig(paypalSettings);
    if (!config.enabled || !config.clientId || !config.clientSecret) throw new BadRequestException('PayPal is not configured');
    let order = await getPayPalOrder(config, orderId);
    const customId = String(order?.purchase_units?.[0]?.custom_id ?? '');
    const [kind, customUserId, planId, interval] = customId.split(':');
    if (kind !== 'plan' || customUserId !== userId || !planId) throw new BadRequestException('Invalid PayPal checkout');
    const plan = await this.planModel.findById(planId).lean();
    if (!plan) throw new NotFoundException('Plan not found');
    const billingInterval: 'month' | 'year' = interval === 'year' ? 'year' : 'month';
    const checkout = await this.planCheckoutModel.findOne({ userId, planId, paypalOrderId: orderId }).lean();
    const expectedAmount = Number(checkout?.amount ?? (billingInterval === 'year' ? plan.priceYearly : plan.priceMonthly) ?? 0).toFixed(2);
    const unitAmount = order?.purchase_units?.[0]?.amount;
    if (String(unitAmount?.currency_code ?? '').toUpperCase() !== 'EUR' || Number(unitAmount?.value) !== Number(expectedAmount)) {
      throw new BadRequestException('PayPal payment amount does not match the selected plan');
    }
    if (!paypalCaptureCompleted(order)) {
      if (order?.status !== 'APPROVED') throw new BadRequestException('PayPal checkout has not been approved');
      order = await capturePayPalOrder(config, orderId);
    }
    if (!paypalCaptureCompleted(order)) throw new BadRequestException('PayPal payment was not completed');
    const capture = order?.purchase_units?.[0]?.payments?.captures?.find((item: any) => item?.status === 'COMPLETED');
    if (String(capture?.amount?.currency_code ?? '').toUpperCase() !== 'EUR' || Number(capture?.amount?.value) !== Number(expectedAmount)) {
      throw new BadRequestException('Captured PayPal amount does not match the selected plan');
    }
    return this.assignPlanToUser(userId, planId, 'checkout', undefined, billingInterval, orderId);
  }

  async handleStripeWebhook(signature: string | undefined, rawBody: Buffer) {
    const settings = await this.getRawStripeSettings();
    if (!settings.secretKey) throw new BadRequestException('Stripe secret key is missing');
    if (!settings.webhookSecret) throw new BadRequestException('Stripe webhook secret is missing');
    if (!signature) throw new BadRequestException('Stripe signature is missing');
    const stripe = new Stripe(settings.secretKey);
    const event = stripe.webhooks.constructEvent(rawBody, signature, settings.webhookSecret);

    if (event.type === 'checkout.session.completed') {
      const sessionId = event.data.object?.id;
      if (!sessionId) throw new BadRequestException('Stripe checkout session ID is missing');
      const session = await stripe.checkout.sessions.retrieve(sessionId);
      if (session.metadata?.type === 'plan' && session.payment_status === 'paid' && session.metadata.userId && session.metadata.planId) {
        const billingInterval = session.metadata.billingInterval === 'year' ? 'year' : 'month';
        await this.assignPlanToUser(session.metadata.userId, session.metadata.planId, 'checkout', session.id, billingInterval);
      }
    }

    return { received: true };
  }

  async handlePayPalWebhook(headers: PayPalWebhookHeaders, event: any, rawBody?: Buffer) {
    const settings = await this.getRawPayPalSettings();
    const config = this.paypalConfig(settings);
    if (!config.webhookId) {
      return { received: true, verified: false, processed: false, reason: 'webhook-id-not-configured' };
    }
    await verifyPayPalWebhookSignature(config, headers, event ?? {}, rawBody);
    const eventType = String(event?.event_type ?? event?.eventType ?? '');
    if (!['PAYMENT.CAPTURE.COMPLETED', 'CHECKOUT.ORDER.COMPLETED'].includes(eventType)) {
      return { received: true, verified: true, processed: false, reason: 'event-not-used' };
    }
    const resource = event?.resource ?? {};
    const orderId = String(
      resource?.supplementary_data?.related_ids?.order_id ??
      (eventType.startsWith('CHECKOUT.ORDER.') ? resource?.id : '') ??
      '',
    );
    if (!orderId) return { received: true, verified: true, processed: false, reason: 'paypal-order-id-missing' };
    const order = await getPayPalOrder(config, orderId);
    const customId = String(order?.purchase_units?.[0]?.custom_id ?? '');
    const [kind, userId] = customId.split(':');
    if (kind !== 'plan' || !userId) {
      return { received: true, verified: true, processed: false, reason: 'not-a-plan-payment' };
    }
    await this.confirmPayPalPlanCheckout(orderId, userId);
    return { received: true, verified: true, processed: true, orderId, userId };
  }
  async assignPlanToUser(userId: string, planId: string, source: 'admin' | 'checkout' | 'free' = 'admin', stripeSessionId?: string, billingInterval: 'month' | 'year' = 'month', paypalOrderId?: string) {
    const plan = await this.planModel.findById(planId).lean();
    if (!plan) throw new NotFoundException('Plan not found');
    if (stripeSessionId && await this.planPurchaseModel.exists({ stripeSessionId })) return plan;
    if (paypalOrderId && await this.planPurchaseModel.exists({ paypalOrderId })) return plan;
    const checkout = stripeSessionId || paypalOrderId
      ? await this.planCheckoutModel.findOne({
          userId, planId: plan._id.toString(),
          ...(stripeSessionId ? { stripeSessionId } : { paypalOrderId }),
        }).lean()
      : null;
    const expiresAt = new Date();
    expiresAt.setUTCDate(expiresAt.getUTCDate() + (billingInterval === 'year' ? 365 : 30));
    if (plan.productType === 'studio-manager') {
      await this.userModel.updateOne({_id:userId}, {$set:{studioPlanId:plan._id.toString(),studioPlanName:plan.name,studioPlanActivatedAt:new Date(),studioPlanBillingInterval:billingInterval,...(source === 'checkout' ? {studioPlanExpiresAt:expiresAt}: {})}, ...(source !== 'checkout' ? {$unset:{studioPlanExpiresAt:''}} : {})});
    } else await this.userModel.updateOne(
      { _id: userId },
      {
        $set: {
          planId: plan._id.toString(),
          planName: plan.name,
          storageLimitGb: plan.storageGb,
          galleryLimit: Number(plan.galleryLimit ?? 0),
          subdomainLimit: Number(plan.subdomainLimit ?? 1),
          aiImageMetadataLimit: Number(plan.aiImageMetadataLimit ?? 0),
          monthlyEmailLimit: plan.monthlyEmails,
          videoUploadLimitMinutes: plan.videoMinutes ?? 0,
          videoUploadQuality: plan.videoQuality ?? 'hd',
          planFeatures: this.normalizedPlanFeatures(plan.features ?? {}),
          monthlyEmailsUsed: 0,
          monthlyUsageKey: this.currentMonthKey(),
          aiImageMetadataUsed: 0,
          aiImageMetadataUsageKey: this.currentMonthKey(),
          planActivatedAt: new Date(),
          planBillingInterval: billingInterval,
          ...(source === 'checkout' ? { planExpiresAt: expiresAt } : {}),
        },
        ...(source !== 'checkout' ? { $unset: { planExpiresAt: '' } } : {}),
      },
    );
    const amount = checkout?.amount ?? (billingInterval === 'year' ? Number(plan.priceYearly ?? 0) : Number(plan.priceMonthly ?? 0));
    const paymentProvider = paypalOrderId ? 'paypal' : stripeSessionId ? 'stripe' : source === 'free' ? 'free' : 'admin';
    const purchase = { ...(checkout?.discountPercent ? { originalAmount: checkout.originalAmount, discountPercent: checkout.discountPercent, galleryPlanId: checkout.galleryPlanId } : {}), productType: plan.productType ?? 'client-gallery', ...(source === 'checkout' ? {expiresAt} : {}), ...(checkout?.customer ? { customer: checkout.customer } : {}), userId, planId: plan._id.toString(), planName: plan.name, amount, billingInterval, source, stripeSessionId, paypalOrderId, paymentProvider, status: source === 'checkout' ? 'paid' : 'active' } as const;
    if (stripeSessionId) await this.planPurchaseModel.updateOne({ stripeSessionId }, { $setOnInsert: purchase }, { upsert: true });
    else if (paypalOrderId) await this.planPurchaseModel.updateOne({ paypalOrderId }, { $setOnInsert: purchase }, { upsert: true });
    else await this.planPurchaseModel.create(purchase);
    return plan;
  }

  private cleanPlanFeatures(features: Record<string, boolean>) {
    const { emailSupport: _emailSupport, ...clean } = features ?? {};
    return clean;
  }

  private normalizedPlanFeatures(features: Record<string, boolean>) {
    const clean = this.cleanPlanFeatures(features);
    return {
      ...clean,
      coverImage: Boolean(features.coverImage || features.beautifulGalleries),
      layouts: Boolean(features.layouts || features.beautifulGalleries),
      advancedDesign: Boolean(features.advancedDesign || features.beautifulGalleries),
      customCover: Boolean(features.customCover || features.beautifulGalleries),
      downloadLimit: Boolean(features.downloadLimit || features.downloads),
      pinSet: Boolean(features.pinSet || features.passwordProtection),
    };
  }

  async purchaseHistory(userId: string) {
    return this.planPurchaseModel.find({ userId }).sort('-createdAt').lean();
  }

  async adminPurchaseHistory(query: {
    page?: string | number;
    limit?: string | number;
    search?: string;
    type?: string;
    status?: string;
    provider?: string;
  }) {
    const page = Math.max(1, Math.min(1000, Math.floor(Number(query.page) || 1)));
    const limit = Math.max(10, Math.min(100, Math.floor(Number(query.limit) || 25)));
    const offset = (page - 1) * limit;
    const type = String(query.type ?? 'all').trim().toLowerCase();
    const status = String(query.status ?? 'all').trim().toLowerCase();
    const provider = String(query.provider ?? 'all').trim().toLowerCase();
    const search = String(query.search ?? '').trim().slice(0, 120);
    const regex = search
      ? new RegExp(search.replace(/[.*+?^$|()[\]{}\\]/g, '\\$&'), 'i')
      : undefined;

    const numericSearch = /^#?\d+$/.test(search) ? Number(search.replace(/^#/, '')) : 0;
    const matchingUsers = regex
      ? await this.userModel.find({
          $or: [{ name: regex }, { email: regex }, { phoneNumber: regex }, ...(Number.isSafeInteger(numericSearch) && numericSearch > 0 ? [{ customerId: numericSearch }] : [])],
        }).select('_id').limit(1000).lean()
      : [];
    const matchingUserIds = matchingUsers.map((user) => String(user._id));

    const planFilter: Record<string, any> = {};
    const orderFilter: Record<string, any> = {};
    if (status !== 'all') {
      if (status === 'paid' || status === 'active') planFilter.status = status;
      else planFilter._id = { $exists: false };

      if (status === 'paid' || ['unpaid', 'refunded', 'not-required'].includes(status)) {
        orderFilter.paymentStatus = status;
      } else if (['pending', 'processing', 'fulfilled', 'shipped', 'delivered', 'cancelled'].includes(status)) {
        orderFilter.status = status;
      } else {
        orderFilter._id = { $exists: false };
      }
    }

    if (provider !== 'all') {
      planFilter.paymentProvider = provider;
      orderFilter.paymentProvider = provider;
    }

    if (regex) {
      const userClause = matchingUserIds.length ? [{ userId: { $in: matchingUserIds } }] : [];
      planFilter.$or = [
        ...userClause,
        { planName: regex },
        { 'customer.name': regex },
        { 'customer.email': regex },
        { 'customer.phone': regex },
        { 'customer.invoiceEmail': regex },
        { 'customer.business.companyName': regex },
        { 'customer.business.vatNumber': regex },
        { 'customer.business.taxOffice': regex },
        { 'customer.business.businessActivity': regex },
        { 'customer.address.country': regex },
        { 'customer.address.city': regex },
        { 'customer.address.postalCode': regex },
        { planId: regex },
        { stripeSessionId: regex },
        { paypalOrderId: regex },
      ];
      orderFilter.$or = [
        ...userClause,
        { orderNumber: regex },
        { 'customer.name': regex },
        { 'customer.email': regex },
        { 'customer.phone': regex },
        { 'customer.address.city': regex },
        { 'customer.address.postalCode': regex },
        { 'items.name': regex },
        { stripePaymentIntentId: regex },
        { stripeCheckoutSessionId: regex },
        { paypalOrderId: regex },
      ];
    }

    const fetchCount = Math.min(10_000, offset + limit);
    const [
      planCount,
      orderCount,
      planRows,
      orderRows,
      totalPlanCount,
      totalOrderCount,
      paidPlanRevenue,
      paidOrderRevenue,
    ] = await Promise.all([
      type === 'store' ? Promise.resolve(0) : this.planPurchaseModel.countDocuments(planFilter),
      type === 'plans' ? Promise.resolve(0) : this.orderModel.countDocuments(orderFilter),
      type === 'store' ? Promise.resolve([]) : this.planPurchaseModel.find(planFilter).sort({ createdAt: -1, _id: -1 }).limit(fetchCount).lean(),
      type === 'plans' ? Promise.resolve([]) : this.orderModel.find(orderFilter).sort({ createdAt: -1, _id: -1 }).limit(fetchCount).lean(),
      this.planPurchaseModel.countDocuments({}),
      this.orderModel.countDocuments({}),
      this.planPurchaseModel.aggregate([
        { $match: { status: 'paid', source: 'checkout' } },
        { $group: { _id: null, total: { $sum: '$amount' } } },
      ]),
      this.orderModel.aggregate([
        { $match: { paymentStatus: 'paid' } },
        { $group: { _id: null, total: { $sum: '$total' } } },
      ]),
    ]);

    const combined = [
      ...planRows.map((purchase: any) => ({
        id: String(purchase._id),
        recordType: 'plan' as const,
        userId: String(purchase.userId),
        createdAt: purchase.createdAt,
        amount: Number(purchase.amount ?? 0),
        currency: 'EUR',
        status: String(purchase.status ?? 'active'),
        paymentStatus: String(purchase.status ?? 'active'),
        paymentProvider: String(purchase.paymentProvider ?? purchase.source ?? 'unknown'),
        source: String(purchase.source ?? ''),
        details: {
          productType: purchase.productType ?? 'client-gallery',
          planId: purchase.planId,
          planName: purchase.planName,
          billingCustomer: purchase.customer,
          billingInterval: purchase.billingInterval,
          expiresAt: purchase.expiresAt,
          stripeSessionId: purchase.stripeSessionId,
          paypalOrderId: purchase.paypalOrderId,
        },
      })),
      ...orderRows.map((order: any) => ({
        id: String(order._id),
        recordType: 'store-order' as const,
        userId: String(order.userId),
        createdAt: order.createdAt,
        amount: Number(order.total ?? 0),
        currency: 'EUR',
        status: String(order.status ?? 'pending'),
        paymentStatus: String(order.paymentStatus ?? 'unpaid'),
        paymentProvider: String(order.paymentProvider ?? 'unknown'),
        source: String(order.checkoutSource ?? 'public-store'),
        details: {
          orderNumber: order.orderNumber,
          collectionId: order.collectionId,
          priceSheetId: order.priceSheetId,
          customer: order.customer,
          customerId: order.customerId,
          professionalInfo: order.professionalInfo,
          items: order.items ?? [],
          subtotal: Number(order.subtotal ?? 0),
          tax: Number(order.tax ?? 0),
          shipping: Number(order.shipping ?? 0),
          discount: Number(order.discount ?? 0),
          shippingMethodId: order.shippingMethodId,
          shippingMethodName: order.shippingMethodName,
          shippingNote: order.shippingNote,
          note: order.note,
          couponId: order.couponId,
          stripeAccountMode: order.stripeAccountMode,
          activityLogIds: order.activityLogIds ?? [],
          trackingNumber: order.trackingNumber,
          trackingUrl: order.trackingUrl,
          stripePaymentIntentId: order.stripePaymentIntentId,
          stripeCheckoutSessionId: order.stripeCheckoutSessionId,
          paypalOrderId: order.paypalOrderId,
          paypalCaptureId: order.paypalCaptureId,
          printLabNotificationStatus: order.printLabNotificationStatus,
          ownerNotificationStatus: order.ownerNotificationStatus,
        },
      })),
    ].sort((left, right) => {
      const dateDifference = new Date(right.createdAt ?? 0).getTime() - new Date(left.createdAt ?? 0).getTime();
      return dateDifference || right.id.localeCompare(left.id);
    });

    const pageItems = combined.slice(offset, offset + limit);
    const userIds = [...new Set(pageItems.map((item) => item.userId).filter(Boolean))];
    const users = userIds.length
      ? await this.userModel.find({ _id: { $in: userIds } })
          .select('customerId name email phoneNumber role planName planId planExpiresAt studioPlanName studioPlanId studioPlanExpiresAt businessName username website businessAddress avatar storageUsedBytes storageLimitGb galleryLimit createdAt')
          .lean()
      : [];
    const userMap = new Map(users.map((user: any) => [String(user._id), {
      _id: String(user._id),
      customerId: user.customerId,
      name: user.name ?? '',
      email: user.email ?? '',
      phoneNumber: user.phoneNumber ?? '',
      role: user.role ?? 'user',
      planName: user.planName ?? 'Free',
      planId: user.planId ?? '',
      studioPlanName: user.studioPlanName ?? '',
      studioPlanId: user.studioPlanId ?? '',
      planExpiresAt: user.planExpiresAt,
      studioPlanExpiresAt: user.studioPlanExpiresAt,
      businessName: user.businessName ?? '',
      username: user.username ?? '',
      website: user.website ?? '',
      businessAddress: user.businessAddress ?? '',
      avatar: user.avatar ?? '',
      storageUsedBytes: Number(user.storageUsedBytes ?? 0),
      storageLimitGb: Number(user.storageLimitGb ?? 0),
      galleryLimit: Number(user.galleryLimit ?? 0),
      createdAt: user.createdAt,
    }]));

    const total = planCount + orderCount;
    return {
      items: pageItems.map((item) => ({ ...item, user: userMap.get(item.userId) ?? null })),
      page,
      limit,
      total,
      totalPages: Math.max(1, Math.ceil(total / limit)),
      stats: {
        totalPlanPurchases: totalPlanCount,
        totalStoreOrders: totalOrderCount,
        totalRecords: totalPlanCount + totalOrderCount,
        paidPlanRevenue: Number(paidPlanRevenue[0]?.total ?? 0),
        paidStoreRevenue: Number(paidOrderRevenue[0]?.total ?? 0),
        totalPaidRevenue: Number(paidPlanRevenue[0]?.total ?? 0) + Number(paidOrderRevenue[0]?.total ?? 0),
      },
    };
  }

  getMailTestStatus() {
    return this.mailService.getSmtpStatus();
  }

  async sendMailTest(emailValue: string) {
    const email = String(emailValue ?? '').trim().toLowerCase();
    if (email.length > 240 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      throw new BadRequestException('Enter a valid email address');
    }
    return this.mailService.sendTestEmail(email);
  }

  async clearUserPlan(userId: string) {
    const freePlan = await this.freePlanSettings.get();
    await this.userModel.updateOne(
      { _id: userId },
      {
        $set: {
          planName: 'Free',
          storageLimitGb: freePlan.storageGb,
          galleryLimit: 10,
          subdomainLimit: freePlan.subdomainLimit,
          aiImageMetadataLimit: 0,
          monthlyEmailLimit: freePlan.monthlyEmails,
          videoUploadLimitMinutes: 0,
          videoUploadQuality: 'hd',
          planFeatures: { marketingEmails: freePlan.monthlyEmails > 0 },
          monthlyEmailsUsed: 0,
          monthlyUsageKey: this.currentMonthKey(),
          aiImageMetadataUsed: 0,
          aiImageMetadataUsageKey: this.currentMonthKey(),
        },
        $unset: {
          planId: '',
          planActivatedAt: '',
          planBillingInterval: '',
          planExpiresAt: '',
        },
      },
    );
  }

  async userCapabilities(userId: string) {
    const user = await this.userModel
      .findById(userId)
      .select('planId planName planFeatures storageLimitGb galleryLimit subdomainLimit aiImageMetadataLimit aiImageMetadataUsed aiImageMetadataUsageKey monthlyEmailLimit videoUploadLimitMinutes videoUploadQuality')
      .lean();
    const aiUsageKey = this.currentMonthKey();
    const aiImageMetadataUsed = user?.aiImageMetadataUsageKey === aiUsageKey
      ? Math.max(0, Number(user.aiImageMetadataUsed ?? 0))
      : 0;

    // Always resolve paid-plan capabilities from the current master Plan document.
    // This self-heals users that were assigned before live plan propagation existed.
    if (user?.planId) {
      const plan = await this.planModel.findById(user.planId).lean();
      if (plan) {
        const features = this.normalizedPlanFeatures((plan.features ?? {}) as Record<string, boolean>);
        const current = {
          planName: plan.name,
          storageLimitGb: Number(plan.storageGb ?? 0),
          galleryLimit: Number(plan.galleryLimit ?? 0),
          subdomainLimit: Number(plan.subdomainLimit ?? 1),
          aiImageMetadataLimit: Number(plan.aiImageMetadataLimit ?? 0),
          monthlyEmailLimit: Number(plan.monthlyEmails ?? 0),
          videoUploadLimitMinutes: Number(plan.videoMinutes ?? 0),
          videoUploadQuality: plan.videoQuality ?? 'hd',
          planFeatures: features,
        };

        const previousFeatures = user.planFeatures ?? {};
        const changed = Object.entries(current).some(([key, value]) => key === "planFeatures"
          ? Object.keys(features).length !== Object.keys(previousFeatures).length || Object.entries(features).some(([feature, enabled]) => (previousFeatures as Record<string, unknown>)[feature] !== enabled)
          : (user as unknown as Record<string, unknown>)[key] !== value);
        if (changed) await this.userModel.updateOne({ _id: userId, planId: user.planId }, { $set: current });

        return {
          planName: current.planName,
          storageLimitGb: current.storageLimitGb,
          galleryLimit: current.galleryLimit,
          subdomainLimit: current.subdomainLimit,
          aiImageMetadataLimit: current.aiImageMetadataLimit,
          aiImageMetadataUsed,
          monthlyEmailLimit: current.monthlyEmailLimit,
          videoUploadLimitMinutes: current.videoUploadLimitMinutes,
          videoUploadQuality: current.videoUploadQuality,
          features: { ...features, marketingEmails: true },
        };
      }
    }

    return {
      planName: user?.planName ?? 'Free',
      storageLimitGb: user?.storageLimitGb ?? 0,
      galleryLimit: user?.galleryLimit ?? 10,
      subdomainLimit: user?.subdomainLimit ?? 1,
      aiImageMetadataLimit: user?.aiImageMetadataLimit ?? 0,
      aiImageMetadataUsed,
      monthlyEmailLimit: user?.monthlyEmailLimit ?? 0,
      videoUploadLimitMinutes: user?.videoUploadLimitMinutes ?? 0,
      videoUploadQuality: user?.videoUploadQuality ?? 'hd',
      features: { ...(user?.planFeatures ?? {}), marketingEmails: true },
    };
  }

  async addEmailUsage(userId: string, count: number) {
    const safeCount = Math.max(1, Number(count ?? 1));
    const monthKey = this.currentMonthKey();
    const user = await this.userModel.findById(userId).select('monthlyEmailLimit monthlyEmailsUsed monthlyUsageKey').lean();
    const limit = Number(user?.monthlyEmailLimit ?? 0);
    const used = user?.monthlyUsageKey === monthKey ? Number(user?.monthlyEmailsUsed ?? 0) : 0;
    await this.userModel.updateOne(
      { _id: userId },
      { $set: { monthlyUsageKey: monthKey, monthlyEmailsUsed: used + safeCount } },
    );
    return { monthlyEmailsUsed: used + safeCount, monthlyEmailLimit: limit };
  }

  async deleteCollection(id: string) {
    const collection = await this.collectionModel.findByIdAndDelete(id).lean();
    if (!collection) throw new NotFoundException('Collection not found');
    const images = await this.imageModel.find({ collectionId: id }).select('sizeBytes').lean();
    const reclaimedBytes = images.reduce((sum, img) => sum + Math.max(0, Number(img.sizeBytes ?? 0)), 0);
    await this.imageModel.deleteMany({ collectionId: id });
    await this.faceSearchService.deleteCollectionFaces(id);
    if (reclaimedBytes > 0 && collection.userId) {
      const user = await this.userModel.findById(collection.userId).select('storageUsedBytes').lean();
      const nextUsedBytes = Math.max(0, Number(user?.storageUsedBytes ?? 0) - reclaimedBytes);
      await this.userModel.updateOne({ _id: collection.userId }, { $set: { storageUsedBytes: nextUsedBytes } });
    }
    return collection;
  }

  async reindexCollectionFaces(id: string) {
    const collection = await this.collectionModel.findById(id).select('_id').lean();
    if (!collection) throw new NotFoundException('Collection not found');
    return this.faceSearchService.reindexCollectionFaces(id);
  }

  private async ensureUnique(phoneNumber: string, excludeId?: string) {
    const existing = await this.userModel.findOne({ phoneNumber }).lean();
    if (existing && existing._id.toString() !== excludeId) {
      throw new BadRequestException('User already exists');
    }
  }

  private async getRawStripeSettings() {
    const settings = await this.stripeSettingModel.findOneAndUpdate(
      { key: 'global' },
      { $setOnInsert: { key: 'global', enabled: false, publishableKey: '', secretKey: '', webhookSecret: '' } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    return settings.toObject();
  }

  private hideStripeSecrets(settings: any) {
    return {
      ...settings,
      secretKey: settings.secretKey ? '********' : '',
      webhookSecret: settings.webhookSecret ? '********' : '',
      hasSecretKey: Boolean(settings.secretKey),
      hasWebhookSecret: Boolean(settings.webhookSecret),
    };
  }

  private async getRawPayPalSettings() {
    const settings = await this.paypalSettingModel.findOneAndUpdate(
      { key: 'global' },
      { $setOnInsert: { key: 'global', enabled: false, environment: 'sandbox', clientId: '', clientSecret: '', webhookId: '' } },
      { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
    );
    return settings.toObject();
  }

  private hidePayPalSecrets(settings: any) {
    return { ...settings, clientSecret: settings.clientSecret ? '********' : '', hasClientSecret: Boolean(settings.clientSecret) };
  }

  private paypalConfig(settings: any): PayPalConfig {
    return {
      enabled: Boolean(settings?.enabled),
      environment: settings?.environment === 'live' ? 'live' : 'sandbox',
      clientId: String(settings?.clientId ?? '').trim(),
      clientSecret: String(settings?.clientSecret ?? '').trim(),
      webhookId: String(settings?.webhookId ?? '').trim(),
    };
  }

  private currentMonthKey() {
    return new Date().toISOString().slice(0, 7);
  }
}
