import { scheduledEventActivities, studioWallTime, eventRangeFilter } from '../bookings/studio-activity-schedule';
import { eventCreatedHistory, eventUpdatedHistory } from '../bookings/studio-event-history';
import { StudioService } from './studio.service';

describe('Reference workflow remaining gaps',()=>{
  const from=new Date('2027-06-01T00:00:00Z'),to=new Date('2027-07-01T00:00:00Z');
  const event={_id:'123456789012345678901234',title:'Wedding',kind:'event',status:'confirmed',coworkerIds:['photographer'],studioDetails:{activities:[{kind:'pre-wedding',date:'2027-06-18',time:'18:00',durationMinutes:90,timezone:'Europe/Athens',status:'planned'},{kind:'next-day',date:'2027-06-20',time:'',status:'completed',timezone:'Europe/Athens'}]}};
  it('schedules dated activities in studio timezone with duration and parent linkage',()=>{
    const entries=scheduledEventActivities(event,'UTC',from,to);
    expect(entries).toHaveLength(2);
    expect(entries[0]).toMatchObject({eventId:event._id,startAt:new Date('2027-06-18T15:00:00Z'),endAt:new Date('2027-06-18T16:30:00Z'),coworkerIds:['photographer']});
    expect(entries[1]).toMatchObject({allDay:true,startAt:new Date('2027-06-19T21:00:00Z'),endAt:new Date('2027-06-20T21:00:00Z')});
    expect(scheduledEventActivities({...event,status:'cancelled'},'UTC',from,to)).toEqual([]);
    expect(scheduledEventActivities(event,'UTC',new Date('2027-07-01'),new Date('2027-08-01'))).toEqual([]);
    expect(eventRangeFilter(from,to).$or[1]).toMatchObject({kind:'event'});
  });
  it('rejects nonexistent local times during daylight-saving changes',()=>{
    expect(studioWallTime('2027-03-28','03:30','Europe/Athens')).toBeNull();
  });
  it('records changed fields and state transitions without storing private values',()=>{
    expect(eventCreatedHistory('confirmed')).toMatchObject({action:'created',status:'confirmed'});
    expect(eventUpdatedHistory({title:'A'},{title:'A'})).toBeNull();
    const change=eventUpdatedHistory({status:'confirmed',notes:'private'},{status:'in-progress',notes:'new private note'});
    expect(change).toMatchObject({action:'updated',previousStatus:'confirmed',status:'in-progress',fields:['Status','Notes']});
    expect(JSON.stringify(change)).not.toContain('private');
  });
  it('matches email or normalized phone only inside the owner studio',async()=>{
    const service:any=Object.create(StudioService.prototype);
    const query={sort:jest.fn().mockReturnThis(),limit:jest.fn().mockReturnThis(),lean:jest.fn().mockResolvedValue([])};
    service.model={find:jest.fn().mockReturnValue(query)};
    await service.matchingContacts('owner',{email:'TEST@example.com',phone:'+30 690-123-4567'});
    const filter=service.model.find.mock.calls[0][0];
    expect(filter).toMatchObject({userId:'owner',kind:'contacts'});
    expect(filter.$or[0]).toEqual({email:'test@example.com'});
    expect(new RegExp(filter.$or.find(row=>row.phone).phone.$regex).test('+30 (690) 123 4567')).toBe(true);
    expect(new RegExp(filter.$or.find(row=>row.phone).phone.$regex).test('+30 690 123 4568')).toBe(false);
  });
  it('sends only an owner-owned task assignment to its assigned collaborator',async()=>{
    const service:any=Object.create(StudioService.prototype);
    const id='123456789012345678901234', coworkerId='223456789012345678901234';
    service.model={findOne:jest.fn().mockReturnValue({lean:jest.fn().mockResolvedValue({_id:id,title:'Edit photos',description:'Export JPEGs',details:{coworkerId,startDate:'2027-06-20'}})})};
    service.bookingCoworkerModel={findOne:jest.fn().mockReturnValue({lean:jest.fn().mockResolvedValue({email:'worker@example.com'})})};
    service.sendStudioEmail=jest.fn().mockResolvedValue({messageId:'sent'});
    await expect(service.notifyTaskAssignment('owner',id)).resolves.toMatchObject({sent:true,recipient:'worker@example.com'});
    expect(service.model.findOne).toHaveBeenCalledWith({_id:id,userId:'owner',kind:'todos'});
    expect(service.bookingCoworkerModel.findOne).toHaveBeenCalledWith({_id:coworkerId,userId:'owner',active:true});
    expect(service.sendStudioEmail).toHaveBeenCalledWith('owner',expect.objectContaining({to:'worker@example.com',subject:'Task assignment: Edit photos'}),expect.objectContaining({sourceKind:'task-assignment'}));
    service.bookingCoworkerModel.findOne.mockReturnValue({lean:jest.fn().mockResolvedValue(null)});
    await expect(service.notifyTaskAssignment('owner',id)).rejects.toThrow('no available email');
    expect(service.sendStudioEmail).toHaveBeenCalledTimes(1);
  });
});
