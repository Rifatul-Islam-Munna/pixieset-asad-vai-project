import { BadRequestException } from '@nestjs/common';
import { normalizeStudioEventDetails } from '../bookings/studio-event-details';
import { validateTaskSchedule } from './studio-task-schedule';
import { BookingsService } from '../bookings/bookings.service';

describe('PhotoStudio reference workflow parity', () => {
  it('preserves linked people and both event activities', () => {
    const activity = {kind:'pre-wedding',date:'2027-06-17',time:'18:00',status:'planned',notes:'Portraits'};
    const nextDay = {kind:'next-day',date:'2027-06-20',time:'10:00',status:'completed',notes:''};
    const result = normalizeStudioEventDetails({people:[{id:'p1',contactId:'123456789012345678901234',role:'Bride',firstName:'Maria'}],activities:[activity,nextDay]});
    expect(result.people[0]).toMatchObject({id:'p1',contactId:'123456789012345678901234',role:'Bride',firstName:'Maria'});
    expect(result.activities).toEqual([activity,nextDay]);
    expect(normalizeStudioEventDetails({})).not.toHaveProperty('activities');
    expect(()=>normalizeStudioEventDetails({activities:[activity,activity]})).toThrow(BadRequestException);
    expect(()=>normalizeStudioEventDetails({activities:[{...activity,time:'25:00'}]})).toThrow(BadRequestException);
    expect(()=>normalizeStudioEventDetails({activities:[{...activity,date:'2027-02-30'}]})).toThrow(BadRequestException);
    expect(()=>normalizeStudioEventDetails({activities:[{...activity,kind:'other'}]})).toThrow(BadRequestException);
  });
  it('rejects linking a person from a different studio', async () => {
    const svc:any=Object.create(BookingsService.prototype);
    svc.studioRecordModel={exists:jest.fn().mockResolvedValue(null)};
    const contactId='123456789012345678901234';
    await expect(svc.validateEventReferences('owner',{studioDetails:{people:[{contactId}]}})).rejects.toThrow('does not belong');
    expect(svc.studioRecordModel.exists).toHaveBeenCalledWith({userId:'owner',kind:'contacts',_id:contactId});
    svc.studioRecordModel.exists.mockResolvedValue({_id:contactId});
    await expect(svc.validateEventReferences('owner',{studioDetails:{people:[{contactId}]}})).resolves.toBeUndefined();
  });
  it('persists per-studio task service choices and the intended event period',async()=>{
    const svc:any=Object.create(BookingsService.prototype);
    svc.ensureSettings=jest.fn().mockResolvedValue({});
    svc.settingModel={updateOne:jest.fn().mockResolvedValue({})};
    expect((await svc.workflowOptions('owner')).taskRoles).toContain('Photographer 2');
    await svc.updateWorkflowOptions('owner',{taskRoles:['Photographer 1','Editor','editor','']});
    expect(svc.settingModel.updateOne).toHaveBeenCalledWith({userId:'owner'},{$set:{taskRoles:['Photographer 1','Editor']}});
    expect(normalizeStudioEventDetails({intendedPeriod:'Summer 2027'})).toMatchObject({intendedPeriod:'Summer 2027'});
  });
  it('validates start dates, times and deadlines without requiring a schedule for old tasks', () => {
    expect(()=>validateTaskSchedule({},undefined)).not.toThrow();
    expect(()=>validateTaskSchedule({startDate:'2027-06-19',startTime:'17:00'},new Date('2027-06-19'))).not.toThrow();
    expect(()=>validateTaskSchedule({startDate:'2027-06-19',startTime:'17:00'},new Date('2027-06-18'))).toThrow(BadRequestException);
    expect(()=>validateTaskSchedule({startTime:'17:00'},null)).toThrow(BadRequestException);
    expect(()=>validateTaskSchedule({startDate:'2027-02-30'},null)).toThrow(BadRequestException);
    expect(()=>validateTaskSchedule({startDate:'2027-06-19',startTime:'24:00'},null)).toThrow(BadRequestException);
  });
  it('assembles a tenant-scoped year comparison without inventing results', async () => {
    const svc:any=Object.create(BookingsService.prototype);
    svc.settingModel={findOne:jest.fn().mockReturnValue({select:jest.fn().mockReturnValue({lean:jest.fn().mockResolvedValue({timezone:'Europe/Athens'})})})};
    svc.eventModel={collection:{name:'bookingevents'},aggregate:jest.fn()
      .mockResolvedValueOnce([{monthly:[{_id:{year:2026,month:6,kind:'event'},count:2},{_id:{year:2025,month:6,kind:'event'},count:3},{_id:{year:2026,month:5,kind:'booking'},count:4}],converted:[{count:1}],types:[],repeats:[],statusCounts:[{_id:{kind:'event',status:'confirmed'},count:2}],finance:[{_id:'EUR',booked:1000,received:300,outstanding:700}]}])
      .mockResolvedValueOnce([{balances:[{_id:'EUR',amount:110.25},{_id:'USD',amount:30}],unassigned:[{count:1}],unassignedTasks:[{count:4}],undatedEvents:[{count:2}],overduePayments:[{_id:"EUR",amount:50}],unpriced:[]}])};
    svc.studioRecordModel={aggregate:jest.fn().mockResolvedValue([{totals:[{_id:'2026',count:5}],sources:[],converted:[{count:3}],communicationTotals:[{_id:"2026",count:7},{_id:"2025",count:2}],communicationMonthly:[{_id:{year:"2026",month:"06"},count:7},{_id:{year:"2025",month:"06"},count:2}],communicationConverted:[{count:5}],communicationSources:[{_id:"Instagram",count:3}]}]),countDocuments:jest.fn().mockResolvedValue(2)};
    const report=await svc.yearlyWorkflowReport('owner','2026');
    expect(report.totals).toMatchObject({events:2,previousEvents:3,appointments:4,convertedContacts:3,convertedAppointments:1,contacts:5,communications:7,previousCommunications:2,convertedCommunications:5});
    expect(report.monthly).toHaveLength(12);
    expect(report.monthly[5]).toMatchObject({events:2,previousEvents:3,communications:7,previousCommunications:2});
    expect(report.finance).toEqual([{currency:'EUR',booked:1000,received:300,outstanding:700}]);
    expect(report.statusCounts).toEqual([{kind:'event',status:'confirmed',count:2}]);
    expect(report.attention).toMatchObject({balances:[{currency:'EUR',amount:110.25},{currency:'USD',amount:30}],unassigned:1,undatedTasks:2,unassignedTasks:4,undatedEvents:2,overduePayments:[{currency:"EUR",amount:50}]});
    expect(svc.eventModel.aggregate.mock.calls[0][0][0].$match.userId).toBe('owner');
    const pipeline=svc.eventModel.aggregate.mock.calls[0][0];
    expect(pipeline[0].$match).not.toHaveProperty('status');
    expect(pipeline[0].$match).not.toHaveProperty('$or');
    expect(pipeline[3].$facet.monthly[0].$match.$or).toHaveLength(2);
    expect(svc.studioRecordModel.aggregate.mock.calls[0][0][0].$match.userId).toBe('owner');
    await expect(svc.yearlyWorkflowReport('owner','oops')).rejects.toThrow('Invalid report year');
  });
});
