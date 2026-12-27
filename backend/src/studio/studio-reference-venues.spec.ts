import { StudioService } from './studio.service';
import { BookingsService } from '../bookings/bookings.service';
import { normalizeStudioEventDetails } from '../bookings/studio-event-details';

const venueId='123456789012345678901234';
const eventId='223456789012345678901234';
const contactId='323456789012345678901234';

describe('Reference video: reusable venues and previous client visits',()=>{
  it('normalizes venue snapshots and verifies that linked venues belong to the owner',async()=>{
    const details=normalizeStudioEventDetails({locations:[{venueId,role:'Church',name:'Saint George',address:'Main Road',mapsUrl:'https://maps.google.com/?q=Church'}]});
    expect(details.locations[0]).toMatchObject({venueId,name:'Saint George',role:'Church'});
    const svc:any=Object.create(BookingsService.prototype);
    svc.studioRecordModel={exists:jest.fn().mockResolvedValue(null)};
    await expect(svc.validateEventReferences('owner',{studioDetails:details})).rejects.toThrow('Selected venue does not belong');
    expect(svc.studioRecordModel.exists).toHaveBeenCalledWith({userId:'owner',kind:'venues',_id:venueId});
    svc.studioRecordModel.exists.mockResolvedValue({_id:venueId});
    await expect(svc.validateEventReferences('owner',{studioDetails:details})).resolves.toBeUndefined();
  });

  it('validates saved venue names and URLs and discards unrelated input',async()=>{
    const svc:any=Object.create(StudioService.prototype);
    const payload=await svc.payload('owner','venues',{title:' Reception ',details:{address:'Main Road',mapsUrl:'https://maps.google.com/?q=Hall',extra:'not retained'}});
    expect(payload).toEqual({title:'Reception',details:{address:'Main Road',city:'',area:'',mapsUrl:'https://maps.google.com/?q=Hall'}});
    await expect(svc.payload('owner','venues',{title:'Hall',details:{mapsUrl:'javascript:alert(1)'}})).rejects.toThrow('valid map link');
    await expect(svc.payload('owner','venues',{title:''})).rejects.toThrow('Venue name is required');
  });

  it('protects a venue linked to an existing event and allows deletion when unused',async()=>{
    const svc:any=Object.create(StudioService.prototype);
    svc.model={findOne:jest.fn().mockResolvedValue({_id:venueId,status:'active'}),deleteOne:jest.fn()};
    svc.bookingEventModel={exists:jest.fn().mockResolvedValue({_id:eventId})};
    await expect(svc.remove('owner','venues',venueId)).rejects.toThrow('linked to an event');
    expect(svc.model.deleteOne).not.toHaveBeenCalled();
    expect(svc.bookingEventModel.exists).toHaveBeenCalledWith({userId:'owner','studioDetails.locations.venueId':venueId});
    svc.bookingEventModel.exists.mockResolvedValue(null);
    await expect(svc.remove('owner','venues',venueId)).resolves.toMatchObject({deleted:true});
  });

  it('adds owner-scoped history and exact match reasons to duplicate client suggestions',async()=>{
    const svc:any=Object.create(StudioService.prototype);
    const date=new Date('2026-11-01T12:00:00Z');
    const row={_id:contactId,title:'Client',email:'test@example.com',phone:'',details:{people:[{mobile:'+30 690 123 4567'}]}};
    const chain={sort:jest.fn().mockReturnThis(),limit:jest.fn().mockReturnThis(),lean:jest.fn().mockResolvedValue([row])};
    svc.model={find:jest.fn().mockReturnValue(chain)};
    svc.bookingEventModel={aggregate:jest.fn().mockResolvedValue([{_id:contactId,count:2,lastEventAt:date,lastEventType:'wedding'}])};
    const result=await svc.matchingContacts('owner',{email:'TEST@example.com',phone:'+30 690-123-4567'});
    expect(result[0].matchSummary).toEqual({email:true,phone:true,eventCount:2,lastEventAt:date,lastEventType:'wedding'});
    expect(svc.bookingEventModel.aggregate.mock.calls[0][0][0].$match).toEqual({userId:'owner',kind:'event',isBlock:{$ne:true},status:{$ne:'cancelled'},contactId:{$in:[contactId]}});
  });

  it('searches all pages of owned prior visits without returning the current or cancelled event',async()=>{
    const svc:any=Object.create(BookingsService.prototype);
    const chain={select:jest.fn().mockReturnThis(),sort:jest.fn().mockReturnThis(),skip:jest.fn().mockReturnThis(),limit:jest.fn().mockReturnThis(),lean:jest.fn().mockResolvedValue([])};
    svc.eventModel={find:jest.fn().mockReturnValue(chain),countDocuments:jest.fn().mockResolvedValue(45)};
    await svc.listEvents('owner',{previousVisit:'true',excludeId:eventId,contactId,search:'Wedding',page:2,limit:20});
    expect(svc.eventModel.find.mock.calls[0][0]).toMatchObject({userId:'owner',contactId,_id:{$ne:eventId},isBlock:{$ne:true},status:{$ne:'cancelled'}});
    expect(chain.skip).toHaveBeenCalledWith(20);
    expect(chain.limit).toHaveBeenCalledWith(20);
  });
});
