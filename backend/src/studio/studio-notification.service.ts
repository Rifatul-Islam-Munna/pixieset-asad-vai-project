import { BadRequestException, Injectable } from '@nestjs/common';
import { InjectModel } from '@nestjs/mongoose';
import { Model, Types } from 'mongoose';
import { User, UserDocument } from '../user/entities/user.entity';
import { StudioRecord, StudioRecordDocument } from './studio-record.entity';
import { BookingEvent, BookingEventDocument } from '../bookings/entities/booking-event.entity';
import { BookingCoworker, BookingCoworkerDocument } from '../bookings/entities/booking-coworker.entity';
import { BookingCollaborationInvitation, BookingCollaborationInvitationDocument } from '../bookings/entities/booking-collaboration-invitation.entity';

type Task = {_id:unknown;title?:string;description?:string;dueDate?:unknown;details?:Record<string,unknown>};
@Injectable()
export class StudioNotificationService {
  constructor(
    @InjectModel(StudioRecord.name) private readonly records:Model<StudioRecordDocument>,
    @InjectModel(BookingCollaborationInvitation.name) private readonly invitations:Model<BookingCollaborationInvitationDocument>,
    @InjectModel(BookingEvent.name) private readonly events:Model<BookingEventDocument>,
    @InjectModel(BookingCoworker.name) private readonly coworkers:Model<BookingCoworkerDocument>,
    @InjectModel(User.name) private readonly users:Model<UserDocument>,
  ){}
  private messageFilter(userId:string){return {userId,kind:'messages' as const,status:{$in:['unread','read']},'details.notificationDismissedAt':{$exists:false}};}
  private invitationFilter(userId:string){return {recipientUserId:userId,status:'pending' as const,recipientType:{$ne:'external' as const},notificationDismissedAt:{$exists:false}};}
  async list(userId:string){
    const messages=this.messageFilter(userId), invitations=this.invitationFilter(userId);
    const [rows,invites,messageCount,invitationCount]=await Promise.all([
      this.records.find(messages).select('title description status type createdAt updatedAt details').sort({updatedAt:-1}).limit(50).lean(),
      this.invitations.find(invitations).select('eventId ownerUserId invitedAt notificationReadAt').sort({invitedAt:-1}).limit(50).lean(),
      this.records.countDocuments({...messages,status:'unread','details.notificationReadAt':{$exists:false}}),
      this.invitations.countDocuments({...invitations,notificationReadAt:{$exists:false}}),
    ]);
    const eventRows=invites.length?await this.events.find({$or:invites.map(row=>({_id:row.eventId,userId:row.ownerUserId})),status:{$ne:'cancelled'}}).select('title userId').lean():[];
    const eventById=new Map(eventRows.map(row=>[String(row._id)+':'+row.userId,row]));
    const items=[
      ...rows.map(row=>({
        id:String(row._id),kind:'message' as const,category:row.type==='task-assignment'?'assignment':'message',
        title:row.title,description:row.description||'',eventTitle:String(row.details?.eventTitle||''),taskRole:String(row.details?.taskRole||''),startDate:String(row.details?.startDate||''),startTime:String(row.details?.startTime||''),dueDate:String(row.details?.dueDate||''),
        at:String(row.details?.notificationAt||row.createdAt?.toISOString()||''),read:row.status==='read'||Boolean(row.details?.notificationReadAt),
      })),
      ...invites.flatMap(row=>{
        const event=eventById.get(row.eventId+':'+row.ownerUserId);
        return event?[{id:String(row._id),kind:'invitation' as const,category:'invitation',title:event.title,description:'',eventTitle:'',taskRole:'',at:row.invitedAt.toISOString(),read:Boolean(row.notificationReadAt)}]:[];
      }),
    ].sort((a,b)=>b.at.localeCompare(a.at)).slice(0,50);
    return {items,unread:messageCount+invitationCount};
  }
  async update(userId:string,body:Record<string,unknown>){
    const action=body.action;
    if(!['read','read-all','clear-all'].includes(String(action)))throw new BadRequestException('Invalid notification action');
    const at=new Date().toISOString();
    if(action==='read'){
      const id=String(body.id||'');
      if(!Types.ObjectId.isValid(id)||!['message','invitation'].includes(String(body.kind)))throw new BadRequestException('Invalid notification');
      if(body.kind==='message')await this.records.updateOne({...this.messageFilter(userId),_id:id},{$set:{'details.notificationReadAt':at}},{timestamps:false});
      else await this.invitations.updateOne({...this.invitationFilter(userId),_id:id},{$set:{notificationReadAt:at}},{timestamps:false});
    }else{
      const clear=action==='clear-all';
      await Promise.all([
        this.records.updateMany(this.messageFilter(userId),{$set:{'details.notificationReadAt':at,...(clear?{'details.notificationDismissedAt':at}:{})}},{timestamps:false}),
        this.invitations.updateMany(this.invitationFilter(userId),{$set:{notificationReadAt:at,...(clear?{notificationDismissedAt:at}:{})}},{timestamps:false}),
      ]);
    }
    return {updated:true};
  }
  async revokeAssignment(ownerId:string,taskId:string,exceptRecipient?:string){
    const filter={kind:'messages' as const,type:'task-assignment','details.assignmentKey':ownerId+':'+taskId,...(exceptRecipient?{userId:{$ne:exceptRecipient}}:{}),status:{$in:['unread','read']}};
    await this.records.updateMany(filter,{$set:{status:'archived','details.notificationDismissedAt':new Date().toISOString()}},{timestamps:false});
  }
  async publishAssignment(ownerId:string,task:Task){
    const coworkerId=String(task.details?.coworkerId||''),eventId=String(task.details?.eventId||'');
    if(!Types.ObjectId.isValid(coworkerId)||!Types.ObjectId.isValid(eventId)){await this.revokeAssignment(ownerId,String(task._id));return false;}
    const [coworker,event]=await Promise.all([
      this.coworkers.findOne({_id:coworkerId,userId:ownerId,active:true}).select('email').lean(),
      this.events.findOne({_id:eventId,userId:ownerId}).select('title').lean(),
    ]);
    if(!coworker?.email||!event){await this.revokeAssignment(ownerId,String(task._id));return false;}
    const member=await this.users.findOne({email:coworker.email.trim().toLowerCase()}).select('_id').lean();
    if(!member){await this.revokeAssignment(ownerId,String(task._id));return false;}
    const userId=String(member._id), assignmentKey=ownerId+':'+String(task._id);
    const at=new Date().toISOString();
    const payload={title:String(task.title||'').slice(0,220),description:String(task.description||'').slice(0,2000),status:'unread',type:'task-assignment',
      details:{assignmentKey,sourceKind:'task-assignment',eventTitle:event.title,taskRole:String(task.details?.taskRole||'').slice(0,120),startDate:String(task.details?.startDate||''),startTime:String(task.details?.startTime||''),dueDate:task.dueDate?new Date(String(task.dueDate)).toISOString().slice(0,10):'',notificationAt:at}};
    // Reassignment archives the old recipient's notice without deleting the task or inbox history.
    await this.revokeAssignment(ownerId,String(task._id),userId);
    await this.records.updateOne({userId,kind:'messages',type:'task-assignment','details.assignmentKey':assignmentKey},{$set:payload,$setOnInsert:{userId,kind:'messages'}},{upsert:true});
    return true;
  }
}
