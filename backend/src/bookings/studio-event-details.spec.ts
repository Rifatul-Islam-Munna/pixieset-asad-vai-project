import { BadRequestException, ConflictException } from '@nestjs/common';
import { BookingsService } from './bookings.service';
import { normalizeStudioEventDetails, normalizeContactInquiryDetails, normalizeClientPayments, clientPaymentTotals, normalizeMethodOptions } from './studio-event-details';
const owner='323456789012345678901234';
const appointment='123456789012345678901234';
const eventId='223456789012345678901234';
describe('Studio event workflow',()=>{
  it('keeps structured people, locations, dates and private notes without unknown fields',()=>{
    const result=normalizeStudioEventDetails({
      bookingDate:'2026-11-26',intendedEventDate:'2027-06-19',
      people:[{role:'Bride',firstName:' Maria ',lastName:'Example',mobile:'01234',postcode:'12345',secret:'discard'},{role:'Groom'}],
      locations:[{role:'Church',name:'Church',city:'Athens',area:'Centre'}],
      notes:[{id:'n1',text:'Call client',createdAt:'2026-11-26T12:00:00Z'}], extra:'discard'
    });
    expect(result.people).toHaveLength(1);
    expect(result.people[0]).toMatchObject({role:'Bride',firstName:'Maria',mobile:'01234'});
    expect(result.people[0]).not.toHaveProperty('secret');
    expect(result.locations[0]).toMatchObject({role:'Church',city:'Athens'});
    expect(result.notes[0].text).toBe('Call client');
    expect(result).not.toHaveProperty('extra');
    expect(()=>normalizeStudioEventDetails({bookingDate:'2026-02-30'})).toThrow(BadRequestException);
    expect(normalizeContactInquiryDetails({contactDate:'2026-11-26',eventType:' Wedding ',custom:'keep'})).toEqual({contactDate:'2026-11-26',eventType:'Wedding',custom:'keep'});
  });
  it('deduplicates configurable methods and rejects invalid options',()=>{
    expect(normalizeMethodOptions([' Phone ','phone','Instagram',''])).toEqual(['Phone','Instagram']);
    expect(()=>normalizeMethodOptions([1])).toThrow(BadRequestException);
  });
  it('only counts paid records and preserves a legacy opening balance',()=>{
    const rows=normalizeClientPayments([
      {id:'a',amount:150,date:'',openingBalance:true,status:'paid'},
      {id:'b',amount:100.25,date:'2026-12-05',status:'paid'},
      {id:'c',amount:200,date:'2026-12-06',status:'pending'},
      {id:'d',amount:300,date:'2026-12-06',status:'cancelled'}
    ]);
    expect(clientPaymentTotals(1000,rows)).toEqual({paid:250.25,balance:749.75,paymentStatus:'deposit',depositAmount:250.25});
    expect(clientPaymentTotals(200,rows)).toMatchObject({paid:250.25,balance:-50.25,paymentStatus:'paid',depositAmount:200});
    expect(()=>normalizeClientPayments([{id:'a',amount:0.001,date:'2026-12-05',status:'paid'}])).toThrow(BadRequestException);
    expect(()=>normalizeClientPayments([{id:'a',amount:1,date:'',status:'paid'}])).toThrow(BadRequestException);
    expect(()=>normalizeClientPayments([rows[0],rows[0]])).toThrow(BadRequestException);
  });
  it('recalculates ledger totals server-side and does not allow currency changes after payment',()=>{
    const svc:any=Object.create(BookingsService.prototype);
    const existing={amount:1000,currency:'EUR',clientPayments:normalizeClientPayments([{id:'a',amount:200,date:'2026-12-05',status:'paid'}])};
    const payload={amount:500,depositAmount:999,paymentStatus:'paid'};
    svc.applyClientPayments(payload,existing);
    expect(payload).toMatchObject({depositAmount:200,paymentStatus:'deposit'});
    expect(()=>svc.applyClientPayments({currency:'USD'},existing)).toThrow(BadRequestException);
    const legacy={depositAmount:100};
    svc.applyClientPayments(legacy,{amount:500});
    expect(legacy.depositAmount).toBe(100);
  });
  it('rejects cross-studio and duplicate appointment conversions',async()=>{
    const svc:any=Object.create(BookingsService.prototype);
    svc.eventModel={exists:jest.fn()};
    const body={kind:'event',title:'Wedding',startAt:'2027-06-19T15:00:00Z',endAt:'2027-06-19T17:00:00Z',sourceAppointmentId:appointment};
    svc.eventModel.exists.mockResolvedValueOnce(null);
    await expect(svc.createEvent(owner,body)).rejects.toThrow('valid appointment');
    expect(svc.eventModel.exists).toHaveBeenCalledWith({_id:appointment,userId:owner,kind:'booking',status:{$ne:'cancelled'}});
    svc.eventModel.exists.mockResolvedValueOnce({_id:appointment}).mockResolvedValueOnce({_id:eventId});
    await expect(svc.createEvent(owner,body)).rejects.toThrow('already exists');
  });
  it('rejects stale event edits before overwriting data',async()=>{
    const svc:any=Object.create(BookingsService.prototype);
    svc.validateEventReferences=jest.fn().mockResolvedValue(undefined);
    svc.eventModel={
      findOne:jest.fn().mockReturnValue({lean:jest.fn().mockResolvedValue({startAt:new Date('2027-06-19T15:00:00Z'),endAt:new Date('2027-06-19T17:00:00Z'),amount:1000})}),
      findOneAndUpdate:jest.fn().mockReturnValue({lean:jest.fn().mockResolvedValue(null)})
    };
    const stamp='2026-12-05T12:00:00Z';
    await expect(svc.updateEvent(owner,eventId,{title:'Updated',expectedUpdatedAt:stamp})).rejects.toThrow(ConflictException);
    expect(svc.eventModel.findOneAndUpdate).toHaveBeenCalledWith({_id:eventId,userId:owner,updatedAt:new Date(stamp)},expect.anything(),expect.anything());
  });
});
