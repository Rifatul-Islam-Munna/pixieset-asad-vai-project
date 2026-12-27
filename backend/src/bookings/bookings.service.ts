import { BadRequestException, ConflictException, GoneException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import { InjectModel } from '@nestjs/mongoose';
import { randomBytes } from 'crypto';
import { Model, Types } from 'mongoose';
import { MailService } from 'src/mail/mail.service';
import { User, UserDocument } from 'src/user/entities/user.entity';
import { BookingCoworker, BookingCoworkerDocument } from './entities/booking-coworker.entity';
import { BookingEvent, BookingEventDocument } from './entities/booking-event.entity';
import { BookingService, BookingServiceDocument } from './entities/booking-service.entity';
import { BookingBusinessHour, BookingSetting, BookingSettingDocument } from './entities/booking-setting.entity';
import { BookingShareLink, BookingShareLinkDocument } from './entities/booking-share-link.entity';
import { BookingCollaborationInvitation, BookingCollaborationInvitationDocument } from './entities/booking-collaboration-invitation.entity';
import { StudioRecord, StudioRecordDocument } from '../studio/studio-record.entity';
import { Homepage, HomepageDocument } from 'src/homepage/entities/homepage.entity';
import { StudioSubscriptionService } from '../studio/studio-subscription.service';
import { validateWeddingPeople } from './studio-event-details';
import { eventRangeFilter, scheduledEventActivities } from './studio-activity-schedule';
import { eventCreatedHistory, eventUpdatedHistory } from './studio-event-history';
import { clientPaymentTotals, DEFAULT_CONTACT_METHODS, DEFAULT_MEETING_METHODS, DEFAULT_TASK_ROLES, normalizeClientPayments, normalizeMethodOptions, normalizeStudioEventDetails } from './studio-event-details';

@Injectable()
export class BookingsService {
  private readonly logger = new Logger(BookingsService.name);
  constructor(
    @InjectModel(BookingSetting.name) private readonly settingModel: Model<BookingSettingDocument>,
    @InjectModel(BookingService.name) private readonly serviceModel: Model<BookingServiceDocument>,
    @InjectModel(BookingCoworker.name) private readonly coworkerModel: Model<BookingCoworkerDocument>,
    @InjectModel(BookingEvent.name) private readonly eventModel: Model<BookingEventDocument>,
    @InjectModel(BookingShareLink.name) private readonly shareLinkModel: Model<BookingShareLinkDocument>,
    @InjectModel(BookingCollaborationInvitation.name) private readonly collaborationInvitationModel: Model<BookingCollaborationInvitationDocument>,
    @InjectModel(User.name) private readonly userModel: Model<UserDocument>,
    private readonly mailService: MailService,
    private readonly configService: ConfigService,
    @InjectModel(StudioRecord.name) private readonly studioRecordModel: Model<StudioRecordDocument>,
    @InjectModel(Homepage.name) private readonly homepageModel: Model<HomepageDocument>,
    private readonly subscriptions?:StudioSubscriptionService,
  ) {}

  async overview(userId: string, from?: string, to?: string) {
    const settings = await this.ensureSettings(userId);
    const owner = await this.userModel.findById(userId).select('_id username name businessName email avatar website businessAddress phoneNumber').lean();
    if (!owner) throw new NotFoundException('Account not found');
    const start = this.safeDate(from) ?? new Date(Date.now() - 45 * 86400000);
    const end = this.safeDate(to) ?? new Date(Date.now() + 370 * 86400000);
    const [services, coworkers, events, shareLinks, homepage, recipientInvitations, templates] = await Promise.all([
      this.serviceModel.find({ userId }).sort({ active: -1, createdAt: 1 }).lean(),
      this.coworkerModel.find({ userId }).sort({ active: -1, name: 1 }).lean(),
      this.eventModel.find({ userId, ...eventRangeFilter(start,end) }).sort({ startAt: 1 }).lean(),
      this.shareLinkModel.find({ userId }).sort({ createdAt: -1 }).limit(200).lean(),
      this.homepageModel.findOne({ userId }).select('brandName logoUrl website email phone address socialLinks').lean(),
      this.collaborationInvitationModel.find({
        recipientUserId: userId,
        status: { $in: ['pending', 'accepted'] },
        $or: [{ recipientType: 'member' }, { recipientType: { $exists: false } }],
      }).sort({ createdAt: -1 }).limit(200).lean(),
      this.studioRecordModel.find({
        userId, kind: 'templates', status: 'active',
        type: { $in: ['contract', 'invoice', 'questionnaire', 'quote', 'collaborator-member', 'collaborator-external'] },
      }).select('_id title type description details currency').sort({ createdAt: -1 }).limit(200).lean(),
    ]);
    const ownerInvitations = events.length
      ? await this.collaborationInvitationModel.find({
        ownerUserId: userId,
        eventId: { $in: events.map((event) => String(event._id)) },
        status: { $in: ['pending', 'accepted', 'declined', 'sent', 'failed'] },
      }).lean()
      : [];

    const coworkerEmails = [...new Set(coworkers.map((person) => this.email(person.email)).filter(Boolean))];
    const platformAccounts = coworkerEmails.length
      ? await this.userModel.find({ email: { $in: coworkerEmails }, _id: { $ne: userId } }).select('email').lean()
      : [];
    const platformEmails = new Set(platformAccounts.map((account) => this.email(account.email)));
    const enrichedCoworkers = coworkers.map((person) => ({
      ...person,
      platformMember: Boolean(this.email(person.email) && platformEmails.has(this.email(person.email))),
    }));

    const incomingConditions = recipientInvitations.map((invitation) => ({
      _id: invitation.eventId,
      userId: invitation.ownerUserId,
    }));
    const incomingEvents = incomingConditions.length
      ? await this.eventModel.find({ $or: incomingConditions }).lean()
      : [];
    const incomingEventById = new Map(incomingEvents.map((event) => [String(event._id), event]));
    const ownerIds = [...new Set(recipientInvitations.map((invitation) => invitation.ownerUserId))];
    const invitationOwners = ownerIds.length
      ? await this.userModel.find({ _id: { $in: ownerIds } }).select('_id name businessName').lean()
      : [];
    const ownerById = new Map(invitationOwners.map((account) => [String(account._id), account]));
    const colorPalette = ['#6652bd', '#167f83', '#a64e78', '#a56a2b', '#3f72a5', '#64813b'];
    const sharedColorFor = (ownerId: string) => {
      const hash = [...ownerId].reduce((total, character) => total + character.charCodeAt(0), 0);
      return colorPalette[hash % colorPalette.length];
    };
    const invitationOwnerName = (ownerId: string) => {
      const account = ownerById.get(ownerId);
      return account?.businessName || account?.name || 'Gallerista studio';
    };

    const pendingInvitations = recipientInvitations
      .filter((invitation) => invitation.status === 'pending')
      .map((invitation) => {
        const event = incomingEventById.get(String(invitation.eventId));
        if (!event || event.status === 'cancelled') return null;
        return {
          _id: String(invitation._id),
          eventId: String(event._id),
          eventTitle: event.title,
          eventType: event.eventType,
          ownerName: invitationOwnerName(invitation.ownerUserId),
          startAt: event.startAt,
          endAt: event.endAt,
          location: event.location || '',
          description: event.description || '',
          invitedAt: invitation.invitedAt,
        };
      })
      .filter(Boolean);

    const sharedEvents = recipientInvitations
      .filter((invitation) => invitation.status === 'accepted')
      .map((invitation) => {
        const event = incomingEventById.get(String(invitation.eventId));
        if (!event || new Date(event.startAt).getTime() >= end.getTime() ||
          new Date(event.endAt).getTime() <= start.getTime()) return null;
        const ownerName = invitationOwnerName(invitation.ownerUserId);
        return {
          ...event,
          _id: String(event._id),
          userId: '',
          shared: true,
          sharedBy: ownerName,
          sharedColor: sharedColorFor(invitation.ownerUserId),
          invitationId: String(invitation._id),
          notes: '',
          intakeResponses: {},
          clientEmail: '',
          clientPhone: '',
          contactId: '',
          projectId: '',
          relatedEventId: '',
          serviceId: '',
          coworkerIds: [],
          collaboratorPayments: [],
          participants: [],
          studioDetails: undefined,
          history: undefined,
          clientPayments: undefined,
          sourceAppointmentId: undefined,
          amount: 0,
          depositAmount: 0,
          paymentStatus: 'unpaid',
          currency: 'EUR',
          source: 'shared',
        };
      })
      .filter((sharedEvent): sharedEvent is NonNullable<typeof sharedEvent> => sharedEvent !== null);

    const statusesByEvent = new Map<string, Array<{
      coworkerId: string; recipientName: string; recipientEmail: string;
      recipientType: 'member' | 'external';
      status: 'pending' | 'accepted' | 'declined' | 'sent' | 'failed';
      emailStatus: 'pending' | 'sent' | 'failed'; emailError?: string;
    }>>();
    for (const invitation of ownerInvitations) {
      const eventId = String(invitation.eventId);
      const list = statusesByEvent.get(eventId) || [];
      list.push({
        coworkerId: String(invitation.coworkerId),
        recipientName: invitation.recipientName || invitation.recipientEmail,
        recipientEmail: invitation.recipientEmail,
        recipientType: invitation.recipientType || 'member',
        status: invitation.status as 'pending' | 'accepted' | 'declined' | 'sent' | 'failed',
        emailStatus: invitation.emailStatus || 'pending',
        emailError: invitation.emailError || '',
      });
      statusesByEvent.set(eventId, list);
    }
    const calendarActivities = events.flatMap(event=>scheduledEventActivities(event,this.safeTimeZone(settings.timezone),start,end));
    const ownEvents = events.filter(event=>new Date(event.startAt)<end&&new Date(event.endAt)>start).map((event) => ({
      ...event,
      collaboratorStatuses: statusesByEvent.get(String(event._id)) || [],
    }));
    const calendarEvents = [...ownEvents, ...sharedEvents].sort(
      (left, right) => new Date(left.startAt).getTime() - new Date(right.startAt).getTime(),
    );
    const publicIdentifier = owner.username || owner._id.toString();
    return {
      settings,
      services,
      coworkers: enrichedCoworkers,
      events: calendarEvents,
      calendarActivities,
      invitations: pendingInvitations,
      templates,
      shareLinks: shareLinks.map((item) => ({ ...item, url: this.shareLinkUrl(publicIdentifier, item.token) })),
      publicIdentifier,
      owner: {
        name: homepage?.brandName || owner.businessName || owner.name,
        username: owner.username,
        avatar: homepage?.logoUrl || owner.avatar,
        website: homepage?.website || owner.website || '',
        email: homepage?.email || owner.email || '',
        phoneNumber: homepage?.phone || owner.phoneNumber || '',
        businessAddress: homepage?.address || owner.businessAddress || '',
        socialLinks: homepage?.socialLinks || {},
      },
    };
  }

  async workflowReport(userId: string) {
    const realEvents = { userId, kind: 'event', isBlock: { $ne: true }, title: { $ne: 'Blocked time' }, status: { $in: ['confirmed','in-progress','completed'] } };
    const [types, repeats, sources] = await Promise.all([
      this.eventModel.aggregate([
        { $match: realEvents },
        { $group: { _id: { type: '$eventType', currency: '$currency' }, events: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status','completed'] },1,0] } }, bookedValue: { $sum: '$amount' } } },
        { $sort: { events: -1, '_id.type': 1 } }, { $limit: 100 },
      ]),
      this.eventModel.aggregate([
        { $match: { ...realEvents, contactId: { $type: 'string', $ne: '' } } },
        { $group: { _id: '$contactId', visits: { $sum: 1 } } },
        { $group: { _id: null, linkedClients: { $sum: 1 }, returningClients: { $sum: { $cond: [{ $gt: ['$visits',1] },1,0] } } } },
      ]),
      this.studioRecordModel.aggregate([
        { $match: { userId, kind: 'contacts', 'details.contactMethod': { $type: 'string', $ne: '' } } },
        { $group: { _id: '$details.contactMethod', count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } }, { $limit: 50 },
      ]),
    ]);
    return { types: types.map(row=>({ eventType: row._id.type || 'Other', currency: row._id.currency || 'EUR', events: row.events, completed: row.completed, bookedValue: row.bookedValue || 0 })), linkedClients: repeats[0]?.linkedClients || 0, returningClients: repeats[0]?.returningClients || 0, sources: sources.map(row=>({ method:row._id, count:row.count })) };
  }

  async yearlyWorkflowReport(userId: string, input?: string) {
    const settings = await this.settingModel.findOne({ userId }).select('timezone').lean();
    const timezone = this.safeTimeZone(settings?.timezone || 'UTC');
    const now = new Date();
    const currentYear = Number(new Intl.DateTimeFormat('en-US', { year: 'numeric', timeZone: timezone }).format(now));
    const year = input === undefined ? currentYear : Number(input);
    if (!Number.isInteger(year) || year < 1900 || year > 2100 || (input !== undefined && !/^\d{4}$/.test(input))) {
      throw new BadRequestException('Invalid report year');
    }
    const today=new Intl.DateTimeFormat('en-CA',{timeZone:timezone,year:'numeric',month:'2-digit',day:'2-digit'}).format(now);
    const previous = year - 1;
    const lower = new Date(Date.UTC(previous, 0, 1) - 86400000);
    const upper = new Date(Date.UTC(year + 1, 0, 1) + 86400000);
    const base = { userId, isBlock: { $ne: true }, title: { $ne: 'Blocked time' } };
    const real = { kind: 'event', status: { $in: ['confirmed', 'in-progress', 'completed'] } };
    const appointment = { kind: 'booking', status: { $ne: 'cancelled' } };
    const valid = { $or: [real, appointment] };
    const paid = { $cond: [
      { $isArray: '$clientPayments' },
      { $sum: { $map: { input: '$clientPayments', as: 'payment', in: { $cond: [{ $eq: ['$$payment.status', 'paid'] }, { $ifNull: ['$$payment.amount', 0] }, 0] } } } },
      { $cond: [{ $eq: ['$paymentStatus', 'paid'] }, { $ifNull: ['$amount', 0] }, { $cond: [{ $eq: ['$paymentStatus', 'deposit'] }, { $ifNull: ['$depositAmount', 0] }, 0] }] },
    ] };
    const [eventResults, contactResults, attentionResults, undatedTasks] = await Promise.all([
      this.eventModel.aggregate([
        { $match: { ...base, kind:{$in:['event','booking']}, startAt: { $gte: lower, $lt: upper } } },
        { $addFields: { reportYear: { $year: { date: '$startAt', timezone } }, reportMonth: { $month: { date: '$startAt', timezone } } } },
        { $match: { reportYear: { $in: [year, previous] } } },
        { $facet: {
          monthly: [{ $match:valid },{ $group: { _id: { year: '$reportYear', month: '$reportMonth', kind: '$kind' }, count: { $sum: 1 } } }],
          types: [
            { $match: { ...real, reportYear: year } },
            { $group: { _id: { type: '$eventType', currency: '$currency' }, events: { $sum: 1 }, completed: { $sum: { $cond: [{ $eq: ['$status', 'completed'] }, 1, 0] } }, bookedValue: { $sum: '$amount' } } },
            { $sort: { events: -1, '_id.type': 1 } },
          ],
          statusCounts:[{$match:{reportYear:year}},{$group:{_id:{kind:'$kind',status:'$status'},count:{$sum:1}}},{$sort:{'_id.kind':1,'_id.status':1}}],
          finance:[{$match:{...real,reportYear:year}},{$group:{_id:{$ifNull:['$currency','EUR']},booked:{$sum:{$ifNull:['$amount',0]}},received:{$sum:paid},outstanding:{$sum:{$max:[0,{$subtract:[{$ifNull:['$amount',0]},paid]}]}}}},{$sort:{_id:1}}],
          repeats: [
            { $match: { ...real, reportYear: year, contactId: { $type: 'string', $ne: '' } } },
            { $group: { _id: '$contactId', visits: { $sum: 1 } } },
            { $group: { _id: null, linkedClients: { $sum: 1 }, returningClients: { $sum: { $cond: [{ $gt: ['$visits', 1] }, 1, 0] } } } },
          ],
          converted: [
            { $match: { ...appointment, reportYear: year } },
            { $lookup: { from: this.eventModel.collection.name, let: { appointmentId: { $toString: '$_id' } }, pipeline: [
              { $match: { ...base, ...real, $expr: { $eq: ['$sourceAppointmentId', '$$appointmentId'] } } },
              { $limit: 1 }, { $project: { _id: 1 } },
            ], as: 'convertedEvents' } },
            { $match: { 'convertedEvents.0': { $exists: true } } },
            { $count: 'count' },
          ],
        } },
      ]),
      this.studioRecordModel.aggregate([
        { $match: { userId, kind: { $in: ['contacts','communications'] } } },
        { $project: {
          kind:1,
          method: '$details.contactMethod',
          reportDate: { $cond: [
            { $regexMatch: { input: { $convert: { input: '$details.contactDate', to: 'string', onError: '', onNull: '' } }, regex: /^\d{4}-\d{2}-\d{2}$/ } },
            '$details.contactDate',
            { $dateToString: { date: { $ifNull: ['$date', '$createdAt'] }, format: '%Y-%m-%d', timezone } },
          ] },
        } },
        { $match: { reportDate: { $gte: previous + '-01-01', $lt: (year + 1) + '-01-01' } } },
        { $facet: {
          totals: [{ $match:{kind:'contacts'} },{ $group: { _id: { $substrBytes: ['$reportDate', 0, 4] }, count: { $sum: 1 } } }],
          communicationTotals:[{ $match:{kind:'communications'} },{ $group:{_id:{$substrBytes:['$reportDate',0,4]},count:{$sum:1}} }],
          communicationMonthly:[{$match:{kind:'communications'}},{$group:{_id:{year:{$substrBytes:['$reportDate',0,4]},month:{$substrBytes:['$reportDate',5,2]}},count:{$sum:1}}}],
          communicationConverted:[
            {$match:{kind:'communications',reportDate:{$gte:year+'-01-01',$lt:(year+1)+'-01-01'}}},
            {$lookup:{from:this.eventModel.collection.name,let:{communicationId:{$toString:'$_id'}},pipeline:[{$match:{...base,...appointment,$expr:{$eq:['$studioDetails.sourceCommunicationId','$$communicationId']}}},{$limit:1},{$project:{_id:1}}],as:'linkedAppointments'}},
            {$match:{'linkedAppointments.0':{$exists:true}}},{$count:'count'},
          ],
          communicationSources:[{$match:{kind:'communications',reportDate:{$gte:year+'-01-01',$lt:(year+1)+'-01-01'},method:{$type:'string',$ne:''}}},{$group:{_id:'$method',count:{$sum:1}}},{$sort:{count:-1,_id:1}}],
          converted: [
            { $match: { kind:'contacts',reportDate: { $gte: year + '-01-01', $lt: (year + 1) + '-01-01' } } },
            { $lookup: { from: this.eventModel.collection.name, let: { contactId: { $toString: '$_id' } }, pipeline: [
              { $match: { ...base, ...appointment, $expr: { $eq: ['$contactId', '$contactId'] } } },
              { $limit: 1 }, { $project: { _id: 1 } },
            ], as: 'linkedAppointments' } },
            { $match: { 'linkedAppointments.0': { $exists: true } } }, { $count: 'count' },
          ],
          sources: [
            { $match: { kind:'contacts',reportDate: { $gte: year + '-01-01', $lt: (year + 1) + '-01-01' }, method: { $type: 'string', $ne: '' } } },
            { $group: { _id: '$method', count: { $sum: 1 } } }, { $sort: { count: -1, _id: 1 } },
          ],
        } },
      ]),
      this.eventModel.aggregate([
        { $match: { ...base, ...real } },
        { $facet: {
          balances: [
            { $project: { currency: { $ifNull: ['$currency', 'EUR'] }, balance: { $max: [0, { $subtract: [{ $ifNull: ['$amount', 0] }, paid] }] } } },
            { $group: { _id: '$currency', amount: { $sum: '$balance' } } },
            { $match: { amount: { $gt: 0 } } }, { $sort: { _id: 1 } },
          ],
          overduePayments:[
            {$unwind:'$clientPayments'},
            {$match:{'clientPayments.status':'pending','clientPayments.date':{$gt:'',$lt:today}}},
            {$group:{_id:{$ifNull:['$currency','EUR']},amount:{$sum:'$clientPayments.amount'}}},{$match:{amount:{$gt:0}}},{$sort:{_id:1}},
          ],
          unassignedTasks:[
            {$match:{status:{$in:['confirmed','in-progress']},startAt:{$gte:now,$lt:new Date(now.getTime()+30*86400000)}}},
            {$lookup:{from:this.studioRecordModel.collection?.name||'studiorecords',let:{eventId:{$toString:'$_id'}},pipeline:[{$match:{userId,kind:'todos',status:{$ne:'done'},archived:{$ne:true},$expr:{$eq:['$details.eventId','$$eventId']},'details.coworkerId':{$in:['',null]}}},{$count:'count'}],as:'unassignedJobs'}},
            {$group:{_id:null,count:{$sum:{$ifNull:[{$arrayElemAt:['$unassignedJobs.count',0]},0]}}}},
          ],
          undatedEvents:[{$match:{status:{$in:['confirmed','in-progress']},startAt:{$gte:now},'studioDetails.activities':{$elemMatch:{date:{$in:['',null]},status:{$ne:'completed'}}}}},{$count:'count'}],
          unassigned: [
            { $match: { status: 'confirmed', startAt: { $gte: now, $lt: new Date(now.getTime() + 30 * 86400000) }, 'coworkerIds.0': { $exists: false } } },
            { $count: 'count' },
          ],
          unpriced: [
            { $match: { status: {$in:['confirmed','in-progress']}, startAt: { $gte: now }, $or: [{ amount: { $lte: 0 } }, { amount: { $exists: false } }] } },
            { $count: 'count' },
          ],
        } },
      ]),
      this.studioRecordModel.countDocuments({ userId, kind: 'todos', status: { $ne: 'done' }, dueDate: null, archived: { $ne: true } }),
    ]);
    const event = eventResults[0] || {};
    const contacts = contactResults[0] || {};
    const attention = attentionResults[0] || {};
    const monthly = Array.from({ length: 12 }, (_, i) => ({ month: i + 1, events: 0, previousEvents: 0, appointments: 0, previousAppointments: 0, communications:0, previousCommunications:0 }));
    for (const row of event.monthly || []) {
      const month = monthly[row._id.month - 1];
      if (!month) continue;
      if (row._id.kind === 'event') {
        if (row._id.year === year) month.events = row.count; else month.previousEvents = row.count;
      } else {
        if (row._id.year === year) month.appointments = row.count; else month.previousAppointments = row.count;
      }
    }
    for(const row of contacts.communicationMonthly||[]){const month=monthly[Number(row._id.month)-1];if(month){if(Number(row._id.year)===year)month.communications=row.count;else month.previousCommunications=row.count;}}
    const totals = { communications:0,previousCommunications:0,convertedCommunications:contacts.communicationConverted?.[0]?.count||0,contacts: 0, previousContacts: 0, events: 0, previousEvents: 0, appointments: 0, previousAppointments: 0, convertedContacts: contacts.converted?.[0]?.count || 0, convertedAppointments: event.converted?.[0]?.count || 0 };
    for (const row of contacts.totals || []) {
      if (Number(row._id) === year) totals.contacts = row.count; else totals.previousContacts = row.count;
    }
    for(const row of contacts.communicationTotals||[]){if(Number(row._id)===year)totals.communications=row.count;else totals.previousCommunications=row.count;}
    for (const month of monthly) {
      totals.events += month.events; totals.previousEvents += month.previousEvents;
      totals.appointments += month.appointments; totals.previousAppointments += month.previousAppointments;
    }
    return {
      year, timezone, totals, monthly,
      statusCounts:(event.statusCounts||[]).map(row=>({kind:row._id.kind,status:row._id.status,count:row.count})),
      finance:(event.finance||[]).map(row=>({currency:row._id,booked:Math.round(row.booked*100)/100,received:Math.round(row.received*100)/100,outstanding:Math.round(row.outstanding*100)/100})),
      types: (event.types || []).map(row => ({ eventType: row._id.type || 'Other', currency: row._id.currency || 'EUR', events: row.events, completed: row.completed, bookedValue: row.bookedValue || 0 })),
      linkedClients: event.repeats?.[0]?.linkedClients || 0,
      returningClients: event.repeats?.[0]?.returningClients || 0,
      sources: (contacts.sources || []).map(row => ({ method: row._id, count: row.count })),
      communicationSources:(contacts.communicationSources||[]).map(row=>({method:row._id,count:row.count})),
      attention: { overduePayments:(attention.overduePayments||[]).map(row=>({currency:row._id,amount:Math.round(row.amount*100)/100})),unassignedTasks:attention.unassignedTasks?.[0]?.count||0,undatedEvents:attention.undatedEvents?.[0]?.count||0,balances: (attention.balances || []).map(row => ({ currency: row._id, amount: Math.round(row.amount * 100) / 100 })), unassigned: attention.unassigned?.[0]?.count || 0, unpriced: attention.unpriced?.[0]?.count || 0, undatedTasks },
    };
  }

  async workflowOptions(userId: string) {
    const setting = await this.ensureSettings(userId);
    return { contactMethods: setting.contactMethods ?? DEFAULT_CONTACT_METHODS, meetingMethods: setting.meetingMethods ?? DEFAULT_MEETING_METHODS,taskRoles:setting.taskRoles??DEFAULT_TASK_ROLES };
  }

  async updateWorkflowOptions(userId: string, body: Record<string, unknown>) {
    const patch: Record<string, unknown> = {};
    if (body.contactMethods !== undefined) patch.contactMethods = normalizeMethodOptions(body.contactMethods);
    if (body.meetingMethods !== undefined) patch.meetingMethods = normalizeMethodOptions(body.meetingMethods);
    if(body.taskRoles!==undefined)patch.taskRoles=normalizeMethodOptions(body.taskRoles);
    await this.ensureSettings(userId);
    if (Object.keys(patch).length) await this.settingModel.updateOne({ userId }, { $set: patch });
    return this.workflowOptions(userId);
  }

  async updateSettings(userId: string, body: Record<string, unknown>) {
    const current = await this.ensureSettings(userId);
    const patch: Record<string, unknown> = {};
    if (body.enabled !== undefined) patch.enabled = this.bool(body.enabled);
    if (body.autoConfirm !== undefined) patch.autoConfirm = this.bool(body.autoConfirm);
    if (body.timezone !== undefined) patch.timezone = this.safeTimeZone(body.timezone);
    if (body.minNoticeHours !== undefined) patch.minNoticeHours = this.clampNumber(body.minNoticeHours, 0, 720, current.minNoticeHours);
    if (body.maxAdvanceDays !== undefined) patch.maxAdvanceDays = this.clampNumber(body.maxAdvanceDays, 1, 730, current.maxAdvanceDays);
    if (body.slotIntervalMinutes !== undefined) patch.slotIntervalMinutes = this.clampNumber(body.slotIntervalMinutes, 5, 240, current.slotIntervalMinutes);
    if (body.confirmationMessage !== undefined) patch.confirmationMessage = this.text(body.confirmationMessage, 600) || 'Thanks! Your booking request has been received.';
    if (body.welcomeMessage !== undefined) patch.welcomeMessage = this.text(body.welcomeMessage, 500) || 'Welcome to my booking site. Please follow the instructions to book a session.';
    for (const field of ['showSocialLinks', 'showWebsite', 'showContactEmail', 'showPhoneNumber', 'showBusinessAddress']) {
      if (body[field] !== undefined) patch[field] = this.bool(body[field]);
    }
    if (Array.isArray(body.businessHours)) patch.businessHours = this.businessHours(body.businessHours);
    return this.settingModel.findOneAndUpdate({ userId }, { $set: patch }, { returnDocument: 'after', upsert: true }).lean();
  }

  private async sendStudioEmail(userId: string, payload: { to: string; subject: string; text: string; html?: string; replyTo?: string }, meta: { sourceKind: string; sourceId?: string; sourceTitle?: string }) {
    const attemptedAt = new Date().toISOString();
    const log = await this.studioRecordModel.create({
      userId, kind: 'messages', title: payload.subject, status: 'sending', type: 'outbound',
      email: payload.to, description: payload.text,
      details: { channel: 'smtp', sourceKind: meta.sourceKind, sourceId: meta.sourceId || '',
        sourceTitle: meta.sourceTitle || '', attemptedAt, smtpStatus: 'sending' },
    });
    let reservation:string|undefined;
    try {
      reservation=await this.subscriptions?.reserveEmail(userId);
      const result = await this.mailService.send(payload);
      if (!result.sent && reservation) { await this.subscriptions?.releaseEmail(userId,reservation); reservation=undefined; }
      log.status = result.sent ? 'sent' : 'failed';
      log.details = { ...log.details, smtpStatus: result.sent ? 'accepted' : 'failed',
        acceptedBySmtp: Boolean(result.sent), messageId: result.messageId || '',
        ...(result.sent ? { sentAt: new Date().toISOString() } : { error: result.reason || 'SMTP_SEND_FAILED', failedAt: new Date().toISOString() }) };
      await log.save().catch((error) => this.logger.error('Could not update Studio email log ' + String(log._id) + ': ' + (error instanceof Error ? error.message : String(error))));
      return result;
    } catch (error) {
      if (reservation) await this.subscriptions?.releaseEmail(userId,reservation);
      const reason = error instanceof Error ? error.message : 'SMTP_SEND_FAILED';
      log.status = 'failed';
      log.details = { ...log.details, smtpStatus: 'failed', error: reason, failedAt: new Date().toISOString() };
      await log.save().catch(() => undefined);
      this.logger.error('Studio email failed for ' + payload.to + ': ' + reason);
      return { sent: false, reason: error instanceof BadRequestException ? reason : 'SMTP_SEND_FAILED', messageId: '' };
    }
  }

  async createShareLink(userId: string, body: Record<string, unknown>) {
    const owner = await this.userModel
      .findById(userId)
      .select('_id username name businessName email')
      .lean();
    if (!owner) throw new NotFoundException('Account not found');

    let recipientName = this.text(body.recipientName, 120);
    const rawRecipientEmail = this.text(body.recipientEmail, 180);
    let recipientEmail = rawRecipientEmail ? this.email(rawRecipientEmail) : '';
    if (rawRecipientEmail && !recipientEmail)
      throw new BadRequestException('Enter a valid recipient email');
    const contactId = this.text(body.contactId, 80);
    if (contactId) {
      this.objectId(contactId, 'Client contact');
      const contact = await this.studioRecordModel
        .findOne({ _id: contactId, userId, kind: 'contacts' })
        .select('_id title email')
        .lean();
      if (!contact) throw new NotFoundException('Client contact not found');
      recipientName = this.text(contact.title, 120) || recipientName;
      // Prefer the saved contact email. If the contact has none, allow the owner to supply one for this invitation.
      recipientEmail = this.email(contact.email) || recipientEmail;
      if (!recipientEmail) throw new BadRequestException('Add an email address to this contact before creating an invitation');
    }
    const shouldSendEmail = this.bool(body.sendEmail);
    if (shouldSendEmail && !recipientEmail)
      throw new BadRequestException('Enter the client email address before sending the invitation');

    const serviceId = this.text(body.serviceId, 80);
    let serviceName = '';
    if (serviceId) {
      this.objectId(serviceId, 'Booking type');
      const service = await this.serviceModel
        .findOne({ _id: serviceId, userId, active: true })
        .select('_id name')
        .lean();
      if (!service) throw new NotFoundException('Booking type not found');
      serviceName = service.name;
    }

    const expiresAt = this.safeDate(body.expiresAt) ?? new Date(Date.now() + 7 * 86400000);
    if (expiresAt.getTime() <= Date.now() + 60000)
      throw new BadRequestException('Expiry must be at least one minute in the future');
    if (expiresAt.getTime() > Date.now() + 366 * 86400000)
      throw new BadRequestException('Booking links can expire up to one year from now');

    const token = randomBytes(24).toString('hex');
    const link = await this.shareLinkModel.create({
      userId,
      token,
      recipientName,
      recipientEmail,
      contactId,
      serviceId,
      serviceName,
      expiresAt,
      bookingEventId: '',
    });
    const identifier = owner.username || owner._id.toString();
    const url = this.shareLinkUrl(identifier, token, body.frontendOrigin);
    let emailSent = false;
    let emailError = '';
    if (shouldSendEmail && recipientEmail) {
      const business = owner.businessName || owner.name || 'Studio';
      const expiryText = expiresAt.toLocaleString();
      const result = await this.sendStudioEmail(userId, {
        to: recipientEmail,
        replyTo: this.email(owner.email) || undefined,
        subject: `${business}: booking invitation`,
        text: `${recipientName ? `Hi ${recipientName},\n\n` : ''}${business} invited you to book${serviceName ? ` ${serviceName}` : ' a session'}.\n\nBook here: ${url}\n\nThis private link expires ${expiryText} and can be used for one booking.`,
      }, { sourceKind: 'booking-invitation', sourceId: String(link._id), sourceTitle: serviceName || 'Private booking invitation' });
      emailSent = Boolean(result.sent);
      emailError = result.sent ? '' : result.reason || 'SMTP_SEND_FAILED';
    }
    return { ...link.toObject(), url, emailSent, emailError };
  }

  async sendShareLinkEmail(userId: string, id: string, requestedOrigin?: string) {
    this.objectId(id, 'Booking link');
    const link = await this.shareLinkModel.findOne({ _id: id, userId }).lean();
    if (!link) throw new NotFoundException('Booking invitation not found');
    if (!link.recipientEmail) throw new BadRequestException('This invitation has no client email address');
    if (link.bookingEventId) throw new BadRequestException('This invitation has already been used');
    if (new Date(link.expiresAt).getTime() <= Date.now()) throw new BadRequestException('This invitation has expired');
    const owner = await this.userModel.findById(userId).select('_id username name businessName email').lean();
    if (!owner) throw new NotFoundException('Account not found');
    const recipientEmail = this.email(link.recipientEmail);
    if (!recipientEmail) throw new BadRequestException('The saved client email address is invalid');
    const identifier = owner.username || owner._id.toString();
    const url = this.shareLinkUrl(identifier, link.token, requestedOrigin);
    const business = owner.businessName || owner.name || 'Studio';
    const expiryText = new Date(link.expiresAt).toLocaleString();
    const result = await this.sendStudioEmail(userId, {
      to: recipientEmail,
      replyTo: this.email(owner.email) || undefined,
      subject: `${business}: booking invitation`,
      text: (link.recipientName ? 'Hi ' + link.recipientName + ',' + String.fromCharCode(10) + String.fromCharCode(10) : '') +
        business + ' invited you to book ' + (link.serviceName || 'a session') + '.' +
        String.fromCharCode(10) + String.fromCharCode(10) + 'Book here: ' + url +
        String.fromCharCode(10) + String.fromCharCode(10) +
        'This private link expires ' + expiryText + ' and can be used for one booking.',
    }, { sourceKind: 'booking-invitation', sourceId: id, sourceTitle: link.serviceName || 'Private booking invitation' });
    return { emailSent: Boolean(result.sent), emailError: result.sent ? '' : result.reason || 'SMTP_SEND_FAILED', messageId: result.messageId || '', url };
  }

  async deleteShareLink(userId: string, id: string) {
    this.objectId(id, 'Booking link');
    const item = await this.shareLinkModel.findOneAndDelete({ _id: id, userId }).lean();
    if (!item) throw new NotFoundException('Booking link not found');
    return { deleted: true, id };
  }

  async createService(userId: string, body: Record<string, unknown>) {
    const data = this.servicePayload(body);
    if (!data.name) throw new BadRequestException('Booking type name is required');
    const createService = async()=>this.serviceModel.create({userId,...data});
    const created = this.subscriptions ? await this.subscriptions.withRecordQuota(userId,'products',createService) : await createService();
    return created.toObject();
  }

  async updateService(userId: string, id: string, body: Record<string, unknown>) {
    this.objectId(id, 'Booking type');
    const data = this.servicePayload(body, true);
    const item = await this.serviceModel.findOneAndUpdate({ _id: id, userId }, { $set: data }, { returnDocument: 'after' }).lean();
    if (!item) throw new NotFoundException('Booking type not found');
    return item;
  }

  async deleteService(userId: string, id: string) {
    this.objectId(id, 'Booking type');
    const item = await this.serviceModel.findOneAndDelete({ _id: id, userId }).lean();
    if (!item) throw new NotFoundException('Booking type not found');
    return { deleted: true, id };
  }

  async createCoworker(userId: string, body: Record<string, unknown>) {
    const data = this.coworkerPayload(body);
    if (!data.name) throw new BadRequestException('Co-worker name is required');
    if (!data.email) throw new BadRequestException('Co-worker email is required');
    const created = (await this.coworkerModel.create({ userId, ...data })).toObject();
    const platformAccount = data.email
      ? await this.userModel.findOne({ email: data.email, _id: { $ne: userId } }).select('_id').lean()
      : null;
    return { ...created, platformMember: Boolean(platformAccount) };
  }

  async updateCoworker(userId: string, id: string, body: Record<string, unknown>) {
    this.objectId(id, 'Co-worker');
    const data = this.coworkerPayload(body, true);
    const item = await this.coworkerModel.findOneAndUpdate({ _id: id, userId }, { $set: data }, { returnDocument: 'after' }).lean();
    if (!item) throw new NotFoundException('Co-worker not found');
    const assignedEvents = await this.eventModel.find({ userId, coworkerIds: id }).lean();
    for (const event of assignedEvents) {
      await this.syncEventInvitations(userId, event).catch((error) =>
        this.logger.warn('Could not refresh event collaboration invitation: ' + String(error)));
    }
    const platformAccount = item.email
      ? await this.userModel.findOne({ email: item.email, _id: { $ne: userId } }).select('_id').lean()
      : null;
    return { ...item, platformMember: Boolean(platformAccount) };
  }

  async deleteCoworker(userId: string, id: string) {
    this.objectId(id, 'Co-worker');
    const assignedEvents = await this.eventModel.find({ userId, coworkerIds: id }).lean();
    const item = await this.coworkerModel.findOneAndDelete({ _id: id, userId }).lean();
    if (!item) throw new NotFoundException('Co-worker not found');
    await Promise.all([
      this.serviceModel.updateMany({ userId }, { $pull: { coworkerIds: id } }),
      this.eventModel.updateMany({ userId }, { $pull: { coworkerIds: id, collaboratorPayments: { coworkerId: id } } }),
    ]);
    for (const event of assignedEvents) {
      const coworkerIds = (event.coworkerIds || []).map(String).filter((coworkerId) => coworkerId !== id);
      await this.syncEventInvitations(userId, { ...event, coworkerIds }).catch((error) =>
        this.logger.warn('Could not revoke removed collaborator invitation: ' + String(error)));
    }
    return { deleted: true, id };
  }

  async createEvent(userId: string, body: Record<string, unknown>) {
    const data = this.eventPayload(body);
    await this.prepareActivitySchedule(userId,data);
    if(data.kind==='event'&&!data.isBlock&&body.studioDetails!==undefined)validateWeddingPeople(data.eventType,data.studioDetails);
    data.depositAmount = Math.min(Number(data.depositAmount || 0), Number(data.amount || 0));
    this.applyClientPayments(data);
    if (body.sourceAppointmentId !== undefined) {
      const sourceId = this.text(body.sourceAppointmentId, 80);
      this.objectId(sourceId, 'Appointment');
      if (data.kind !== 'event' || !(await this.eventModel.exists({ _id: sourceId, userId, kind: 'booking', status: { $ne: 'cancelled' } })))
        throw new BadRequestException('Select a valid appointment from this studio');
      if (await this.eventModel.exists({ userId, sourceAppointmentId: sourceId })) throw new BadRequestException('An event already exists for this appointment');
      data.sourceAppointmentId = sourceId;
      data.relatedEventId = sourceId;
    }
    if (!data.title) throw new BadRequestException('Event title is required');
    if (!data.startAt || !data.endAt || data.endAt <= data.startAt) throw new BadRequestException('A valid event start and end time are required');
    if (data.coworkerIds?.length) {
      const assigned = await this.coworkerModel.find({ _id: { $in: data.coworkerIds }, userId }).select('_id').lean();
      if (assigned.length !== data.coworkerIds.length) throw new BadRequestException('One or more selected colleagues are unavailable');
    }
    await this.validateEventReferences(userId, data);
    let created: any;
    try { created = (await this.eventModel.create({ userId, ...data, history:[eventCreatedHistory(data.status)], source: 'dashboard' })).toObject(); }
    catch (error) {
      if (data.sourceAppointmentId && (error as any)?.code === 11000) throw new BadRequestException('An event already exists for this appointment');
      throw error;
    }
    if (created.kind === 'event' && ['confirmed','in-progress','completed'].includes(created.status) && created.contactId) {
      await this.studioRecordModel.updateOne({ _id: created.contactId, userId, kind: 'contacts', status: 'lead' }, { $set: { status: 'client', type: 'client' } }).catch(error => this.logger.warn('Contact status sync failed: ' + String(error)));
    }
    await this.syncEventInvitations(userId, created).catch((error) =>
      this.logger.warn('Could not create event collaboration invitations: ' + String(error)));
    return created;
  }

  async listEvents(userId: string, query: Record<string, unknown> = {}) {
    const filter: Record<string, unknown> = { userId };
    if (['event', 'booking'].includes(String(query.kind))) filter.kind = String(query.kind);
    if(query.kind === 'event') { filter.isBlock = { $ne: true }; filter.title = { $ne: 'Blocked time' }; }
    if(query.previousVisit==='true'){filter.isBlock={$ne:true};filter.title={$ne:'Blocked time'};filter.status={$ne:'cancelled'};if(query.excludeId){const excludeId=this.text(query.excludeId,80);this.objectId(excludeId,'Event');filter._id={$ne:excludeId};}}
    if (['pending','awaiting-client','confirmed','in-progress','completed','cancelled'].includes(String(query.status))) filter.status = String(query.status);
    if (query.contactId) { const contactId = this.text(query.contactId, 80); this.objectId(contactId, 'Contact'); filter.contactId = contactId; }
    const dateFilter: Record<string, Date> = {};
    if (query.from) { const date = this.safeDate(query.from); if (!date) throw new BadRequestException('Invalid start date'); dateFilter.$gte = date; }
    if (query.to) { const date = this.safeDate(query.to); if (!date) throw new BadRequestException('Invalid end date'); dateFilter.$lt = date; }
    if (Object.keys(dateFilter).length) filter.startAt = dateFilter;
    const rawIds = this.text(query.ids, 6000);
    if (rawIds) {
      const ids = [...new Set(rawIds.split(',').map((value) => value.trim()).filter(Boolean))];
      if (ids.length > 100 || ids.some((value) => !Types.ObjectId.isValid(value)))
        throw new BadRequestException('Invalid session selection');
      filter._id = { $in: ids };
    } else {
      const term = this.text(query.search, 100);
      if (term) {
        const pattern = term.replace(/[.*+?^$()|[\]\\]/g, '\\$&');
        filter.$or = [
          { title: { $regex: pattern, $options: 'i' } },
          { clientName: { $regex: pattern, $options: 'i' } },
          { clientEmail: { $regex: pattern, $options: 'i' } },
          { clientPhone: { $regex: pattern, $options: 'i' } },
          { serviceName: { $regex: pattern, $options: 'i' } },
          { eventType: { $regex: pattern, $options: 'i' } },
        ];
      }
    }
    const page = Math.max(1, Math.min(10000, Number(query.page) || 1));
    const limit = Math.min(100, Math.max(10, Number(query.limit) || (rawIds ? 100 : 50)));
    const [items, total] = await Promise.all([
      this.eventModel.find(filter)
        .select('_id title kind eventType status startAt endAt clientName clientEmail clientPhone serviceName location projectId contactId amount currency paymentStatus sourceAppointmentId studioDetails.intendedEventDate studioDetails.bookingDate')
        .sort({ startAt: -1, _id: -1 }).skip((page - 1) * limit).limit(limit).lean(),
      this.eventModel.countDocuments(filter),
    ]);
    if (query.workflow === 'true' && items.length) {
      const ids = items.map(item => String(item._id));
      const progress = await this.studioRecordModel.aggregate([
        { $match: { userId, kind: 'todos', 'details.eventId': { $in: ids } } },
        { $group: { _id: '$details.eventId', total: { $sum: 1 }, done: { $sum: { $cond: [{ $eq: ['$status', 'done'] }, 1, 0] } } } },
      ]);
      const byId = new Map(progress.map(row => [String(row._id), { total: row.total, done: row.done }]));
      return { items: items.map(item => ({ ...item, taskProgress: byId.get(String(item._id)) || { total: 0, done: 0 } })), total, page, limit };
    }
    return { items, total, page, limit };
  }

  async getEvent(userId: string, id: string) {
    this.objectId(id, 'Event');
    const event = await this.eventModel.findOne({ _id: id, userId }).lean();
    if (!event) throw new NotFoundException('Event not found');
    const invitations = await this.collaborationInvitationModel.find({ ownerUserId: userId, eventId: id, status: { $ne: 'revoked' } }).lean();
    const converted = event.kind === 'booking' ? await this.eventModel.findOne({ userId, sourceAppointmentId: id }).select('_id').lean() : null;
    return { ...event, convertedEventId: converted ? String(converted._id) : '', collaboratorStatuses: invitations.map(invitation => ({
      coworkerId: String(invitation.coworkerId), recipientName: invitation.recipientName || invitation.recipientEmail, recipientEmail: invitation.recipientEmail,
      recipientType: invitation.recipientType || 'member', status: invitation.status, emailStatus: invitation.emailStatus || 'pending', emailError: invitation.emailError || '',
    })) };
  }

  async updateEvent(userId: string, id: string, body: Record<string, unknown>) {
    this.objectId(id, 'Event');
    const existing = await this.eventModel.findOne({ _id: id, userId }).lean();
    if (!existing) throw new NotFoundException('Event not found');
    const data = this.eventPayload(body, true);
    await this.prepareActivitySchedule(userId,data,existing);
    if (data.collaboratorPayments !== undefined && data.coworkerIds === undefined)
      data.coworkerIds = existing.coworkerIds || [];
    if (data.amount !== undefined && data.depositAmount === undefined)
      data.depositAmount = Math.min(Number(existing.depositAmount || 0), Number(data.amount));
    if (data.depositAmount !== undefined)
      data.depositAmount = Math.min(Number(data.depositAmount), Number(data.amount ?? existing.amount ?? 0));
    this.applyClientPayments(data, existing);
    await this.validateEventReferences(userId, data, id);
    if (data.coworkerIds?.length) {
      const assigned = await this.coworkerModel.find({ _id: { $in: data.coworkerIds }, userId }).select('_id').lean();
      if (assigned.length !== data.coworkerIds.length) throw new BadRequestException('One or more selected colleagues are unavailable');
    }
    const startAt = (data.startAt as Date | undefined) ?? existing.startAt;
    const endAt = (data.endAt as Date | undefined) ?? existing.endAt;
    if (endAt <= startAt) throw new BadRequestException('Event end time must be after the start time');
    const expected = body.expectedUpdatedAt === undefined ? undefined : this.safeDate(body.expectedUpdatedAt);
    if (body.expectedUpdatedAt !== undefined && !expected) throw new BadRequestException('Invalid event revision');
    const history = eventUpdatedHistory(existing as any,data);
    const updated = await this.eventModel.findOneAndUpdate(
      { _id: id, userId, ...(expected ? { updatedAt: expected } : {}) }, { $set: data, ...(history?{$push:{history:{$each:[history],$slice:-250}}}:{}) }, { returnDocument: 'after', runValidators:true },
    ).lean();
    if (!updated && expected) throw new ConflictException('This event changed in another window. Reopen it before saving.');
    if (updated?.kind === 'event' && ['confirmed','in-progress','completed'].includes(data.status) && updated.contactId && !updated.projectId) {
      await this.studioRecordModel.updateOne({ _id: updated.contactId, userId, kind: 'contacts', status: 'lead' }, { $set: { status: 'client', type: 'client' } }).catch(error => this.logger.warn('Contact status sync failed: ' + String(error)));
    }
    if (updated?.projectId && data.status !== undefined) {
      const next = ['confirmed','in-progress'].includes(data.status) ? 'booked' :
        data.status === 'completed' ? 'completed' :
        data.status === 'cancelled' ? 'cancelled' : 'inquiry';
      await this.studioRecordModel.updateOne(
        { _id: updated.projectId, userId, kind: 'projects',
          'details.bookingEventId': id },
        { $set: { status: next } },
      ).catch((error) => this.logger.warn('Project stage sync failed: ' + String(error)));
      if (['confirmed','in-progress','completed'].includes(data.status) && updated.contactId) {
        await this.studioRecordModel.updateOne(
          { _id: updated.contactId, userId, kind: 'contacts', status: 'lead' },
          { $set: { status: 'client' } },
        ).catch((error) => this.logger.warn('Contact status sync failed: ' + String(error)));
      }
    }
    if (updated) {
      await this.syncEventInvitations(userId, updated).catch((error) =>
        this.logger.warn('Could not refresh event collaboration invitations: ' + String(error)));
    }
    return updated;
  }

  async notifyEventCollaborators(userId: string, id: string) {
    this.objectId(id, 'Event');
    const event = await this.eventModel.findOne({ _id: id, userId }).lean();
    if (!event) throw new NotFoundException('Event not found');
    if (!this.ids(event.coworkerIds).length)
      throw new BadRequestException('Assign at least one colleague before sending invitations');
    await this.syncEventInvitations(userId, event, true);
    const invitations = await this.collaborationInvitationModel.find({ ownerUserId: userId, eventId: id }).lean();
    const relevant = invitations.filter((item) => item.status !== 'revoked');
    const sent = relevant.filter((item) => item.emailStatus === 'sent').length;
    const failed = relevant.filter((item) => item.emailStatus === 'failed').length;
    const pending = relevant.filter((item) => item.recipientType === 'member' && item.status === 'pending').length;
    return { total: relevant.length, sent, failed, pending };
  }

  async deleteEvent(userId: string, id: string) {
    this.objectId(id, 'Event');
    const item = await this.eventModel.findOneAndDelete({ _id: id, userId }).lean();
    if (!item) throw new NotFoundException('Event not found');
    await this.collaborationInvitationModel.updateMany(
      { ownerUserId: userId, eventId: id, status: { $in: ['pending', 'accepted', 'declined', 'sent', 'failed'] } },
      { $set: { status: 'revoked', respondedAt: new Date() } },
    );
    if (item.projectId) await this.studioRecordModel.updateOne(
      { _id: item.projectId, userId, kind: 'projects', 'details.bookingEventId': id },
      { $set: { status: 'cancelled' } },
    ).catch((error) => this.logger.warn('Deleted-booking project sync failed: ' + String(error)));
    return { deleted: true, id };
  }

  private async syncEventInvitations(
    ownerUserId: string,
    event: Record<string, any>,
    retryFailed = false,
  ) {
    const eventId = String(event._id);
    const coworkerIds = this.ids(event.coworkerIds);
    const assignedCoworkers = !coworkerIds.length || event.status === 'cancelled'
      ? []
      : await this.coworkerModel.find({
        _id: { $in: coworkerIds }, userId: ownerUserId, active: true,
      }).select('_id name email').lean();
    const emails = [...new Set(assignedCoworkers.map((person) => this.email(person.email)).filter(Boolean))];
    const accounts = emails.length
      ? await this.userModel.find({ email: { $in: emails }, _id: { $ne: ownerUserId } }).select('_id name email').lean()
      : [];
    const accountByEmail = new Map<string, any>();
    for (const account of accounts) {
      const address = this.email(account.email);
      if (address && !accountByEmail.has(address)) accountByEmail.set(address, account);
    }

    const desired = new Map<string, {
      coworkerId: string; email: string; name: string; recipientType: 'member' | 'external';
    }>();
    for (const coworker of assignedCoworkers) {
      const address = this.email(coworker.email);
      if (!address) continue;
      const account = accountByEmail.get(address);
      const recipientType = account ? 'member' : 'external';
      const recipientUserId = account ? String(account._id) : 'external:' + address;
      desired.set(recipientUserId, {
        coworkerId: String(coworker._id),
        email: address,
        name: this.text(account?.name || coworker.name, 120),
        recipientType,
      });
    }

    const existing = await this.collaborationInvitationModel.find({ ownerUserId, eventId }).lean();
    const existingByRecipient = new Map(existing.map((invitation) => [String(invitation.recipientUserId), invitation]));
    for (const invitation of existing) {
      const status = invitation.status;
      const stillAssigned = desired.has(String(invitation.recipientUserId));
      const shouldRevoke = !stillAssigned ||
        (event.status === 'cancelled' && ['pending', 'accepted', 'declined', 'sent', 'failed'].includes(status));
      if (shouldRevoke && status !== 'revoked') {
        await this.collaborationInvitationModel.updateOne(
          { _id: invitation._id, status },
          { $set: { status: 'revoked', respondedAt: new Date() } },
        );
      }
    }
    if (event.status === 'cancelled' || desired.size === 0) return;

    const [defaultMemberTemplate, defaultExternalTemplate] = await Promise.all([
      event.collaboratorMemberTemplateId ? Promise.resolve(null) : this.studioRecordModel.findOne({
        userId: ownerUserId, kind: 'templates', type: 'collaborator-member',
        status: 'active', 'details.defaultFor': true,
      }).lean(),
      event.collaboratorExternalTemplateId ? Promise.resolve(null) : this.studioRecordModel.findOne({
        userId: ownerUserId, kind: 'templates', type: 'collaborator-external',
        status: 'active', 'details.defaultFor': true,
      }).lean(),
    ]);
    const memberTemplateId = this.text(event.collaboratorMemberTemplateId, 80) || String(defaultMemberTemplate?._id || '');
    const externalTemplateId = this.text(event.collaboratorExternalTemplateId, 80) || String(defaultExternalTemplate?._id || '');

    const newlyInvited: Array<{
      invitationId: string; recipientUserId: string; coworkerId: string;
      email: string; name: string; recipientType: 'member' | 'external';
    }> = [];
    for (const [recipientUserId, recipient] of desired) {
      const previous = existingByRecipient.get(recipientUserId);
      const selectedTemplateId = recipient.recipientType === 'member'
        ? memberTemplateId
        : externalTemplateId;
      const templateChanged = Boolean(previous) &&
        String(previous?.emailTemplateId || '') !== selectedTemplateId;
      if (previous && ['pending', 'accepted'].includes(previous.status)) {
        await this.collaborationInvitationModel.updateOne(
          { _id: previous._id },
          { $set: {
            coworkerId: recipient.coworkerId,
            recipientEmail: recipient.email,
            recipientName: recipient.name,
            recipientType: recipient.recipientType,
          } },
        );
        const retryPendingDelivery = retryFailed && previous.status === 'pending' && previous.emailStatus !== 'sent';
        if (!(previous.status === 'pending' && (retryPendingDelivery || templateChanged)))
          continue;
      }
      if (previous?.status === 'sent' && !templateChanged) continue;
      if (previous?.status === 'declined' && String(previous.coworkerId) === recipient.coworkerId)
        continue;
      if (previous?.status === 'failed' && !retryFailed && !templateChanged) continue;
      const invitation = await this.collaborationInvitationModel.findOneAndUpdate(
        { ownerUserId, eventId, recipientUserId },
        { $set: {
          coworkerId: recipient.coworkerId,
          recipientEmail: recipient.email,
          recipientName: recipient.name,
          recipientType: recipient.recipientType,
          status: 'pending',
          emailStatus: 'pending',
          emailError: '',
          emailTemplateId: selectedTemplateId,
          invitedAt: new Date(),
          respondedAt: null,
        }, ...(previous?.status!=='pending'?{$unset:{notificationReadAt:1,notificationDismissedAt:1}}:{}) },
        { upsert: true, returnDocument: 'after', setDefaultsOnInsert: true },
      ).lean();
      if (invitation) newlyInvited.push({
        invitationId: String(invitation._id),
        recipientUserId,
        coworkerId: recipient.coworkerId,
        email: recipient.email,
        name: recipient.name,
        recipientType: recipient.recipientType,
      });
    }

    if (!newlyInvited.length) return;
    const [owner, memberTemplate, externalTemplate] = await Promise.all([
      this.userModel.findById(ownerUserId).select('name businessName').lean(),
      memberTemplateId
        ? this.studioRecordModel.findOne({
          _id: memberTemplateId, userId: ownerUserId,
          kind: 'templates', type: 'collaborator-member', status: 'active',
        }).lean()
        : Promise.resolve(null),
      externalTemplateId
        ? this.studioRecordModel.findOne({
          _id: externalTemplateId, userId: ownerUserId,
          kind: 'templates', type: 'collaborator-external', status: 'active',
        }).lean()
        : Promise.resolve(null),
    ]);
    const studioName = owner?.businessName || owner?.name || 'A Gallerista studio';
    const frontendBase = (
      this.configService.get<string>('FRONTEND_URL') ||
      this.configService.get<string>('APP_URL') ||
      'https://gallerista.app'
    ).replace(/\/+$/, '');
    const calendarUrl = frontendBase + '/dashboard/studio-management/collaborations';
    const startsAt = new Date(event.startAt).toLocaleString();
    const endsAt = new Date(event.endAt).toLocaleString();
    const escapeHtml = (value: string) => value.replace(/[&<>"']/g, (character) => ({
      '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
    }[character] || character));
    const render = (value: unknown, recipient: { name: string; email: string }, isMember: boolean) => {
      const variables: Record<string, string> = {
        collaborator_name: recipient.name,
        collaborator_email: recipient.email,
        studio_name: studioName,
        event_title: this.text(event.title, 180),
        event_type: this.text(event.eventType, 100),
        event_date: startsAt,
        event_start: startsAt,
        event_end: endsAt,
        event_location: this.text(event.location, 240) || 'Not specified',
        event_description: this.text(event.description, 2000),
        dashboard_url: isMember ? calendarUrl : '',
      };
      return String(value || '').replace(/\{\{\s*([a-z_]+)\s*\}\}/gi,
        (_match, key: string) => variables[key.toLowerCase()] ?? '');
    };

    for (const recipient of newlyInvited) {
      const isMember = recipient.recipientType === 'member';
      const template = isMember ? memberTemplate : externalTemplate;
      const defaultSubject = studioName + ' invited you to collaborate on ' + this.text(event.title, 180);
      const defaultBody = isMember
        ? 'Hello {{collaborator_name}},\n\n{{studio_name}} invited you to collaborate on "{{event_title}}".\nDate and time: {{event_date}}\nLocation: {{event_location}}\n\nSign in to Gallerista using this email address to accept or decline the invitation on your Studio Manager Collaborations page.'
        : 'Hello {{collaborator_name}},\n\n{{studio_name}} would like to collaborate with you on "{{event_title}}".\nDate and time: {{event_date}}\nLocation: {{event_location}}\n\nPlease reply to this email or contact the studio if you need more information.';
      const subject = render(template?.details?.subject || defaultSubject, recipient, isMember).slice(0, 180);
      const body = render(template?.details?.content || defaultBody, recipient, isMember).slice(0, 12000);
      const text = isMember ? body + '\n\nOpen your Gallerista dashboard: ' + calendarUrl : body;
      const htmlBody = '<div style="font-family:Arial,sans-serif;line-height:1.7;color:#292530;white-space:pre-wrap;">' +
        escapeHtml(body).replace(/\n/g, '<br>') +
        (isMember
          ? '<p style="margin:28px 0 8px;"><a href="' + escapeHtml(calendarUrl) +
            '" style="display:inline-block;padding:13px 22px;background:#6337d8;color:#fff;text-decoration:none;font-weight:bold;">See in dashboard</a></p>'
          : '') +
        '</div>';
      try {
        const result = await this.sendStudioEmail(ownerUserId, {
          to: recipient.email,
          subject,
          text,
          html: htmlBody,
        }, {
          sourceKind: 'booking-collaboration-invitation',
          sourceId: eventId,
          sourceTitle: event.title,
        });
        const sent = Boolean(result.sent);
        await this.collaborationInvitationModel.updateOne(
          { _id: recipient.invitationId, ownerUserId, eventId },
          { $set: {
            status: isMember ? 'pending' : sent ? 'sent' : 'failed',
            emailStatus: sent ? 'sent' : 'failed',
            emailError: sent ? '' : this.text(result.reason || 'SMTP_SEND_FAILED', 500),
          } },
        );
        if (!sent) this.logger.warn('Collaboration invitation email was not accepted by SMTP for ' + recipient.email);
      } catch (error) {
        const reason = error instanceof Error ? error.message : String(error);
        await this.collaborationInvitationModel.updateOne(
          { _id: recipient.invitationId, ownerUserId, eventId },
          { $set: {
            status: isMember ? 'pending' : 'failed',
            emailStatus: 'failed',
            emailError: this.text(reason, 500),
          } },
        ).catch(() => undefined);
        this.logger.warn('Could not send collaboration invitation email: ' + reason);
      }
    }
  }

  async acceptCollaborationInvitation(userId: string, id: string) {
    this.objectId(id, 'Collaboration invitation');
    const invitation = await this.collaborationInvitationModel.findOne({
      _id: id, recipientUserId: userId,
    }).lean();
    if (!invitation) throw new NotFoundException('Collaboration invitation not found');
    if (invitation.status === 'accepted') return { accepted: true };
    if (invitation.status !== 'pending')
      throw new GoneException('This collaboration invitation is no longer available');

    const event = await this.eventModel.findOne({
      _id: invitation.eventId,
      userId: invitation.ownerUserId,
      coworkerIds: invitation.coworkerId,
      status: { $ne: 'cancelled' },
    }).lean();
    if (!event) {
      await this.collaborationInvitationModel.updateOne(
        { _id: id, recipientUserId: userId, status: 'pending' },
        { $set: { status: 'revoked', respondedAt: new Date() } },
      );
      throw new GoneException('The studio removed this invitation or cancelled the event');
    }

    const accepted = await this.collaborationInvitationModel.findOneAndUpdate(
      { _id: id, recipientUserId: userId, status: 'pending' },
      { $set: { status: 'accepted', respondedAt: new Date() } },
      { returnDocument: 'after' },
    ).lean();
    if (!accepted) {
      const current = await this.collaborationInvitationModel.findOne({ _id: id, recipientUserId: userId }).lean();
      if (current?.status === 'accepted') return { accepted: true };
      throw new BadRequestException('This collaboration invitation has already been answered');
    }
    return { accepted: true };
  }

  async declineCollaborationInvitation(userId: string, id: string) {
    this.objectId(id, 'Collaboration invitation');
    const invitation = await this.collaborationInvitationModel.findOne({
      _id: id, recipientUserId: userId,
    }).lean();
    if (!invitation) throw new NotFoundException('Collaboration invitation not found');
    if (invitation.status === 'declined') return { declined: true };
    if (invitation.status !== 'pending')
      throw new GoneException('This collaboration invitation is no longer pending');
    const declined = await this.collaborationInvitationModel.findOneAndUpdate(
      { _id: id, recipientUserId: userId, status: 'pending' },
      { $set: { status: 'declined', respondedAt: new Date() } },
      { returnDocument: 'after' },
    ).lean();
    if (!declined) {
      const current = await this.collaborationInvitationModel.findOne({ _id: id, recipientUserId: userId }).lean();
      if (current?.status === 'declined') return { declined: true };
      throw new BadRequestException('This collaboration invitation has already been answered');
    }
    return { declined: true };
  }

  async publicDetails(identifier: string, inviteToken?: string, requestedServiceId?: string) {
    const owner = await this.resolveOwner(identifier);
    const userId = owner._id.toString();
    const settings = await this.ensureSettings(userId);
    const invite = inviteToken ? await this.resolveShareLink(userId, inviteToken) : null;
    if (requestedServiceId && !Types.ObjectId.isValid(requestedServiceId))
      throw new BadRequestException('This session link is invalid');
    if (invite?.serviceId && requestedServiceId && String(invite.serviceId) !== String(requestedServiceId))
      throw new BadRequestException('This private link is for a different booking type');
    const serviceQuery: Record<string, unknown> = { userId, active: true, status: 'published' };
    if (invite?.serviceId) serviceQuery._id = invite.serviceId;
    else {
      serviceQuery.bookingVisibility = { $ne: 'private' };
      if (requestedServiceId) serviceQuery._id = requestedServiceId;
    }
    const services = await this.serviceModel
      .find(serviceQuery)
      .select('_id name description durationMinutes price currency location sessionStyle coverImageUrl bookingVisibility intakeFields paymentPolicy bookingRules confirmationMessage sessionColor timezone')
      .sort({ createdAt: 1 })
      .lean();
    if (requestedServiceId && !services.length)
      throw new NotFoundException('This session is not published or is no longer available');
    const homepage = await this.homepageModel.findOne({ userId }).select('brandName logoUrl website email phone address socialLinks').lean();
    return {
      owner: {
        name: homepage?.brandName || owner.businessName || owner.name,
        avatar: homepage?.logoUrl || owner.avatar,
        website: homepage?.website || owner.website,
        email: homepage?.email || owner.email,
        phoneNumber: homepage?.phone || owner.phoneNumber,
        businessAddress: homepage?.address || owner.businessAddress,
      },
      profile: { socialLinks: homepage?.socialLinks || {} },
      settings: {
        timezone: settings.timezone,
        minNoticeHours: settings.minNoticeHours,
        maxAdvanceDays: settings.maxAdvanceDays,
        confirmationMessage: settings.confirmationMessage,
        welcomeMessage: settings.welcomeMessage,
        showSocialLinks: settings.showSocialLinks,
        showWebsite: settings.showWebsite,
        showContactEmail: settings.showContactEmail,
        showPhoneNumber: settings.showPhoneNumber,
        showBusinessAddress: settings.showBusinessAddress,
      },
      services,
      invite: invite ? {
        recipientName: invite.recipientName,
        recipientEmail: invite.recipientEmail,
        serviceId: invite.serviceId,
        serviceName: invite.serviceName,
        expiresAt: invite.expiresAt,
      } : undefined,
    };
  }

  async publicAvailability(identifier: string, serviceId?: string, date?: string, inviteToken?: string) {
    const owner = await this.resolveOwner(identifier);
    const userId = owner._id.toString();
    const settings = await this.ensureSettings(userId);
    const invite = inviteToken ? await this.resolveShareLink(userId, inviteToken) : null;

    if (!serviceId || !Types.ObjectId.isValid(serviceId)) throw new BadRequestException('Booking type is required');
    if (invite?.serviceId && invite.serviceId !== serviceId)
      throw new BadRequestException('This private link is for a different booking type');
    const service = await this.serviceModel.findOne({ _id: serviceId, userId, active: true }).lean();
    if (!service) throw new NotFoundException('Booking type not found');
    if (service.bookingVisibility === 'private' &&
        (!invite?.serviceId || String(invite.serviceId) !== String(service._id)))
      throw new NotFoundException('This booking type requires a matching private invitation');
    const targetDate = this.dateText(date);
    const slots = await this.availableSlots(userId, settings, service, targetDate);
    return {
      date: targetDate,
      timezone: service.timezone || settings.timezone,
      slots: slots.map((slot) => ({ startAt: slot.startAt.toISOString(), endAt: slot.endAt.toISOString() })),
    };
  }

  async createPublicBooking(identifier: string, body: Record<string, unknown>) {
    const owner = await this.resolveOwner(identifier);
    const userId = owner._id.toString();
    const settings = await this.ensureSettings(userId);
    const inviteToken = this.text(body.inviteToken, 100);
    const invite = inviteToken ? await this.resolveShareLink(userId, inviteToken) : null;

    const serviceId = this.text(body.serviceId, 80);
    if (!Types.ObjectId.isValid(serviceId)) throw new BadRequestException('Booking type is required');
    if (invite?.serviceId && invite.serviceId !== serviceId)
      throw new BadRequestException('This private link is for a different booking type');
    const service = await this.serviceModel.findOne({ _id: serviceId, userId, active: true }).lean();
    if (!service) throw new NotFoundException('Booking type not found');
    if (service.bookingVisibility === 'private' &&
        (!invite?.serviceId || String(invite.serviceId) !== String(service._id)))
      throw new NotFoundException('This booking type requires a matching private invitation');
    const clientName = this.text(body.clientName, 120);
    const clientEmail = this.email(body.clientEmail);
    if (!clientName) throw new BadRequestException('Your name is required');
    if (!clientEmail) throw new BadRequestException('A valid email is required');
    const questions = Array.isArray(service.intakeFields) ? service.intakeFields.slice(0, 30) : [];
    const posted = body.intakeResponses && typeof body.intakeResponses === 'object' && !Array.isArray(body.intakeResponses)
      ? body.intakeResponses as Record<string, unknown> : {};
    const intakeResponses: Record<string, string> = {};
    for (const question of questions) {
      const key = this.text(question.name, 70);
      if (!/^[a-zA-Z0-9_-]{1,70}$/.test(key)) continue;
      const value = this.text(posted[key], 1000);
      if (question.required && !value) throw new BadRequestException('Required question: ' + this.text(question.label, 100));
      intakeResponses[key] = value;
    }
    if (invite?.recipientEmail && invite.recipientEmail !== clientEmail)
      throw new BadRequestException('Use the email address this private booking link was sent to');
    const requestedStart = this.safeDate(body.startAt);
    const date = this.dateText(body.date);
    if (!requestedStart) throw new BadRequestException('Please choose an available time');
    const slots = await this.availableSlots(userId, settings, service, date);
    const selected = slots.find((slot) => Math.abs(slot.startAt.getTime() - requestedStart.getTime()) < 1000);
    if (!selected) throw new BadRequestException('That time is no longer available. Please choose another time.');
    const status = (service.bookingRules?.autoConfirm ?? settings.autoConfirm) ? 'confirmed' : 'pending';
    let claimedInviteId = '';
    if (invite) {
      const claimed = await this.shareLinkModel.findOneAndUpdate(
        { _id: invite._id, userId, usedAt: { $exists: false }, expiresAt: { $gt: new Date() } },
        { $set: { usedAt: new Date() } },
        { returnDocument: 'after' },
      ).lean();
      if (!claimed) throw new GoneException('This private booking link has expired or was already used');
      claimedInviteId = String(claimed._id);
    }

    let event: BookingEventDocument;
    try {
      event = await this.eventModel.create({
        userId,
        title: `${service.name} - ${clientName}`,
        kind: 'booking',
        status,
        startAt: selected.startAt,
        endAt: selected.endAt,
        location: service.location || '',
        notes: this.text(body.notes, 2000),
        intakeResponses,
        clientName,
        clientEmail,
        clientPhone: this.text(body.clientPhone, 60),
        serviceId: service._id.toString(),
        serviceName: service.name,
        coworkerIds: selected.resourceId ? [selected.resourceId] : [],
        history:[eventCreatedHistory(status)],
        source: 'public',
      });
    } catch (error) {
      if (claimedInviteId)
        await this.shareLinkModel.updateOne({ _id: claimedInviteId, bookingEventId: '' }, { $unset: { usedAt: 1 } }).catch(() => undefined);
      throw error;
    }
    if (claimedInviteId)
      await this.shareLinkModel.updateOne({ _id: claimedInviteId }, { $set: { bookingEventId: String(event._id) } });
    try {
      await this.linkPublicBookingToStudio(userId, event, service, clientName, clientEmail, status);
    } catch (error) {
      // A CRM outage must not turn an already accepted booking into a client-facing failure.
      this.logger.warn('Booking was saved, but Studio Manager contact/project sync failed: ' +
        (error instanceof Error ? error.message : 'unknown error'));
    }
    await this.syncEventInvitations(userId, event.toObject()).catch((error) =>
      this.logger.warn('Could not create public booking collaboration invitations: ' + String(error)));
    void this.sendBookingEmails(owner, event.toObject(), service.timezone || settings.timezone).catch((error) => {
      this.logger.error('Booking email workflow failed: ' + (error instanceof Error ? error.message : String(error)));
    });
    return {
      event: event.toObject(),
      status,
      confirmationMessage: service.confirmationMessage || settings.confirmationMessage,
    };
  }

  private async linkPublicBookingToStudio(
    userId: string, event: BookingEventDocument, service: BookingServiceDocument | any,
    clientName: string, clientEmail: string, status: string,
  ) {
    const getContact=async()=>{
      if (this.subscriptions && !(await this.studioRecordModel.exists({userId,kind:'contacts',email:clientEmail}))) await this.subscriptions.assertRecord(userId,'contacts');
      return this.studioRecordModel.findOneAndUpdate(
      { userId, kind: 'contacts', email: clientEmail },
      { $setOnInsert: {
        userId, kind: 'contacts', title: clientName,
        status: status === 'confirmed' ? 'client' : 'lead',
        type: 'booking', email: clientEmail, phone: event.clientPhone || '',
        details: { source: 'public-booking', firstBookingEventId: String(event._id) },
      } },
      { upsert: true, setDefaultsOnInsert: true, returnDocument: 'after' },
      ).lean();
    };
    const contact = this.subscriptions ? await this.subscriptions.withRecordLock(userId,getContact) : await getContact();
    if (!contact) throw new Error('Booking contact could not be found');
    if (status === 'confirmed' && contact.status === 'lead')
      await this.studioRecordModel.updateOne({ _id: contact._id, userId, kind: 'contacts', status: 'lead' },
        { $set: { status: 'client' } });
    let projectId = '';
    if (service.createProjectOnBooking !== false) {
      const createProject=async()=>this.studioRecordModel.create({
        userId, kind: 'projects', title: service.name + ' — ' + clientName,
        status: status === 'confirmed' ? 'booked' : (service.projectStage || 'inquiry'),
        type: service.projectType || 'portrait', contactId: String(contact._id), date: event.startAt,
        description: 'Created from an online studio booking.',
        details: { source: 'public-booking', bookingEventId: String(event._id), serviceId: String(service._id) },
      });
      const project = this.subscriptions ? await this.subscriptions.withRecordQuota(userId,'projects',createProject) : await createProject();
      projectId = String(project._id);
    }
    const eventLink: Record<string, string> = { contactId: String(contact._id) };
    if (projectId) eventLink.projectId = projectId;
    await this.eventModel.updateOne({ _id: event._id, userId }, { $set: eventLink });
  }

  private async availableSlots(userId: string, settings: any, service: any, date: string) {
    const timeZone = this.safeTimeZone(service.timezone || settings.timezone);
    const day = new Date(`${date}T12:00:00.000Z`).getUTCDay();
    const allSpecificDates = Array.isArray(service.sessionDates) ? service.sessionDates : [];
    const specificDates = allSpecificDates.filter((item: any) => item.date === date);
    // Specific dates make this a date-limited session. Otherwise use this session's own weekly hours.
    // Fall back to studio hours only for legacy sessions that have never stored their own schedule.
    const schedule: BookingBusinessHour[] = Array.isArray(service.availability) && service.availability.length
      ? service.availability : settings.businessHours;
    const hours = schedule.find((item) => Number(item.day) === day);
    const windows = allSpecificDates.length
      ? specificDates.map((item: any) => ({ open: timeToMinutes(item.start), close: timeToMinutes(item.end) }))
      : hours?.enabled ? [{ open: timeToMinutes(hours.start), close: timeToMinutes(hours.end) }] : [];
    const validWindows = windows.filter((window) => window.open >= 0 && window.close > window.open);
    if (!validWindows.length) return [];
    const duration = Math.max(15, Number(service.durationMinutes || 60));
    const interval = Math.max(5, Number(service.bookingRules?.slotIntervalMinutes ?? settings.slotIntervalMinutes ?? 30));
    if (!validWindows.some((window) => window.close - window.open >= duration)) return [];

    const candidateIds = Array.isArray(service.coworkerIds) ? service.coworkerIds.filter((id: string) => Types.ObjectId.isValid(id)) : [];
    const coworkerQuery: Record<string, unknown> = { userId, active: true };
    if (candidateIds.length) coworkerQuery._id = { $in: candidateIds };
    const coworkers = await this.coworkerModel.find(coworkerQuery).select('_id').lean();
    const resources = coworkers.map((item) => item._id.toString());

    const firstStart = wallTimeToUtc(date, minutesToTime(Math.min(...validWindows.map((window) => window.open))), timeZone);
    const lastEnd = wallTimeToUtc(date, minutesToTime(Math.max(...validWindows.map((window) => window.close))), timeZone);
    const events = await this.eventModel.find({
      userId,
      status: { $ne: 'cancelled' },
      ...eventRangeFilter(new Date(firstStart.getTime()-86400000),new Date(lastEnd.getTime()+86400000)),
    }).select('startAt endAt coworkerIds studioDetails kind status isBlock').lean();
    const occupied=[...events,...events.flatMap(event=>scheduledEventActivities(event,this.safeTimeZone(settings.timezone),new Date(firstStart.getTime()-86400000),new Date(lastEnd.getTime()+86400000)))];

    const minStart = Date.now() + Math.max(0, Number(service.bookingRules?.minNoticeHours ?? settings.minNoticeHours ?? 0)) * 3600000;
    const maxStart = Date.now() + Math.max(1, Number(service.bookingRules?.maxAdvanceDays ?? settings.maxAdvanceDays ?? 90)) * 86400000;
    const slots: Array<{ startAt: Date; endAt: Date; resourceId: string | null }> = [];
    const seenStarts = new Set<string>();
    for (const window of validWindows) {
      for (let cursor = window.open; cursor + duration <= window.close; cursor += interval) {
        const startAt = wallTimeToUtc(date, minutesToTime(cursor), timeZone);
        const endAt = new Date(startAt.getTime() + duration * 60000);
        const startKey = startAt.toISOString();
        if (seenStarts.has(startKey) || startAt.getTime() < minStart || startAt.getTime() > maxStart) continue;
        seenStarts.add(startKey);
        const overlaps = occupied.filter((event) => event.startAt < endAt && event.endAt > startAt);
        if (!resources.length) {
          if (!overlaps.length) slots.push({ startAt, endAt, resourceId: null });
          continue;
        }
        if (overlaps.some((event) => !event.coworkerIds?.length)) continue;
        const busy = new Set(overlaps.flatMap((event) => event.coworkerIds ?? []));
        const available = resources.find((id) => !busy.has(id));
        if (available) slots.push({ startAt, endAt, resourceId: available });
      }
    }
    return slots;
  }

  private async sendBookingEmails(owner: any, event: any, timezone: string) {
    const start = new Intl.DateTimeFormat('en-US', {
      dateStyle: 'full', timeStyle: 'short', timeZone: timezone,
    }).format(new Date(event.startAt));
    const ownerEmail = this.email(owner.email);
    const clientEmail = this.email(event.clientEmail);
    const business = owner.businessName || owner.name || 'Studio';
    const subject = `${event.status === 'confirmed' ? 'Booking confirmed' : 'New booking request'} - ${event.serviceName}`;
    const text = [
      `${event.serviceName}`,
      `Client: ${event.clientName}`,
      `Email: ${clientEmail}`,
      event.clientPhone ? `Phone: ${event.clientPhone}` : '',
      `When: ${start} (${timezone})`,
      event.location ? `Location: ${event.location}` : '',
      event.notes ? `Notes: ${event.notes}` : '',
    ].filter(Boolean).join('\n');
    const sends: Promise<unknown>[] = [];
    const eventId = String(event._id || event.id || '');
    if (ownerEmail) sends.push(this.sendStudioEmail(String(owner._id), {
      to: ownerEmail, replyTo: clientEmail,
      subject: `New booking - ${event.serviceName} - ${event.clientName}`, text,
    }, { sourceKind: 'booking-notification', sourceId: eventId, sourceTitle: event.serviceName || 'New booking' }));
    if (clientEmail) sends.push(this.sendStudioEmail(String(owner._id), {
      to: clientEmail, replyTo: ownerEmail || undefined,
      subject: `${business}: ${subject}`,
      text: `${business}\n\n${text}\n\n${event.status === 'confirmed' ? 'Your booking is confirmed.' : 'Your request is pending confirmation.'}`,
    }, { sourceKind: 'booking-confirmation', sourceId: eventId, sourceTitle: event.serviceName || 'Booking update' }));
    await Promise.all(sends);
  }

  private async ensureSettings(userId: string) {
    let settings = await this.settingModel.findOne({ userId }).lean();
    if (!settings) {
      settings = (await this.settingModel.create({ userId })).toObject();
    }
    return settings;
  }

  private async resolveOwner(identifier: string) {
    const value = String(identifier || '').trim().toLowerCase();
    const query = Types.ObjectId.isValid(value)
      ? { $or: [{ _id: value }, { username: value }] }
      : { username: value };
    const owner = await this.userModel
      .findOne(query as any)
      .select('_id username name businessName email avatar website phoneNumber businessAddress')
      .lean();
    if (!owner) throw new NotFoundException('Booking page not found');
    return owner;
  }

  private async resolveShareLink(userId: string, token: string) {
    const cleanToken = this.text(token, 100);
    if (!/^[a-f0-9]{48}$/i.test(cleanToken)) throw new NotFoundException('Booking link not found');
    const link = await this.shareLinkModel.findOne({ userId, token: cleanToken }).lean();
    if (!link) throw new NotFoundException('Booking link not found');
    if (new Date(link.expiresAt).getTime() <= Date.now())
      throw new GoneException('This private booking link has expired');
    if (link.usedAt || link.bookingEventId)
      throw new GoneException('This private booking link was already used');
    return link;
  }

  private shareLinkUrl(identifier: string, token: string, requestedOrigin?: unknown) {
    const configuredBase = String(
      this.configService.get<string>('FRONTEND_URL') ||
      this.configService.get<string>('PUBLIC_APP_URL') ||
      'https://gallerista.app',
    ).replace(/\/$/, '');
    const rootDomain = String(this.configService.get<string>('STUDIO_PUBLIC_ROOT_DOMAIN') || this.configService.get<string>('ROOT_DOMAIN') || '').trim().replace('https://', '').replace('http://', '').split('/')[0].split(':')[0].toLowerCase();
    const requested = this.safeFrontendOrigin(requestedOrigin, configuredBase);
    const requestedHost = requested ? new URL(requested).hostname.toLowerCase() : '';
    const localRequest = requestedHost === 'localhost' || requestedHost === '127.0.0.1';
    const tenantBase = rootDomain && rootDomain !== 'localhost' && rootDomain !== '127.0.0.1' ? 'https://' + identifier + '.' + rootDomain : '';
    const base = localRequest ? requested : tenantBase || requested || configuredBase;
    const path = '/book/' + encodeURIComponent(identifier);
    return base + path + '?invite=' + encodeURIComponent(token);
  }

  private safeFrontendOrigin(value: unknown, configuredBase: string) {
    try {
      const candidate = new URL(String(value || ''));
      if (!['http:', 'https:'].includes(candidate.protocol)) return '';
      const host = candidate.hostname.toLowerCase();
      if (candidate.protocol === 'http:' && host !== 'localhost' && host !== '127.0.0.1') return '';
      const allowedHosts = [
        'gallerista.app',
        new URL(configuredBase).hostname.toLowerCase(),
        String(this.configService.get<string>('STUDIO_PUBLIC_ROOT_DOMAIN') || this.configService.get<string>('ROOT_DOMAIN') || '').replace(/^https?:\/\//i, '').split('/')[0].split(':')[0].toLowerCase(),
      ].filter(Boolean);
      if (!allowedHosts.some((allowed) => host === allowed || host.endsWith(`.${allowed}`))) return '';
      return candidate.origin;
    } catch {
      return '';
    }
  }

  private servicePayload(body: Record<string, unknown>, partial = false) {
    const data: Record<string, unknown> = {};
    const set = (key: string, value: unknown) => { if (!partial || body[key] !== undefined) data[key] = value; };
    set('name', this.text(body.name, 120));
    set('status', body.status === undefined
      ? (body.active === false ? 'draft' : 'published')
      : (body.status === 'published' ? 'published' : 'draft'));
    set('description', this.text(body.description, 1600));
    set('sessionStyle', body.sessionStyle === 'mini' ? 'mini' : 'full');
    set('coverImageUrl', this.text(body.coverImageUrl, 500));
    set('bookingVisibility', body.bookingVisibility === 'private' ? 'private' : 'public');
    if (!partial || body.timezone !== undefined) set('timezone', this.safeTimeZone(body.timezone || 'UTC'));
    if (!partial || body.availability !== undefined) {
      set('availability', Array.isArray(body.availability) && body.availability.length
        ? this.businessHours(body.availability) : []);
    }
    if (!partial || body.sessionDates !== undefined) {
      const used = new Set<string>();
      const dates = Array.isArray(body.sessionDates) ? body.sessionDates.slice(0, 100) : [];
      const sanitized = dates.map((item) => {
        const row = (item ?? {}) as Record<string, unknown>;
        const date = this.text(row.date, 10);
        const start = this.text(row.start, 5);
        const end = this.text(row.end, 5);
        const parsedDate = this.safeDate(date + 'T12:00:00.000Z');
        if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !parsedDate || parsedDate.toISOString().slice(0, 10) !== date ||
            !/^([01]\d|2[0-3]):[0-5]\d$/.test(start) || !/^([01]\d|2[0-3]):[0-5]\d$/.test(end) || end <= start) {
          throw new BadRequestException('Each session date needs a valid date and end time after its start time');
        }
        const key = date + ':' + start;
        if (used.has(key)) throw new BadRequestException('Session dates cannot contain duplicate start times');
        used.add(key);
        return { date, start, end };
      });
      set('sessionDates', sanitized);
    }
    if (!partial || body.intakeFields !== undefined) {
      const fields = Array.isArray(body.intakeFields) ? body.intakeFields.slice(0, 30) : [];
      const used = new Set<string>();
      const sanitized = fields.map((item) => {
        const field = (item ?? {}) as Record<string, unknown>;
        const label = this.text(field.label, 140);
        const name = this.text(field.name, 70).replace(/[^a-zA-Z0-9_-]/g, '-');
        if (!label || !name || used.has(name)) throw new BadRequestException('Booking intake questions need unique labels and keys');
        used.add(name);
        return { name, label, type: ['text', 'textarea', 'select', 'date'].includes(String(field.type)) ? String(field.type) : 'text',
          required: this.bool(field.required), options: this.text(field.options, 500) };
      });
      set('intakeFields', sanitized);
    }
    set('paymentPolicy', body.paymentPolicy === 'manual' ? 'manual' : 'none');
    set('bookingRules', body.bookingRules && typeof body.bookingRules === 'object' && !Array.isArray(body.bookingRules)
      ? {
        minNoticeHours: this.clampNumber((body.bookingRules as Record<string, unknown>).minNoticeHours, 0, 720, 1),
        maxAdvanceDays: this.clampNumber((body.bookingRules as Record<string, unknown>).maxAdvanceDays, 1, 730, 180),
        slotIntervalMinutes: this.clampNumber((body.bookingRules as Record<string, unknown>).slotIntervalMinutes, 5, 240, 30),
        autoConfirm: this.bool((body.bookingRules as Record<string, unknown>).autoConfirm),
      } : {});
    set('confirmationMessage', this.text(body.confirmationMessage, 1000));
    set('durationMinutes', this.clampNumber(body.durationMinutes, 15, 1440, 60));
    set('price', this.clampNumber(body.price, 0, 100000000, 0, false));
    set('currency', this.text(body.currency, 6).toUpperCase() || 'USD');
    set('location', this.text(body.location, 240));
    const color = this.text(body.sessionColor, 7);
    set('sessionColor', /^#[0-9a-f]{6}$/i.test(color) ? color : '#16bfa5');
    set('createProjectOnBooking', body.createProjectOnBooking === undefined ? true : this.bool(body.createProjectOnBooking));
    set('projectStage', this.text(body.projectStage, 60).toLowerCase() || 'inquiry');
    set('projectType', this.text(body.projectType, 60).toLowerCase() || 'portrait');
    set('active', body.active === undefined ? body.status === 'draft' ? false : true : this.bool(body.active));
    set('coworkerIds', this.ids(body.coworkerIds));
    return data;
  }

  private coworkerPayload(body: Record<string, unknown>, partial = false) {
    const data: Record<string, unknown> = {};
    const set = (key: string, value: unknown) => { if (!partial || body[key] !== undefined) data[key] = value; };
    set('name', this.text(body.name, 120));
    set('email', this.email(body.email));
    set('phone', this.text(body.phone, 60));
    set('role', this.text(body.role, 100) || 'Photographer');
    set('notes', this.text(body.notes, 1200));
    set('active', body.active === undefined ? true : this.bool(body.active));
    return data;
  }

  private async prepareActivitySchedule(userId:string,data:Record<string,any>,existing?:any) {
    const activities = data.studioDetails?.activities;
    if(!Array.isArray(activities)||!activities.length)return;
    const timezone=this.safeTimeZone((await this.ensureSettings(userId)).timezone);
    for(const activity of activities){
      const previous=existing?.studioDetails?.activities?.find((row:any)=>row.kind===activity.kind&&row.date===activity.date&&row.time===activity.time);
      activity.timezone=previous?.timezone||timezone;
      if(activity.date && !scheduledEventActivities({_id:'validate',kind:'event',studioDetails:{activities:[activity]}},timezone,new Date('1900-01-01'),new Date('2201-01-01')).length)
        throw new BadRequestException('Invalid activity date or time in studio timezone');
    }
  }

  private eventPayload(body: Record<string, unknown>, partial = false) {
    const data: Record<string, any> = {};
    const set = (key: string, value: unknown) => { if (!partial || body[key] !== undefined) data[key] = value; };
    set('title', this.text(body.title, 180));
    set('kind', ['booking', 'event'].includes(String(body.kind)) ? String(body.kind) : 'event');
    if(body.isBlock !== undefined) set('isBlock', this.bool(body.isBlock));
    set('eventType', this.text(body.eventType, 100) || 'Other');
    set('eventPeriod', ['full-day', 'morning', 'afternoon', 'evening', 'custom'].includes(String(body.eventPeriod)) ? String(body.eventPeriod) : 'custom');
    set('activity', this.text(body.activity, 120));
    set('description', this.text(body.description, 2000));
    set('status', ['pending', 'awaiting-client', 'confirmed', 'in-progress', 'completed', 'cancelled'].includes(String(body.status)) ? String(body.status) : 'confirmed');
    set('startAt', this.safeDate(body.startAt));
    set('endAt', this.safeDate(body.endAt));
    set('allDay', this.bool(body.allDay));
    set('location', this.text(body.location, 240));
    set('notes', this.text(body.notes, 2000));
    set('clientName', this.text(body.clientName, 120));
    set('clientEmail', this.email(body.clientEmail));
    set('clientPhone', this.text(body.clientPhone, 60));
    set('contactId', this.text(body.contactId, 80));
    set('projectId', this.text(body.projectId, 80));
    set('relatedEventId', this.text(body.relatedEventId, 80));
    set('serviceId', this.text(body.serviceId, 80));
    set('serviceName', this.text(body.serviceName, 120));
    set('coworkerIds', this.ids(body.coworkerIds));
    if (!partial || body.collaboratorPayments !== undefined) {
      const rows = Array.isArray(body.collaboratorPayments) ? body.collaboratorPayments.slice(0, 50) : [];
      const seen = new Set<string>();
      set('collaboratorPayments', rows.map((entry) => {
        const row = (entry ?? {}) as Record<string, unknown>;
        const coworkerId = this.text(row.coworkerId, 80);
        const rawAmount = Number(row.amount);
        if (!coworkerId || seen.has(coworkerId) || !Number.isFinite(rawAmount) || rawAmount < 0 || rawAmount > 100000000)
          throw new BadRequestException('Collaborator payments need a valid colleague and nonnegative amount');
        seen.add(coworkerId);
        const currency = this.text(row.currency || body.currency, 3).toUpperCase() || 'EUR';
        if (!/^[A-Z]{3}$/.test(currency)) throw new BadRequestException('Invalid collaborator payment currency');
        return { coworkerId, amount: Math.round(rawAmount * 100) / 100, currency };
      }));
    }
    set('collaboratorMemberTemplateId', this.text(body.collaboratorMemberTemplateId, 80));
    set('collaboratorExternalTemplateId', this.text(body.collaboratorExternalTemplateId, 80));
    set('participants', this.eventParticipants(body.participants));
    if (body.studioDetails !== undefined) data.studioDetails = normalizeStudioEventDetails(body.studioDetails);
    if (body.clientPayments !== undefined) data.clientPayments = normalizeClientPayments(body.clientPayments);
    set('amount', this.clampNumber(body.amount, 0, 100000000, 0, false));
    set('currency', /^[A-Z]{3}$/.test(String(body.currency || '').toUpperCase()) ? String(body.currency).toUpperCase() : 'EUR');
    set('paymentStatus', ['unpaid', 'deposit', 'paid'].includes(String(body.paymentStatus)) ? String(body.paymentStatus) : 'unpaid');
    set('depositAmount', this.clampNumber(body.depositAmount, 0, 100000000, 0, false));
    return data;
  }

  private applyClientPayments(data: Record<string, any>, existing?: Partial<BookingEvent>) {
    const ledger = data.clientPayments ?? existing?.clientPayments;
    if (!Array.isArray(ledger)) return; // Existing single-deposit records remain compatible.
    if (existing?.clientPayments?.length && data.currency !== undefined && data.currency !== existing.currency)
      throw new BadRequestException('Currency cannot change after event payments have been recorded');
    const amount = Number(data.amount ?? existing?.amount ?? 0);
    const totals = clientPaymentTotals(amount, ledger);
    data.paymentStatus = totals.paymentStatus;
    data.depositAmount = totals.depositAmount;
  }

  private async validateEventReferences(userId: string, data: Record<string, any>, currentEventId?: string) {
    if (data.projectId) {
      this.objectId(data.projectId, 'Project');
      if (!(await this.studioRecordModel.exists({ userId, kind: 'projects', _id: data.projectId })))
        throw new BadRequestException('Selected project does not belong to this studio');
    }
    if (data.contactId) {
      this.objectId(data.contactId, 'Contact');
      if (!(await this.studioRecordModel.exists({ userId, kind: 'contacts', _id: data.contactId })))
        throw new BadRequestException('Selected contact does not belong to this studio');
    }
    if(data.studioDetails?.sourceCommunicationId){
      this.objectId(data.studioDetails.sourceCommunicationId,'Communication');
      if(!(await this.studioRecordModel.exists({userId,kind:'communications',_id:data.studioDetails.sourceCommunicationId})))throw new BadRequestException('Selected communication does not belong to this studio');
    }
    if (Array.isArray(data.studioDetails?.people)) {
      const personContactIds: string[] = Array.from(new Set<string>(data.studioDetails.people.map((person: { contactId?: string }) => person.contactId).filter(Boolean)));
      for (const contactId of personContactIds) {
        this.objectId(contactId, 'Contact');
        if (!(await this.studioRecordModel.exists({ userId, kind: 'contacts', _id: contactId })))
          throw new BadRequestException('Selected person contact does not belong to this studio');
      }
    }
    if(Array.isArray(data.studioDetails?.locations)){
      const venueIds=Array.from(new Set<string>(data.studioDetails.locations.map((row:{venueId?:string})=>row.venueId).filter(Boolean)));
      for(const venueId of venueIds){this.objectId(venueId,'Venue');if(!(await this.studioRecordModel.exists({userId,kind:'venues',_id:venueId})))throw new BadRequestException('Selected venue does not belong to this studio');}
    }
    if (data.relatedEventId) {
      this.objectId(data.relatedEventId, 'Previous event');
      if (data.relatedEventId === currentEventId || !(await this.eventModel.exists({ _id: data.relatedEventId, userId })))
        throw new BadRequestException('The linked previous event is invalid');
    }
    if (Array.isArray(data.collaboratorPayments) && data.collaboratorPayments.length) {
      const selectedCoworkers = new Set((data.coworkerIds || []).map(String));
      const paymentCoworkerIds = data.collaboratorPayments.map((payment: { coworkerId: string }) => payment.coworkerId);
      if (paymentCoworkerIds.some((coworkerId: string) => !selectedCoworkers.has(coworkerId)))
        throw new BadRequestException('A collaborator payment can only be assigned to a selected collaborator');
      const validCoworkers = await this.coworkerModel.find({
        userId, _id: { $in: paymentCoworkerIds },
      }).select('_id').lean();
      if (validCoworkers.length !== paymentCoworkerIds.length)
        throw new BadRequestException('One or more collaborators with payments are unavailable');
    }
    for (const [field, type] of [
      ['collaboratorMemberTemplateId', 'collaborator-member'],
      ['collaboratorExternalTemplateId', 'collaborator-external'],
    ] as const) {
      if (!data[field]) continue;
      this.objectId(data[field], 'Collaborator email template');
      if (!(await this.studioRecordModel.exists({
        _id: data[field], userId, kind: 'templates', type,
      }))) throw new BadRequestException('The selected collaborator email template is unavailable');
    }
  }

  private eventParticipants(value: unknown) {
    if (!Array.isArray(value)) return [];
    return value.slice(0, 50).map((entry) => {
      const row = (entry ?? {}) as Record<string, unknown>;
      return {
        name: this.text(row.name, 120),
        email: this.email(row.email),
        phone: this.text(row.phone, 60),
        role: this.text(row.role, 80),
      };
    }).filter((person) => person.name);
  }

  private businessHours(value: unknown[]) {
    const map = new Map<number, BookingBusinessHour>();
    for (const entry of value) {
      const row = (entry ?? {}) as Record<string, unknown>;
      const day = Math.max(0, Math.min(6, Math.floor(Number(row.day))));
      map.set(day, {
        day,
        enabled: this.bool(row.enabled),
        start: this.time(row.start, '09:00'),
        end: this.time(row.end, '17:00'),
      });
    }
    return Array.from({ length: 7 }, (_, day) => map.get(day) ?? { day, enabled: day > 0 && day < 6, start: '09:00', end: '17:00' });
  }

  private text(value: unknown, max: number) {
    return String(value ?? '').trim().slice(0, max);
  }

  private email(value: unknown) {
    const email = this.text(value, 180).toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : '';
  }

  private bool(value: unknown) {
    if (typeof value === 'boolean') return value;
    return ['1', 'true', 'yes', 'on', 'enabled'].includes(String(value ?? '').trim().toLowerCase());
  }

  private clampNumber(value: unknown, min: number, max: number, fallback: number, integer = true) {
    const parsed = Number(value);
    if (!Number.isFinite(parsed)) return fallback;
    const result = Math.max(min, Math.min(max, parsed));
    return integer ? Math.round(result) : Math.round(result * 100) / 100;
  }

  private ids(value: unknown) {
    return [...new Set((Array.isArray(value) ? value : []).map(String).filter((id) => Types.ObjectId.isValid(id)))];
  }

  private safeDate(value: unknown) {
    if (!value) return null;
    const date = new Date(String(value));
    return Number.isNaN(date.getTime()) ? null : date;
  }

  private dateText(value: unknown) {
    const text = String(value ?? '').trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) throw new BadRequestException('A valid booking date is required');
    const date = new Date(`${text}T12:00:00.000Z`);
    if (Number.isNaN(date.getTime())) throw new BadRequestException('A valid booking date is required');
    return text;
  }

  private time(value: unknown, fallback: string) {
    const text = String(value ?? '').trim();
    return /^([01]\d|2[0-3]):[0-5]\d$/.test(text) ? text : fallback;
  }

  private safeTimeZone(value: unknown) {
    const timezone = this.text(value, 80) || 'UTC';
    try {
      new Intl.DateTimeFormat('en-US', { timeZone: timezone }).format(new Date());
      return timezone;
    } catch {
      return 'UTC';
    }
  }

  private objectId(value: string, label: string) {
    if (!Types.ObjectId.isValid(value)) throw new BadRequestException(`${label} is invalid`);
  }
}

function timeToMinutes(value: string) {
  const match = String(value || '').match(/^(\d{2}):(\d{2})$/);
  if (!match) return -1;
  return Number(match[1]) * 60 + Number(match[2]);
}

function minutesToTime(value: number) {
  const hour = Math.floor(value / 60).toString().padStart(2, '0');
  const minute = (value % 60).toString().padStart(2, '0');
  return `${hour}:${minute}`;
}

function wallTimeToUtc(dateText: string, timeText: string, timeZone: string) {
  const [year, month, day] = dateText.split('-').map(Number);
  const [hour, minute] = timeText.split(':').map(Number);
  const desired = Date.UTC(year, month - 1, day, hour, minute, 0, 0);
  let guess = desired;
  for (let attempt = 0; attempt < 3; attempt += 1) {
    const parts = new Intl.DateTimeFormat('en-US', {
      timeZone,
      year: 'numeric', month: '2-digit', day: '2-digit',
      hour: '2-digit', minute: '2-digit', hourCycle: 'h23',
    }).formatToParts(new Date(guess));
    const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));
    const represented = Date.UTC(Number(values.year), Number(values.month) - 1, Number(values.day), Number(values.hour), Number(values.minute));
    const delta = desired - represented;
    if (!delta) break;
    guess += delta;
  }
  return new Date(guess);
}
