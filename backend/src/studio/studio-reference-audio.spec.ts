import { StudioNotificationService } from './studio-notification.service';
import { StudioService } from './studio.service';
import { normalizeStudioEventDetails, validateWeddingPeople } from '../bookings/studio-event-details';
import { BookingsService } from '../bookings/bookings.service';

const id='123456789012345678901234', coworkerId='223456789012345678901234',eventId='323456789012345678901234',memberId='423456789012345678901234';
const query=(value:any)=>({select:jest.fn().mockReturnThis(),sort:jest.fn().mockReturnThis(),limit:jest.fn().mockReturnThis(),lean:jest.fn().mockResolvedValue(value)});
describe('Audio-confirmed studio workflows',()=>{
  it('persists a personal task notification only for the assigned account and owner-owned records',async()=>{
    const svc:any=Object.create(StudioNotificationService.prototype);
    svc.coworkers={findOne:jest.fn().mockReturnValue(query({email:'worker@example.com'}))};
    svc.events={findOne:jest.fn().mockReturnValue(query({title:'Wedding'}))};
    svc.users={findOne:jest.fn().mockReturnValue(query({_id:memberId}))};
    svc.records={updateOne:jest.fn().mockResolvedValue({}),updateMany:jest.fn().mockResolvedValue({})};
    const task={_id:id,title:'Photo 2',description:'Photograph reception',details:{eventId,coworkerId,taskRole:'Photographer 2'}};
    await expect(svc.publishAssignment('owner',task)).resolves.toBe(true);
    expect(svc.coworkers.findOne).toHaveBeenCalledWith({_id:coworkerId,userId:'owner',active:true});
    expect(svc.events.findOne).toHaveBeenCalledWith({_id:eventId,userId:'owner'});
    expect(svc.records.updateOne).toHaveBeenCalledWith({userId:memberId,kind:'messages',type:'task-assignment','details.assignmentKey':'owner:'+id},expect.objectContaining({$set:expect.objectContaining({status:'unread',title:'Photo 2',details:expect.objectContaining({eventTitle:'Wedding',taskRole:'Photographer 2'})})}),{upsert:true});
    svc.users.findOne.mockReturnValue(query(null));
    await expect(svc.publishAssignment('owner',task)).resolves.toBe(false);
    expect(svc.records.updateOne).toHaveBeenCalledTimes(1);
    expect(svc.records.updateMany).toHaveBeenNthCalledWith(1,expect.objectContaining({userId:{$ne:memberId},'details.assignmentKey':'owner:'+id}),{$set:{status:'archived','details.notificationDismissedAt':expect.any(String)}},{timestamps:false});
    expect(svc.records.updateMany.mock.calls[1][0]).not.toHaveProperty('userId');
  });
  it('returns unread count and only owner-scoped messages and incoming invitations',async()=>{
    const svc:any=Object.create(StudioNotificationService.prototype);
    svc.records={find:jest.fn().mockReturnValue(query([{_id:id,type:'task-assignment',title:'Photo 2',status:'unread',createdAt:new Date('2026-12-20'),details:{eventTitle:'Wedding'}}])),countDocuments:jest.fn().mockResolvedValue(1)};
    svc.invitations={find:jest.fn().mockReturnValue(query([{_id:coworkerId,eventId,ownerUserId:'owner',invitedAt:new Date('2026-12-21')} ])),countDocuments:jest.fn().mockResolvedValue(1)};
    svc.events={find:jest.fn().mockReturnValue(query([{_id:eventId,userId:'owner',title:'Wedding'}]))};
    const result=await svc.list(memberId);
    expect(result.unread).toBe(2);
    expect(result.items.map((r:any)=>r.category)).toEqual(['invitation','assignment']);
    expect(svc.records.find.mock.calls[0][0]).toMatchObject({userId:memberId,kind:'messages'});
    expect(svc.invitations.find.mock.calls[0][0]).toMatchObject({recipientUserId:memberId,status:'pending'});
  });
  it('mark all read and clear all persist dismissal without deleting task, inbox or invitation records',async()=>{
    const svc:any=Object.create(StudioNotificationService.prototype);
    svc.records={updateMany:jest.fn().mockResolvedValue({}),updateOne:jest.fn().mockResolvedValue({})};
    svc.invitations={updateMany:jest.fn().mockResolvedValue({}),updateOne:jest.fn().mockResolvedValue({})};
    await svc.update(memberId,{action:'read',kind:'message',id});
    expect(svc.records.updateOne).toHaveBeenCalledWith(expect.objectContaining({userId:memberId,_id:id}),{$set:{'details.notificationReadAt':expect.any(String)}},{timestamps:false});
    await svc.update(memberId,{action:'read-all'});
    expect(svc.invitations.updateMany).toHaveBeenCalledWith(expect.objectContaining({recipientUserId:memberId}),{$set:{notificationReadAt:expect.any(String)}},{timestamps:false});
    await svc.update(memberId,{action:'clear-all'});
    expect(svc.records.updateMany).toHaveBeenLastCalledWith(expect.objectContaining({userId:memberId,kind:'messages'}),{$set:{'details.notificationReadAt':expect.any(String),'details.notificationDismissedAt':expect.any(String)}},{timestamps:false});
    await expect(svc.update(memberId,{action:'delete'})).rejects.toThrow('Invalid notification action');
  });
  it('automatically notifies for changed assignment and saves even on SMTP failure',async()=>{
    const svc:any=Object.create(StudioService.prototype);
    svc.notifications={publishAssignment:jest.fn().mockResolvedValue(true),revokeAssignment:jest.fn().mockResolvedValue(undefined)};
    svc.notifyTaskAssignment=jest.fn().mockResolvedValue({sent:true});
    const task={_id:id,title:'Photo 2',details:{eventId,coworkerId,taskRole:'Photographer 2'}};
    await expect(svc.autoNotifyTaskAssignment('owner',task)).resolves.toMatchObject({assignmentNotification:{sent:true}});
    expect(svc.notifications.publishAssignment).toHaveBeenCalledWith('owner',task);
    expect(svc.notifyTaskAssignment).toHaveBeenCalledTimes(1);
    await svc.autoNotifyTaskAssignment('owner',{...task,status:'done'},task);
    expect(svc.notifyTaskAssignment).toHaveBeenCalledTimes(1);
    svc.notifyTaskAssignment.mockRejectedValue(new Error('SMTP failure'));
    await expect(svc.autoNotifyTaskAssignment('owner',{...task,title:'Updated task'},task)).resolves.toMatchObject({assignmentNotification:{sent:false}});
    expect(svc.notifications.publishAssignment).toHaveBeenCalledTimes(2);
    await svc.autoNotifyTaskAssignment('owner',{...task,details:{eventId,coworkerId:''}},task);
    expect(svc.notifications.revokeAssignment).toHaveBeenCalledWith('owner',id);
  });
  it('validates required names, keeps safe map links and source communication IDs',()=>{
    expect(()=>validateWeddingPeople('wedding',{people:[]})).toThrow('first name and surname');
    expect(()=>validateWeddingPeople('wedding',{people:[{role:'Bride',firstName:'A',lastName:'B'},{role:'Groom',firstName:'C',lastName:'D'}]})).not.toThrow();
    const data=normalizeStudioEventDetails({sourceCommunicationId:id,locations:[{role:'Church',mapsUrl:'https://maps.google.com/?q=Athens'}]});
    expect(data).toMatchObject({sourceCommunicationId:id,locations:[{role:'Church',mapsUrl:'https://maps.google.com/?q=Athens'}]});
    expect(()=>normalizeStudioEventDetails({locations:[{mapsUrl:'javascript:alert(1)'}]})).toThrow('valid map link');
  });
  it('protects a communication already linked to an appointment from deletion',async()=>{
    const svc:any=Object.create(StudioService.prototype);
    svc.model={findOne:jest.fn().mockResolvedValue({_id:id,status:'open'}),deleteOne:jest.fn()};
    svc.bookingEventModel={exists:jest.fn().mockResolvedValue({_id:eventId})};
    await expect(svc.remove('owner','communications',id)).rejects.toThrow('linked to an appointment');
    expect(svc.bookingEventModel.exists).toHaveBeenCalledWith({userId:'owner','studioDetails.sourceCommunicationId':id});
    expect(svc.model.deleteOne).not.toHaveBeenCalled();
    svc.bookingEventModel.exists.mockResolvedValue(null);
    await expect(svc.remove('owner','communications',id)).resolves.toMatchObject({deleted:true});
  });
  it('rejects a source communication belonging to another studio',async()=>{
    const svc:any=Object.create(BookingsService.prototype);
    svc.studioRecordModel={exists:jest.fn().mockResolvedValue(null)};
    await expect(svc.validateEventReferences('owner',{studioDetails:{sourceCommunicationId:id}})).rejects.toThrow('does not belong');
    expect(svc.studioRecordModel.exists).toHaveBeenCalledWith({userId:'owner',kind:'communications',_id:id});
  });
});
