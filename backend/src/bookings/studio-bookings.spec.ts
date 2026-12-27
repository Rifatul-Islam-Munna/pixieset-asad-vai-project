import { BadRequestException, GoneException, NotFoundException } from '@nestjs/common';
import { BookingsService } from './bookings.service';

const serviceId = '123456789012345678901234';
const otherServiceId = '223456789012345678901234';
const ownerId = '323456789012345678901234';

function fixture() {
  const svc: any = Object.create(BookingsService.prototype);
  Object.assign(svc, {
    resolveOwner: jest.fn().mockResolvedValue({ _id: { toString: () => ownerId }, name: 'Studio' }),
    ensureSettings: jest.fn().mockResolvedValue({
      enabled: true, timezone: 'Asia/Dhaka', minNoticeHours: 0, maxAdvanceDays: 60,
      businessHours: [],
    }),
    resolveShareLink: jest.fn().mockResolvedValue(null),
    logger: { warn: jest.fn(), error: jest.fn() },
    serviceModel: {
      findOne: jest.fn().mockReturnValue({
        lean: jest.fn().mockResolvedValue({
          _id: serviceId, userId: ownerId, active: true, name: 'Private minis',
          durationMinutes: 30, bookingVisibility: 'private',
        }),
      }),
    },
  });
  return svc;
}

describe('Studio Manager booking service settings', () => {
  it('returns owner-scoped sessions with server-side search and pagination', async () => {
    const svc = fixture();
    const chain: any = {
      select: jest.fn(), sort: jest.fn(), skip: jest.fn(), limit: jest.fn(), lean: jest.fn().mockResolvedValue([]),
    };
    chain.select.mockReturnValue(chain);
    chain.sort.mockReturnValue(chain);
    chain.skip.mockReturnValue(chain);
    chain.limit.mockReturnValue(chain);
    svc.eventModel = {
      find: jest.fn(() => chain),
      countDocuments: jest.fn().mockResolvedValue(0),
    };
    const result = await svc.listEvents(ownerId, { search: 'Jane', page: 2, limit: 20 });
    expect(svc.eventModel.find).toHaveBeenCalledWith(expect.objectContaining({
      userId: ownerId,
      $or: expect.arrayContaining([
        { title: { $regex: 'Jane', $options: 'i' } },
        { clientName: { $regex: 'Jane', $options: 'i' } },
      ]),
    }));
    expect(chain.skip).toHaveBeenCalledWith(20);
    expect(chain.limit).toHaveBeenCalledWith(20);
    expect(result).toEqual({ items: [], total: 0, page: 2, limit: 20 });
  });
  it('persists and validates per-session availability, booking rules and intake fields', () => {
    const svc = fixture();
    const data: any = svc.servicePayload({
      name: 'Holiday Minis', sessionStyle: 'mini',
      durationMinutes: 30, price: 150, currency: 'USD',
      bookingVisibility: 'private', timezone: 'Asia/Dhaka',
      bookingRules: { minNoticeHours: 48, maxAdvanceDays: 90, slotIntervalMinutes: 15, autoConfirm: true },
      availability: [{ day: 1, enabled: true, start: '10:00', end: '16:00' }],
      intakeFields: [{ name: 'pet', label: 'Bringing a pet?', type: 'select', required: true, options: 'Yes,No' }],
      paymentPolicy: 'manual',
      confirmationMessage: 'Thank you for your enquiry',
    }, false);
    expect(data.sessionStyle).toBe('mini');
    expect(data.bookingVisibility).toBe('private');
    expect(data.bookingRules.minNoticeHours).toBe(48);
    expect(data.bookingRules.maxAdvanceDays).toBe(90);
    expect(data.bookingRules.slotIntervalMinutes).toBe(15);
    expect(data.bookingRules.autoConfirm).toBe(true);
    expect(data.timezone).toBe('Asia/Dhaka');
    expect(data.intakeFields).toHaveLength(1);
    expect(data.intakeFields[0].required).toBe(true);
    expect(data.paymentPolicy).toBe('manual');
  });

  it('creates private drafts with date-specific slots and project defaults', () => {
    const svc = fixture();
    const data: any = svc.servicePayload({
      name: 'Spring Minis', status: 'draft', active: false,
      sessionDates: [{ date: '2027-04-12', start: '09:00', end: '13:00' }],
      sessionColor: '#e65b32', createProjectOnBooking: false,
      projectStage: 'inquiry', projectType: 'portrait',
    }, false);
    expect(data.status).toBe('draft');
    expect(data.active).toBe(false);
    expect(data.sessionDates).toEqual([{ date: '2027-04-12', start: '09:00', end: '13:00' }]);
    expect(data.sessionColor).toBe('#e65b32');
    expect(data.createProjectOnBooking).toBe(false);
  });

  it('does not fall back to weekly hours outside explicitly configured mini-session dates', async () => {
    const svc = fixture();
    svc.coworkerModel = { find: () => ({ select: () => ({ lean: async () => [] }) }) };
    svc.eventModel = { find: () => ({ select: () => ({ lean: async () => [] }) }) };
    const settings = { timezone: 'Asia/Dhaka', minNoticeHours: 0, maxAdvanceDays: 365, slotIntervalMinutes: 30, businessHours: [
      { day: 2, enabled: true, start: '09:00', end: '17:00' },
    ] };
    const service = {
      durationMinutes: 30, timezone: 'Asia/Dhaka', availability: [{ day: 2, enabled: true, start: '09:00', end: '17:00' }],
      sessionDates: [{ date: '2027-01-04', start: '10:00', end: '12:00' }], bookingRules: { minNoticeHours: 0, maxAdvanceDays: 365, slotIntervalMinutes: 30 },
    };
    const slots = await (svc as any).availableSlots(ownerId, settings, service, '2027-01-05');
    expect(slots).toHaveLength(0);
  });

  it('rejects invalid and duplicate session date windows', () => {
    const svc = fixture();
    expect(() => svc.servicePayload({ name: 'Minis', sessionDates: [{ date: 'not-a-date', start: '09:00', end: '12:00' }] }, false))
      .toThrow(BadRequestException);
    expect(() => svc.servicePayload({ name: 'Minis', sessionDates: [
      { date: '2027-04-12', start: '09:00', end: '12:00' },
      { date: '2027-04-12', start: '09:00', end: '13:00' },
    ] }, false)).toThrow(BadRequestException);
  });

  it('rejects duplicate intake question keys', () => {
    const svc = fixture();
    expect(() => svc.servicePayload({
      name: 'Portraits',
      intakeFields: [
        { name: 'client-name', label: 'Client name', type: 'text' },
        { name: 'client-name', label: 'Name again', type: 'text' },
      ],
    }, false)).toThrow(BadRequestException);
  });

  it('creates a private invitation linked to a contact owned by the current studio', async () => {
    const svc = fixture();
    const contactId = otherServiceId;
    const contact = { _id: contactId, title: 'Jane Smith', email: 'jane@example.com' };
    svc.userModel = { findById: () => ({ select: () => ({ lean: async () => ({ _id: ownerId, username: 'studio', name: 'Studio' }) }) }) };
    svc.studioRecordModel = { findOne: jest.fn(() => ({ select: () => ({ lean: async () => contact }) })) };
    svc.serviceModel = { findOne: jest.fn(() => ({ select: () => ({ lean: async () => ({ _id: serviceId, name: 'Private minis' }) }) })) };
    svc.shareLinkModel = { create: jest.fn(async (payload) => ({ toObject: () => ({ _id: 'invite-id', ...payload }) })) };
    svc.shareLinkUrl = jest.fn(() => 'http://localhost:3000/book/studio?invite=token');
    const result = await svc.createShareLink(ownerId, {
      serviceId, contactId, recipientName: 'Wrong name', recipientEmail: 'wrong@example.com',
      expiresAt: new Date(Date.now() + 86400000).toISOString(), sendEmail: false,
    });
    expect(svc.studioRecordModel.findOne).toHaveBeenCalledWith({ _id: contactId, userId: ownerId, kind: 'contacts' });
    expect(svc.shareLinkModel.create).toHaveBeenCalledWith(expect.objectContaining({
      contactId, recipientName: 'Jane Smith', recipientEmail: 'jane@example.com',
    }));
    expect(result.contactId).toBe(contactId);
  });

  it('does not allow a private invitation to reference another owner contact', async () => {
    const svc = fixture();
    svc.userModel = { findById: () => ({ select: () => ({ lean: async () => ({ _id: ownerId, username: 'studio', name: 'Studio' }) }) }) };
    svc.studioRecordModel = { findOne: jest.fn(() => ({ select: () => ({ lean: async () => null }) })) };
    svc.shareLinkModel = { create: jest.fn() };
    await expect(svc.createShareLink(ownerId, {
      serviceId, contactId: otherServiceId, recipientEmail: 'jane@example.com',
      expiresAt: new Date(Date.now() + 86400000).toISOString(),
    })).rejects.toBeInstanceOf(NotFoundException);
    expect(svc.shareLinkModel.create).not.toHaveBeenCalled();
  });

  it('lists only published public session types on the Booking Site landing page', async () => {
    const svc = fixture();
    svc.resolveOwner = jest.fn().mockResolvedValue({ _id: { toString: () => ownerId }, name: 'Studio' });
    svc.ensureSettings = jest.fn().mockResolvedValue({ timezone: 'Asia/Dhaka' });
    const query = {
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue([]),
    };
    svc.serviceModel = { find: jest.fn(() => query) };
    svc.homepageModel = { findOne: jest.fn(() => ({ select: () => ({ lean: async () => null }) })) };
    await svc.publicDetails('studio');
    expect(svc.serviceModel.find).toHaveBeenCalledWith({
      userId: ownerId, active: true, status: 'published', bookingVisibility: { $ne: 'private' },
    });
  });

  it('requires an invitation for private sessions before issuing availability', async () => {
    const svc = fixture();
    await expect(svc.publicAvailability('owner', serviceId, '2027-01-06')).rejects.toBeInstanceOf(NotFoundException);
  });

  it('rejects an invitation for a different private session', async () => {
    const svc = fixture();
    svc.resolveShareLink.mockResolvedValue({ token: 'some-token', serviceId: otherServiceId });
    await expect(svc.publicAvailability('owner', serviceId, '2027-01-06', 'some-token'))
      .rejects.toBeInstanceOf(BadRequestException);
  });

  it('normalizes the full calendar event details including custom event types, finances and participants', () => {
    const svc = fixture();
    const data: any = (svc as any).eventPayload({
      title: 'Wedding day',
      eventType: 'Wedding & Baptism',
      eventPeriod: 'full-day',
      activity: 'Ceremony',
      description: 'Main event details',
      amount: 1000,
      currency: 'eur',
      paymentStatus: 'deposit',
      depositAmount: 250,
      coworkerIds: [otherServiceId],
      collaboratorPayments: [{ coworkerId: otherServiceId, amount: 275, currency: 'EUR' }],
      participants: [
        { name: 'Alice', email: 'ALICE@example.com', phone: '123', role: 'Bride' },
        { name: '', email: 'not-used@example.com' },
      ],
    });
    expect(data.eventType).toBe('Wedding & Baptism');
    expect(data.eventPeriod).toBe('full-day');
    expect(data.activity).toBe('Ceremony');
    expect(data.description).toBe('Main event details');
    expect(data.amount).toBe(1000);
    expect(data.currency).toBe('EUR');
    expect(data.paymentStatus).toBe('deposit');
    expect(data.depositAmount).toBe(250);
    expect(data.collaboratorPayments).toEqual([{ coworkerId: otherServiceId, amount: 275, currency: 'EUR' }]);
    expect(data.participants).toEqual([{ name: 'Alice', email: 'alice@example.com', phone: '123', role: 'Bride' }]);
  });

  it('rejects collaborator payment unless the colleague is assigned to this event', async () => {
    const svc = fixture();
    svc.coworkerModel = {
      find: jest.fn(() => ({ select: jest.fn().mockReturnThis(), lean: async () => [{ _id: otherServiceId }] })),
    };
    await expect((svc as any).validateEventReferences(ownerId, {
      coworkerIds: [], collaboratorPayments: [{ coworkerId: otherServiceId, amount: 100, currency: 'EUR' }],
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(svc.coworkerModel.find).not.toHaveBeenCalled();
  });

  it('rejects collaborator payment for a colleague outside the current studio', async () => {
    const svc = fixture();
    svc.coworkerModel = {
      find: jest.fn(() => ({ select: jest.fn().mockReturnThis(), lean: async () => [] })),
    };
    await expect((svc as any).validateEventReferences(ownerId, {
      coworkerIds: [otherServiceId], collaboratorPayments: [{ coworkerId: otherServiceId, amount: 100, currency: 'EUR' }],
    })).rejects.toBeInstanceOf(BadRequestException);
    expect(svc.coworkerModel.find).toHaveBeenCalledWith({ userId: ownerId, _id: { $in: [otherServiceId] } });
  });

  it('rejects calendar links to contacts outside the current studio', async () => {
    const svc = fixture();
    svc.studioRecordModel = { exists: jest.fn().mockResolvedValue(null) };
    await expect((svc as any).validateEventReferences(ownerId, { contactId: otherServiceId }))
      .rejects.toBeInstanceOf(BadRequestException);
    expect(svc.studioRecordModel.exists).toHaveBeenCalledWith({
      userId: ownerId, kind: 'contacts', _id: otherServiceId,
    });
  });

  it('sends collaborator notifications only to assigned studio colleagues with email addresses', async () => {
    const svc = fixture();
    svc.eventModel = {
      findOne: jest.fn(() => ({ lean: async () => ({
        _id: serviceId, userId: ownerId, title: 'Wedding', startAt: new Date('2027-05-01T10:00:00Z'),
        location: 'Studio', coworkerIds: [otherServiceId],
      }) })),
    };
    svc.coworkerModel = {
      find: jest.fn(() => ({ lean: async () => [
        { _id: otherServiceId, userId: ownerId, name: 'Alex', email: 'alex@example.com', active: true },
        { _id: serviceId, userId: ownerId, name: 'No email', email: '', active: true },
      ] })),
    };
    svc.userModel = {
      findById: jest.fn(() => ({ select: () => ({ lean: async () => ({ name: 'Studio Owner' }) }) })),
    };
    svc.syncEventInvitations = jest.fn().mockResolvedValue(undefined);
    svc.collaborationInvitationModel = {
      find: jest.fn(() => ({ lean: async () => [{
        recipientType: 'external', recipientEmail: 'alex@example.com',
        status: 'sent', emailStatus: 'sent',
      }] })),
    };
    const result = await svc.notifyEventCollaborators(ownerId, serviceId);
    expect(result).toEqual({ total: 1, sent: 1, failed: 0, pending: 0 });
    expect(svc.syncEventInvitations).toHaveBeenCalledWith(ownerId, expect.objectContaining({ _id: serviceId }), true);
  });

  it('creates an in-platform invitation and sends acceptance instructions to a matching Gallerista account', async () => {
    const svc = fixture();
    const recipientId = '423456789012345678901234';
    svc.coworkerModel = {
      find: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        lean: async () => [{ _id: otherServiceId, name: 'Alex', email: 'ALEX@example.com', active: true }],
      })),
    };
    svc.userModel = {
      find: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        lean: async () => [{ _id: recipientId, name: 'Alex Photographer', email: 'alex@example.com' }],
      })),
      findById: jest.fn(() => ({
        select: () => ({ lean: async () => ({ businessName: 'Studio One' }) }),
      })),
    };
    svc.collaborationInvitationModel = {
      find: jest.fn(() => ({ lean: async () => [] })),
      findOneAndUpdate: jest.fn(() => ({ lean: async () => ({ _id: serviceId, status: 'pending' }) })),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    svc.configService = { get: jest.fn().mockReturnValue('https://gallerista.test') };
    svc.studioRecordModel = {
      findOne: jest.fn(() => ({ lean: async () => ({
        details: {
          subject: 'Custom invitation for {{event_title}}',
          content: 'Hello {{collaborator_name}}, {{studio_name}} invites you to {{event_title}} at {{event_location}}.',
        },
      }) })),
    };
    svc.sendStudioEmail = jest.fn().mockResolvedValue({ sent: true });

    await (svc as any).syncEventInvitations(ownerId, {
      _id: serviceId, title: 'Wedding day', status: 'confirmed',
      startAt: new Date('2027-05-01T10:00:00Z'), location: 'Main venue',
      coworkerIds: [otherServiceId],
      collaboratorMemberTemplateId: '923456789012345678901234',
    });

    expect(svc.userModel.find).toHaveBeenCalledWith({
      email: { $in: ['alex@example.com'] }, _id: { $ne: ownerId },
    });
    expect(svc.collaborationInvitationModel.findOneAndUpdate).toHaveBeenCalledWith(
      { ownerUserId: ownerId, eventId: serviceId, recipientUserId: recipientId },
      expect.objectContaining({ $set: expect.objectContaining({
        coworkerId: otherServiceId, recipientEmail: 'alex@example.com', status: 'pending',
      }), $unset:{notificationReadAt:1,notificationDismissedAt:1} }),
      expect.objectContaining({ upsert: true }),
    );
    expect(svc.sendStudioEmail).toHaveBeenCalledWith(ownerId, expect.objectContaining({
      to: 'alex@example.com',
      subject: 'Custom invitation for Wedding day',
      text: expect.stringContaining('Hello Alex Photographer, Studio One invites you to Wedding day at Main venue.'),
      html: expect.stringContaining('See in dashboard'),
    }), expect.objectContaining({ sourceKind: 'booking-collaboration-invitation', sourceId: serviceId }));
    expect(svc.sendStudioEmail.mock.calls[0][1].html).toContain(
      'https://gallerista.test/dashboard/studio-management/collaborations',
    );
    expect(svc.collaborationInvitationModel.updateOne).toHaveBeenCalledWith(
      { _id: serviceId, ownerUserId: ownerId, eventId: serviceId },
      expect.objectContaining({ $set: expect.objectContaining({
        status: 'pending', emailStatus: 'sent',
      }) }),
    );
  });

  it('uses the saved default member invitation template when an event has no template override', async () => {
    const svc = fixture();
    const recipientId = '423456789012345678901234';
    const defaultTemplateId = '923456789012345678901234';
    svc.coworkerModel = {
      find: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        lean: async () => [{ _id: otherServiceId, name: 'Alex', email: 'alex@example.com', active: true }],
      })),
    };
    svc.userModel = {
      find: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        lean: async () => [{ _id: recipientId, name: 'Alex Photographer', email: 'alex@example.com' }],
      })),
      findById: jest.fn(() => ({ select: () => ({ lean: async () => ({ businessName: 'Studio One' }) }) })),
    };
    svc.collaborationInvitationModel = {
      find: jest.fn(() => ({ lean: async () => [] })),
      findOneAndUpdate: jest.fn(() => ({ lean: async () => ({ _id: serviceId, status: 'pending' }) })),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    svc.configService = { get: jest.fn().mockReturnValue('https://gallerista.test') };
    svc.studioRecordModel = {
      findOne: jest.fn((query: Record<string, unknown>) => ({
        lean: async () => query['details.defaultFor']
          ? query.type === 'collaborator-member' ? { _id: defaultTemplateId } : null
          : query._id === defaultTemplateId ? { details: {
              subject: 'Default: {{event_title}}',
              content: 'Welcome {{collaborator_name}} to {{event_title}} for {{studio_name}}.',
            } } : null,
      })),
    };
    svc.sendStudioEmail = jest.fn().mockResolvedValue({ sent: true });

    await (svc as any).syncEventInvitations(ownerId, {
      _id: serviceId, title: 'Portrait day', status: 'confirmed',
      startAt: new Date('2027-05-01T10:00:00Z'), location: 'Studio',
      coworkerIds: [otherServiceId],
    });

    expect(svc.collaborationInvitationModel.findOneAndUpdate).toHaveBeenCalledWith(
      { ownerUserId: ownerId, eventId: serviceId, recipientUserId: recipientId },
      expect.objectContaining({ $set: expect.objectContaining({ emailTemplateId: defaultTemplateId }) }),
      expect.objectContaining({ upsert: true }),
    );
    expect(svc.sendStudioEmail).toHaveBeenCalledWith(ownerId, expect.objectContaining({
      subject: 'Default: Portrait day',
      text: expect.stringContaining('Welcome Alex Photographer to Portrait day for Studio One.'),
    }), expect.anything());
  });

  it('sends an external collaborator email without a dashboard button when no Gallerista account matches', async () => {
    const svc = fixture();
    svc.coworkerModel = {
      find: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        lean: async () => [{ _id: otherServiceId, name: 'External', email: 'external@example.com', active: true }],
      })),
    };
    svc.userModel = {
      find: jest.fn(() => ({ select: jest.fn().mockReturnThis(), lean: async () => [] })),
      findById: jest.fn(() => ({ select: () => ({ lean: async () => ({ businessName: 'Studio One' }) }) })),
    };
    svc.collaborationInvitationModel = {
      find: jest.fn(() => ({ lean: async () => [] })),
      findOneAndUpdate: jest.fn(() => ({ lean: async () => ({ _id: serviceId, status: 'pending' }) })),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };
    svc.configService = { get: jest.fn().mockReturnValue('https://gallerista.test') };
    svc.studioRecordModel = {
      findOne: jest.fn(() => ({ lean: async () => ({
        details: {
          subject: 'External assignment: {{event_title}}',
          content: 'Hello {{collaborator_name}}. Please contact {{studio_name}} about {{event_title}}. {{dashboard_url}}',
        },
      }) })),
    };
    svc.sendStudioEmail = jest.fn().mockResolvedValue({ sent: true });

    await (svc as any).syncEventInvitations(ownerId, {
      _id: serviceId, title: 'Portrait', status: 'confirmed',
      startAt: new Date('2027-05-01T10:00:00Z'), endAt: new Date('2027-05-01T11:00:00Z'),
      coworkerIds: [otherServiceId],
      collaboratorExternalTemplateId: '923456789012345678901234',
    });

    expect(svc.collaborationInvitationModel.findOneAndUpdate).toHaveBeenCalledWith(
      { ownerUserId: ownerId, eventId: serviceId, recipientUserId: 'external:external@example.com' },
      expect.objectContaining({ $set: expect.objectContaining({
        recipientType: 'external', recipientEmail: 'external@example.com', status: 'pending',
      }) }),
      expect.any(Object),
    );
    expect(svc.sendStudioEmail).toHaveBeenCalledWith(ownerId, expect.objectContaining({
      to: 'external@example.com',
      subject: 'External assignment: Portrait',
      text: expect.stringContaining('Hello External. Please contact Studio One about Portrait.'),
      html: expect.not.stringContaining('See in dashboard'),
    }), expect.objectContaining({ sourceKind: 'booking-collaboration-invitation', sourceId: serviceId }));
    expect(svc.collaborationInvitationModel.updateOne).toHaveBeenCalledWith(
      { _id: serviceId, ownerUserId: ownerId, eventId: serviceId },
      expect.objectContaining({ $set: expect.objectContaining({ status: 'sent', emailStatus: 'sent' }) }),
    );
  });

  it('lets only the invited platform user accept an event and verifies the owner still assigned them', async () => {
    const svc = fixture();
    const invitationId = '523456789012345678901234';
    const recipientId = '423456789012345678901234';
    svc.collaborationInvitationModel = {
      findOne: jest.fn(() => ({ lean: async () => ({
        _id: invitationId, ownerUserId: ownerId, recipientUserId: recipientId,
        eventId: serviceId, coworkerId: otherServiceId, status: 'pending',
      }) })),
      findOneAndUpdate: jest.fn(() => ({ lean: async () => ({ status: 'accepted' }) })),
    };
    svc.eventModel = {
      findOne: jest.fn(() => ({ lean: async () => ({
        _id: serviceId, userId: ownerId, coworkerIds: [otherServiceId], status: 'confirmed',
      }) })),
    };

    const result = await svc.acceptCollaborationInvitation(recipientId, invitationId);
    expect(result).toEqual({ accepted: true });
    expect(svc.collaborationInvitationModel.findOne).toHaveBeenCalledWith({
      _id: invitationId, recipientUserId: recipientId,
    });
    expect(svc.eventModel.findOne).toHaveBeenCalledWith({
      _id: serviceId, userId: ownerId, coworkerIds: otherServiceId, status: { $ne: 'cancelled' },
    });
    expect(svc.collaborationInvitationModel.findOneAndUpdate).toHaveBeenCalledWith(
      { _id: invitationId, recipientUserId: recipientId, status: 'pending' },
      expect.objectContaining({ $set: expect.objectContaining({ status: 'accepted' }) }),
      { returnDocument: 'after' },
    );
  });

  it('rejects an attempt to accept another users collaboration invitation', async () => {
    const svc = fixture();
    svc.collaborationInvitationModel = {
      findOne: jest.fn(() => ({ lean: async () => null })),
    };
    await expect(svc.acceptCollaborationInvitation(ownerId, serviceId))
      .rejects.toBeInstanceOf(NotFoundException);
  });

  it('revokes a pending collaboration invitation if its owner removes the collaborator', async () => {
    const svc = fixture();
    svc.coworkerModel = {
      find: jest.fn(() => ({
        select: jest.fn().mockReturnThis(),
        lean: async () => [],
      })),
    };
    svc.collaborationInvitationModel = {
      find: jest.fn(() => ({ lean: async () => [{
        _id: serviceId, ownerUserId: ownerId, eventId: otherServiceId,
        recipientUserId: '423456789012345678901234', status: 'pending',
      }] })),
      updateOne: jest.fn().mockResolvedValue({ modifiedCount: 1 }),
    };

    await (svc as any).syncEventInvitations(ownerId, {
      _id: otherServiceId, status: 'confirmed', coworkerIds: [],
    });

    expect(svc.collaborationInvitationModel.updateOne).toHaveBeenCalledWith(
      { _id: serviceId, status: 'pending' },
      expect.objectContaining({ $set: expect.objectContaining({ status: 'revoked' }) }),
    );
  });

  it('returns pending collaboration invitations and accepted events on the recipient calendar', async () => {
    const svc = fixture();
    const recipientId = '423456789012345678901234';
    const acceptedInvitationId = '523456789012345678901234';
    const pendingInvitationId = '623456789012345678901234';
    const acceptedEventId = '723456789012345678901234';
    const pendingEventId = '823456789012345678901234';
    const acceptedEvent = {
      _id: acceptedEventId, userId: ownerId, title: 'Shared wedding',
      startAt: new Date('2027-01-15T09:00:00.000Z'), endAt: new Date('2027-01-15T18:00:00.000Z'),
      status: 'confirmed', kind: 'event', eventType: 'wedding', location: 'Main venue',
      notes: 'Owner private notes', clientEmail: 'client@example.com', amount: 2500,
    };
    const pendingEvent = {
      _id: pendingEventId, userId: ownerId, title: 'Pending portrait',
      startAt: new Date('2027-01-18T09:00:00.000Z'), endAt: new Date('2027-01-18T10:00:00.000Z'),
      status: 'confirmed', kind: 'event', location: 'Studio',
    };
    const recipientInvitations = [
      {
        _id: acceptedInvitationId, ownerUserId: ownerId, recipientUserId: recipientId,
        eventId: acceptedEventId, coworkerId: otherServiceId, status: 'accepted',
        invitedAt: new Date('2026-12-01T08:00:00.000Z'),
      },
      {
        _id: pendingInvitationId, ownerUserId: ownerId, recipientUserId: recipientId,
        eventId: pendingEventId, coworkerId: otherServiceId, status: 'pending',
        invitedAt: new Date('2026-12-01T09:00:00.000Z'),
      },
    ];
    const query = (value: any) => ({
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue(value),
    });
    svc.ensureSettings = jest.fn().mockResolvedValue({ timezone: 'UTC' });
    svc.userModel = {
      findById: jest.fn(() => query({
        _id: recipientId, username: 'recipient', name: 'Recipient',
        businessName: 'Recipient Studio', email: 'recipient@example.com',
      })),
      find: jest.fn(() => query([{ _id: ownerId, name: 'Owner', businessName: 'Owner Studio' }])),
    };
    svc.serviceModel = { find: jest.fn(() => query([])) };
    svc.coworkerModel = { find: jest.fn(() => query([])) };
    svc.eventModel = {
      find: jest.fn((filter: any) => query(filter.$or && !filter.userId ? [acceptedEvent, pendingEvent] : [])),
    };
    svc.shareLinkModel = { find: jest.fn(() => query([])) };
    svc.homepageModel = { findOne: jest.fn(() => query(null)) };
    svc.collaborationInvitationModel = {
      find: jest.fn((filter: any) => query(filter.recipientUserId ? recipientInvitations : [])),
    };
    svc.studioRecordModel = { find: jest.fn(() => query([])) };

    const result = await svc.overview(recipientId);
    expect(result.invitations).toHaveLength(1);
    expect(result.invitations[0]).toEqual(expect.objectContaining({
      _id: pendingInvitationId, eventId: pendingEventId,
      eventTitle: 'Pending portrait', ownerName: 'Owner Studio',
    }));
    expect(result.events).toHaveLength(1);
    expect(result.events[0]).toEqual(expect.objectContaining({
      _id: acceptedEventId, title: 'Shared wedding', shared: true,
      sharedBy: 'Owner Studio', userId: '', notes: '', clientEmail: '',
      amount: 0, source: 'shared',
    }));
    expect(result.events[0].sharedColor).toMatch(/^#[0-9a-f]{6}$/i);
  });

  it('shows each member and external collaborator email with its own delivery and acceptance status', async () => {
    const svc = fixture();
    const now = new Date();
    const event = {
      _id: serviceId, userId: ownerId, title: 'Studio event',
      startAt: now, endAt: new Date(now.getTime() + 3600000),
      status: 'confirmed', kind: 'event', coworkerIds: [otherServiceId],
    };
    const invitations = [
      {
        _id: '523456789012345678901234', ownerUserId: ownerId, eventId: serviceId,
        coworkerId: otherServiceId, recipientUserId: '423456789012345678901234',
        recipientType: 'member', recipientEmail: 'member@example.com',
        recipientName: 'Member', status: 'pending', emailStatus: 'sent',
      },
      {
        _id: '623456789012345678901234', ownerUserId: ownerId, eventId: serviceId,
        coworkerId: otherServiceId, recipientUserId: 'external:outside@example.com',
        recipientType: 'external', recipientEmail: 'outside@example.com',
        recipientName: 'External', status: 'sent', emailStatus: 'sent',
      },
    ];
    const query = (value: any) => ({
      select: jest.fn().mockReturnThis(),
      sort: jest.fn().mockReturnThis(),
      limit: jest.fn().mockReturnThis(),
      lean: jest.fn().mockResolvedValue(value),
    });
    svc.ensureSettings = jest.fn().mockResolvedValue({ timezone: 'UTC' });
    svc.userModel = {
      findById: jest.fn(() => query({ _id: ownerId, username: 'owner', name: 'Owner Studio' })),
      find: jest.fn(() => query([])),
    };
    svc.serviceModel = { find: jest.fn(() => query([])) };
    svc.coworkerModel = {
      find: jest.fn(() => query([{ _id: otherServiceId, name: 'Member', email: 'member@example.com' }])),
    };
    svc.eventModel = { find: jest.fn(() => query([event])) };
    svc.shareLinkModel = { find: jest.fn(() => query([])) };
    svc.homepageModel = { findOne: jest.fn(() => query(null)) };
    svc.collaborationInvitationModel = {
      find: jest.fn((filter: any) => query(filter.recipientUserId ? [] : invitations)),
    };
    svc.studioRecordModel = { find: jest.fn(() => query([])) };

    const result = await svc.overview(ownerId);
    expect(result.events).toHaveLength(1);
    expect(result.events[0].collaboratorStatuses).toEqual(expect.arrayContaining([
      expect.objectContaining({
        recipientEmail: 'member@example.com', recipientType: 'member',
        status: 'pending', emailStatus: 'sent',
      }),
      expect.objectContaining({
        recipientEmail: 'outside@example.com', recipientType: 'external',
        status: 'sent', emailStatus: 'sent',
      }),
    ]));
  });
});
