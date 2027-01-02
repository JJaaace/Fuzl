import { normalizeChatImage } from './images.js';
import { currentVenuePrice, firmVenueActivityConflict, firmBudgetConflict, firmStartConflict, futureWindow, knownVenueClosure, overMaximum, hasUnsupportedListingPrice, reviewListingPrices, reviewVenueAvailability, routeConflicts, venueEvidence, venueRouteTargets } from './venues.js';
import type { ChatRoutes } from './venues.js';
import { loadPlaceContext } from '../places/store.js';
import { groupVisitHistory } from '../outings/store.js';
import { createHash, randomUUID } from 'node:crypto';
import { ROUTE_TTL_MS, ROUTE_PENDING_MS, assessPlaces, chatVenueResponseSchema, nativeNames,planConflicts,normalizeNativeMeaning, emptySummary, savedSummarySchema, supportingSummary, chatThreadSchema, chatMessageSchema, chatPageSchema, chatRequestResultSchema, chatFailureSchema, chatDestinationSchema, summaryReferencesValid,suggestVenueTime,participantForFact,applyFields,editFields,factValue,kindLabels } from '@fuzl/planning';
import type { ChatActor, ChatCreate, ChatJoin, ChatSend, ChatThread, ChatRequest, ChatPlan, ChatImageReply, PlanAnswer, ChatApply, ChatRequestInput, ChatRequestFailure, AnalysisResponse, ChatVenueResults, ChatTravelMode, PersonalRouteInput,PlanningFact } from '@fuzl/planning';
import { Prisma } from '../generated/prisma/client.js';
import type { PrismaClient } from '../generated/prisma/client.js';
import { ExtractionError } from '../extraction/errors.js';
import type {ServerFailure} from '../extraction/provider-diagnostics.js';
import { mergeNativeSummary, removeNativeSources } from './summary.js';
import { readUsablePreferences } from '../accounts/preferences.js';
import type { ParticipantPreferences } from './preference-ranking.js';
import { personalVenueFit } from './personal-fit.js';
export const digest=(text:string)=>createHash('sha256').update(text).digest('hex');
const json=(value:unknown)=>JSON.parse(JSON.stringify(value)) as Prisma.InputJsonValue;
interface VenueReceipt {
  plan: ChatPlan;
  votes?: { memberId: string; optionId: string }[];
  routes?: ChatRoutes;
  routeAttempts?: Record<string, number>;
  personalRoutes?:Record<string,{id:string;hash:string;time:number;state:'pending'|'choose-origin'|'ready'|'unavailable'|'cancelled';continued?:boolean;recent:number[]}>;
}
function liveRoutes(result:VenueReceipt,now:number){return (result.routes??[]).filter(route=>now<
  (route.expiresAt?Date.parse(route.expiresAt):(result.routeAttempts?.[route.memberId]??0)+ROUTE_TTL_MS));}
interface RequestFailureReceipt {failure:ChatRequestFailure;serverFailure?:ServerFailure;providerOutcome?:ServerFailure['providerOutcome'];extraction?:AnalysisResponse;extractionReferenceDate?:string|null;retriedFrom?:string}
const denied=()=>new ExtractionError(403,'chat_access_revoked','Conversation access is unavailable, expired or revoked. Your unsent text was kept. Ask the organizer for access.');
const stale=()=>new ExtractionError(409,'chat_stale','The conversation or plan changed. Refresh and review the current version; nothing was replaced.');
const attachmentFields={id:true,width:true,height:true} as const;
const messageMedia={attachments:{orderBy:{position:'asc'} as const,select:attachmentFields}} as const;
const include={group:{include:{owner:true}},members:{include:{invite:true},orderBy:{createdAt:'asc' as const}}};
export type ThreadRow=Prisma.ChatThreadGetPayload<{include:typeof include}>;
type MemberRow=ThreadRow['members'][number];
export type MessageRow=Prisma.ChatMessageGetPayload<object>;
type RequestRow=Prisma.ChatRequestGetPayload<object>;
const receiptTiming=(job:RequestRow,venues:ChatVenueResults)=>suggestVenueTime(venues.query,(job.result as unknown as VenueReceipt).plan.summary,venues.timeZone,job.createdAt.getTime(),venues.query.date);
export interface ChatSnapshot {thread:ThreadRow;me:MemberRow;sessionRevision:number;messages:MessageRow[];job:RequestRow;existing:boolean}
export class ChatStore {
  constructor(readonly db:PrismaClient,readonly now:()=>number=Date.now){}
  active(member:MemberRow){return !member.removedAt&&(member.role==='organizer'||!!member.invite&&!member.invite.revokedAt&&member.invite.expiresAt.getTime()>this.now());}
  async locked<T>(id:string,actor:ChatActor,work:(tx:Prisma.TransactionClient,thread:ThreadRow,me:MemberRow)=>Promise<T>){
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM fuzl.fuzl_chat_threads WHERE id=${id}::uuid FOR UPDATE`;
      const thread=await tx.chatThread.findUnique({where:{id},include});if(!thread)throw denied();
      const me=thread.members.find(m=>actor.subject?m.authSubject===actor.subject:!!m.credentialDigest&&m.credentialDigest===digest(actor.credential!));
      if(!me||!this.active(me)||me.role==='organizer'&&me.authSubject!==thread.group.owner.authSubject)throw denied();
      return work(tx,thread,me);
    });
  }
  owner(thread:ThreadRow,me:MemberRow){if(me.role!=='organizer'||me.authSubject!==thread.group.owner.authSubject)throw new ExtractionError(403,'chat_organizer_required','Only this group’s organizer can do that.');}
  async list(subject:string){
    const threads=await this.db.chatThread.findMany({where:{OR:[{group:{owner:{authSubject:subject}}},{members:{some:{authSubject:subject,removedAt:null}}}]},include:{...include,messages:{where:{deletedAt:null,kind:'person'},orderBy:{sequence:'desc'},take:1,
      select:{body:true,sequence:true,author:true}}},orderBy:{createdAt:'desc'},take:100});
    return threads.filter(t=>t.members.some(m=>m.authSubject===subject&&this.active(m))).map(t=>{
      const latest=t.messages[0];
      return {id:t.id,title:t.title,groupId:t.groupId,groupName:t.group.name,sessionId:t.sessionId,
        preview:latest?.body&&!latest.body.startsWith('Outing destination: ')?`${latest.author}: ${latest.body.replace(/\s+/g,' ').slice(0,82)}`:null};
    });
  }
  async create(subject:string,input:ChatCreate){
    return this.db.$transaction(async tx=>{
      const group=await tx.group.findFirst({where:{id:input.groupId,owner:{authSubject:subject}}});if(!group)throw denied();
      await tx.$queryRaw`SELECT id FROM fuzl.fuzl_groups WHERE id=${group.id}::uuid FOR UPDATE`;
      const hash=digest(JSON.stringify(input)),previous=await tx.chatThread.findUnique({where:{groupId_creationId:{groupId:group.id,creationId:input.creationId}}});
      if(previous){if(previous.creationHash!==hash)throw stale();return previous.id;}
      let sessionId=input.sessionId;
      if(sessionId){await tx.$queryRaw`SELECT id FROM fuzl.fuzl_sessions WHERE id=${sessionId}::uuid FOR UPDATE`;const session=await tx.planningSession.findFirst({where:{id:sessionId,groupId:group.id}});if(!session)throw denied();if(await tx.chatThread.findUnique({where:{sessionId}}))throw new ExtractionError(409,'chat_session_thread','This session already has an outing conversation. Open that thread.');}
      else sessionId=(await tx.planningSession.create({data:{groupId:group.id,title:input.title,summary:json(emptySummary()),provenance:[],origin:'manual'}})).id;
      const memberId=randomUUID();
      const thread=await tx.chatThread.create({data:{groupId:group.id,sessionId,title:input.title,...(input.destination?{destination:json(input.destination),version:2,contentVersion:1,nextSequence:1}:{}),creationId:input.creationId,creationHash:hash,sharedSummary:json(emptySummary()),members:{create:{id:memberId,authSubject:subject,joinId:randomUUID(),displayName:input.displayName,role:'organizer',canAI:true}}}});
      if(input.destination){
        const text=`Outing destination: ${input.destination.label}. Local times for this outing use ${input.destination.timeZone}. Proposed times still need confirmation.`;
        await tx.chatMessage.create({data:{threadId:thread.id,memberId,author:input.displayName,submissionId:randomUUID(),submissionHash:digest(text),sequence:1,changeVersion:2,kind:'person',body:text}});
      }
      return thread.id;
    });
  }
  private async profiles(tx:Prisma.TransactionClient,t:ThreadRow){
    const subjects=t.members.flatMap(m=>m.authSubject&&this.active(m)?[m.authSubject]:[]);
    return tx.chatProfile.findMany({where:{authSubject:{in:subjects}},select:{authSubject:true,displayName:true,avatarId:true}});
  }
  async thread(actor:ChatActor,id:string):Promise<ChatThread>{return this.locked(id,actor,async(tx,t,me)=>{
    const requests=await tx.chatRequest.findMany({where:{threadId:id},orderBy:{createdAt:'desc'},take:12});
    // Keep the accepted suggestion available after the rolling receipt window fills.
    if(t.sharedVersion && !requests.some(r=>r.state==='applied' && r.sharedVersion===t.sharedVersion-1)){
      const applied=await tx.chatRequest.findFirst({where:{threadId:id,state:'applied',sharedVersion:t.sharedVersion-1}});
      if(applied)requests.splice(11,1,applied);
    }
    const confirmed = await this.confirmedVenue(tx, id, requests);
    const removal=await tx.chatPlanRemoval.findFirst({where:{threadId:id},orderBy:{sharedVersion:'desc'}});
    const currentPlanRemoved=!!removal&&!requests.some(r=>r.state==='applied'&&r.sharedVersion>=removal.sharedVersion);
    const profiles=await this.profiles(tx,t);
    const roster=t.members.map(member=>{
      const profile=profiles.find(profile=>profile.authSubject===member.authSubject);
      return {...this.memberDTO(member),name:profile?.displayName??member.displayName,avatar:profile?.avatarId??null,
        planningParticipantId:me.role==='organizer'?member.planningParticipantId:null};
    });
    const named={...t,members:t.members.map((member,index)=>({...member,displayName:roster[index].name}))};
    return chatThreadSchema.parse({id:t.id,groupId:t.groupId,groupName:t.group.name,sessionId:t.sessionId,title:t.title,destination:t.destination?chatDestinationSchema.parse(t.destination):null,version:t.version,contentVersion:t.contentVersion,sharedVersion:t.sharedVersion,sharedSummary:normalizeNativeMeaning(savedSummarySchema.parse(t.sharedSummary),named.members),currentPlanRemoved,...(confirmed?{confirmedVenue:confirmed}:{}),me:roster.find(m=>m.id===me.id),members:roster,requests:requests.map(r=>this.requestDTO(r,named,r.memberId===me.id))});
  });}
  memberDTO(m:MemberRow){return {id:m.id,name:m.displayName,role:m.role,identity:m.authSubject?'account':'guest',canAI:m.canAI,active:this.active(m),planningParticipantId:m.planningParticipantId};}
  messageDTO(m:MessageRow & {attachments?:{id:string;width:number;height:number}[]}){return chatMessageSchema.parse({id:m.id,submissionId:m.submissionId,memberId:m.memberId,author:m.author,kind:m.kind,sequence:m.sequence,changeVersion:m.changeVersion,text:m.deletedAt?null:m.body,createdAt:m.createdAt.toISOString(),deleted:!!m.deletedAt,requestId:m.requestId,...(!m.deletedAt&&m.mentions?{mentions:m.mentions}:{}),...(!m.deletedAt&&m.attachments?.length?{attachments:m.attachments}:{})});}
  requestDTO(r:RequestRow,t:ThreadRow,includeFailure=true):ChatRequest{
    const result=r.result as {plan?:ChatPlan;answer?:PlanAnswer;image?:ChatImageReply;failure?:ChatRequestFailure}|null;
    const summary=result?.plan?normalizeNativeMeaning(result.plan.summary,t.members):null;
    const friendly=(value:unknown):unknown=>typeof value==='string'?nativeNames(value,t.members):Array.isArray(value)?value.map(friendly):value&&typeof value==='object'?Object.fromEntries(Object.entries(value).map(([k,v])=>[k,friendly(v)])):value;
    const expired=r.state==='pending'&&this.now()-r.createdAt.getTime()>60000;
    const changed=r.contentVersion!==t.contentVersion||r.sharedVersion!==t.sharedVersion;
    return chatRequestResultSchema.parse({id:r.id,memberId:r.memberId,kind:r.kind,state:expired?'failed':r.state==='ready'&&changed?'stale':r.state,contentVersion:r.contentVersion,sharedVersion:r.sharedVersion,plan:result?.plan?{...result.plan,...(r.state!=='applied'&&result.plan.venues?.kind==='venues'?{venues:reviewVenueAvailability(reviewListingPrices(result.plan.venues),this.now())}:{}),summary,suggestions:friendly(result.plan.suggestions),followUp:summary?.questions.find(q=>!q.resolution)?.text??nativeNames(result.plan.followUp,t.members),...(result.plan.proposal?{proposal:friendly(result.plan.proposal)}:{})}:null,answer:friendly(result?.answer??null),...(result?.image?{image:friendly(result.image)}:{}),sourceMessages:r.sourceMap,...(includeFailure&&result?.failure?{failure:chatFailureSchema.parse(result.failure)}:{}),message:expired?'The request stopped reporting progress. Check the current Plan before starting another request.':r.state==='ready'&&changed?'New discussion or planning changes since this response. Review a new proposal before applying.':r.state==='failed'&&(!includeFailure||!result?.failure)?'This request ended without a result. The existing plan is safe.':nativeNames(r.message,t.members),createdAt:r.createdAt.toISOString()});
  }
  async page(actor:ChatActor,id:string,input:{before?:number;changesAfter?:number}={}){return this.locked(id,actor,async(tx,t)=>{
    const changes=input.changesAfter!==undefined;
    const rows=await tx.chatMessage.findMany({include:messageMedia,where:{threadId:id,...(changes?{changeVersion:{gt:input.changesAfter,lte:t.version}}:input.before?{sequence:{lt:input.before}}:{})},orderBy:changes?{changeVersion:'asc'}:{sequence:'desc'},take:changes?101:51});
    const reset=changes&&rows.length>100;
    const messages=reset?[]:changes?rows:rows.slice(0,50).reverse();
    return chatPageSchema.parse({messages:messages.map(m=>this.messageDTO(m)),version:t.version,hasOlder:!changes&&rows.length>50,reset});
  });}
  async message(actor:ChatActor,id:string,messageId:string){return this.locked(id,actor,async(tx)=>{const row=await tx.chatMessage.findFirst({include:messageMedia,where:{threadId:id,id:messageId}});if(!row)throw denied();return this.messageDTO(row);});}
  async version(actor:ChatActor,id:string){return this.locked(id,actor,async(_tx,t)=>t.version);}
  async rename(actor:ChatActor,id:string,title:string,version:number){return this.locked(id,actor,async(tx,t,me)=>{this.owner(t,me);if(t.version!==version)throw stale();await tx.chatThread.update({where:{id},data:{title,version:{increment:1}}});});}
  async invitations(actor:ChatActor,id:string){return this.locked(id,actor,async(tx,t,me)=>{this.owner(t,me);const rows=await tx.chatInvite.findMany({where:{threadId:id,revokedAt:null,expiresAt:{gt:new Date(this.now())}},orderBy:{createdAt:'desc'},take:20});return rows.map(row=>({id:row.id,expiresAt:row.expiresAt.toISOString(),allowAI:row.allowAI,revoked:!!row.revokedAt,active:!row.revokedAt&&row.expiresAt.getTime()>this.now()}));});}
  async invite(actor:ChatActor,id:string,input:{id:string;token:string;days:number;allowAI:boolean}){return this.locked(id,actor,async(tx,t,me)=>{
    this.owner(t,me);const hash=digest(input.token),old=await tx.chatInvite.findUnique({where:{id:input.id}});
    if(old){if(old.threadId!==id||old.tokenDigest!==hash||old.allowAI!==input.allowAI)throw stale();return {id:old.id,expiresAt:old.expiresAt.toISOString(),allowAI:old.allowAI};}
    if(await tx.chatInvite.count({where:{threadId:id,revokedAt:null,expiresAt:{gt:new Date(this.now())}}})>=20)throw new ExtractionError(429,'chat_invitation_limit','This outing has 20 active invitations. Revoke an earlier one before creating another.');
    const row=await tx.chatInvite.create({data:{id:input.id,threadId:id,tokenDigest:hash,allowAI:input.allowAI,expiresAt:new Date(this.now()+input.days*86400000)}});return{id:row.id,expiresAt:row.expiresAt.toISOString(),allowAI:row.allowAI};
  });}
  async invitePreview(token:string,subject?:string|null){
    const invite=await this.db.chatInvite.findUnique({where:{tokenDigest:digest(token)},include:{thread:{select:{title:true}}}});
    if(!invite||invite.revokedAt||invite.expiresAt.getTime()<=this.now())throw denied();
    const membership=subject?await this.db.chatMember.findUnique({where:{threadId_authSubject:{threadId:invite.threadId,authSubject:subject}},include:{invite:true}}):null;
    return {id:invite.id,threadId:invite.threadId,title:invite.thread.title,allowAI:invite.allowAI,
      expiresAt:invite.expiresAt.toISOString(),alreadyMember:membership!==null&&this.active(membership),
      history:'All native messages and group-visible plan responses in this outing, including earlier history. Private sessions, imports and budgets shared privately are excluded.'};
  }
  async join(token:string,subject:string|null,input:ChatJoin){
    const preview=await this.invitePreview(token);
    return this.db.$transaction(async tx=>{
      await tx.$queryRaw`SELECT id FROM fuzl.fuzl_chat_threads WHERE id=${preview.threadId}::uuid FOR UPDATE`;
      const invite=await tx.chatInvite.findUnique({where:{id:preview.id}});if(!invite||invite.revokedAt||invite.expiresAt.getTime()<=this.now())throw denied();
      const old=subject?await tx.chatMember.findUnique({where:{threadId_authSubject:{threadId:preview.threadId,authSubject:subject}},include:{invite:true}}):await tx.chatMember.findUnique({where:{threadId_joinId:{threadId:preview.threadId,joinId:input.joinId}},include:{invite:true}});
      if(old){if(!subject&&old.credentialDigest!==digest(input.credential)||!this.active(old))throw denied();return {threadId:preview.threadId,memberId:old.id};}
      if(await tx.chatMember.count({where:{threadId:preview.threadId}})>=20)throw new ExtractionError(409,'chat_roster_limit','This thread has reached its 20-identity limit. Ask the organizer to start another outing.');
      const member=await tx.chatMember.create({data:{threadId:preview.threadId,inviteId:invite.id,joinId:input.joinId,authSubject:subject,credentialDigest:subject?null:digest(input.credential),displayName:input.displayName,role:'member',canAI:invite.allowAI}});
      await tx.chatThread.update({where:{id:preview.threadId},data:{version:{increment:1},contentVersion:{increment:1}}});return {threadId:preview.threadId,memberId:member.id};
    });
  }
  async remove(actor:ChatActor,id:string,memberId:string){return this.locked(id,actor,async(tx,t,me)=>{if(me.id!==memberId)this.owner(t,me);const member=t.members.find(m=>m.id===memberId);if(!member||member.role==='organizer')throw new ExtractionError(400,'chat_owner_stays','The organizer cannot leave their owned thread. Delete its saved session instead.');await tx.chatMember.update({where:{id:memberId},data:{removedAt:new Date(this.now())}});await tx.chatThread.update({where:{id},data:{version:{increment:1},contentVersion:{increment:1}}});});}
  async revoke(actor:ChatActor,id:string,inviteId:string){return this.locked(id,actor,async(tx,t,me)=>{this.owner(t,me);const result=await tx.chatInvite.updateMany({where:{id:inviteId,threadId:id},data:{revokedAt:new Date(this.now())}});if(!result.count)throw denied();await tx.chatThread.update({where:{id},data:{version:{increment:1},contentVersion:{increment:1}}});});}
  async mapMember(actor:ChatActor,id:string,memberId:string,planningParticipantId:string|null,contentVersion:number){return this.locked(id,actor,async(tx,t,me)=>{
    this.owner(t,me);if(t.contentVersion!==contentVersion)throw stale();if(!t.members.some(m=>m.id===memberId))throw denied();
    const summary=savedSummarySchema.parse((await tx.planningSession.findUniqueOrThrow({where:{id:t.sessionId}})).summary);
    if(planningParticipantId&&!summary.participants.some(p=>p.id===planningParticipantId)||planningParticipantId&&t.members.some(m=>m.id!==memberId&&m.planningParticipantId===planningParticipantId))throw new ExtractionError(400,'chat_mapping','Choose an existing, uniquely mapped planning participant. Names alone never establish identity.');
    await tx.chatMember.update({where:{id:memberId},data:{planningParticipantId}});await tx.chatThread.update({where:{id},data:{version:{increment:1},contentVersion:{increment:1}}});
  });}
  async send(actor:ChatActor,id:string,input:ChatSend){
    // Bind authorization before decoding, then verify it again for the write.
    if(input.images?.length)await this.version(actor,id);
    const images=await Promise.all((input.images??[]).map(image=>normalizeChatImage(image)));
    return this.locked(id,actor,async(tx,t,me)=>{
      const text=input.text,mentions=input.mentions??[];
      const hash=digest(images.length||mentions.length
        ? JSON.stringify([text,mentions,input.images?.map(digest)??[]])
        : text.trim());
      const old=await tx.chatMessage.findUnique({include:messageMedia,where:{threadId_memberId_submissionId:{threadId:id,memberId:me.id,submissionId:input.submissionId}}});
      if(old){
        if(old.submissionHash!==hash)throw new ExtractionError(409,'chat_retry_changed','This send belongs to different text or pictures. The original was kept.');
        return this.messageDTO(old);
      }
      let previousEnd=0;
      for(const mention of mentions){
        const target=t.members.find(m=>m.id===mention.memberId);
        if(!target||!this.active(target)||mention.start<previousEnd||mention.end<=mention.start+1||
            mention.end>text.length||text[mention.start]!=='@'){
          throw new ExtractionError(422,'chat_mention','A selected mention has changed. Remove it or select the current member again.');
        }
        previousEnd=mention.end;
      }
      const version=t.version+1;
      const row=await tx.chatMessage.create({include:messageMedia,data:{
        threadId:id,memberId:me.id,author:me.displayName,submissionId:input.submissionId,submissionHash:hash,
        sequence:t.nextSequence+1,changeVersion:version,kind:'person',body:text,
        ...(mentions.length?{mentions:json(mentions)}:{}),
        ...(images.length?{attachments:{create:images.map((image,position)=>({...image,position}))}}:{}),
      }});
      await tx.chatThread.update({where:{id},data:{version,contentVersion:{increment:1},nextSequence:{increment:1}}});
      return this.messageDTO(row);
    });
  }
  async attachment(actor:ChatActor,id:string,attachmentId:string){
    return this.locked(id,actor,async(tx)=>{
      const item=await tx.chatAttachment.findFirst({where:{id:attachmentId,message:{threadId:id,deletedAt:null}}});
      if(!item)throw new ExtractionError(404,'chat_image_missing','This picture is unavailable.');
      return item;
    });
  }
  async profile(subject:string){
    const value=await this.db.chatProfile.findUnique({where:{authSubject:subject},select:{displayName:true,avatarId:true}});
    return value?{name:value.displayName,avatar:value.avatarId}:null;
  }
  async saveProfile(subject:string,name:string,image:string|null|undefined){
    const picture=image ? (await normalizeChatImage(image,true)).data : null;
    const media=image===undefined?{}:{picture,avatarId:picture?randomUUID():null};
    await this.db.$transaction(async tx=>{
      await tx.chatProfile.upsert({where:{authSubject:subject},create:{authSubject:subject,displayName:name,...media},update:{displayName:name,...media}});
      await tx.chatThread.updateMany({where:{members:{some:{authSubject:subject,removedAt:null}}},data:{version:{increment:1}}});
    });
    return this.profile(subject);
  }
  async avatar(actor:ChatActor,threadId:string,memberId:string,avatarId:string){
    return this.locked(threadId,actor,async(tx,thread)=>{
      const member=thread.members.find(m=>m.id===memberId);
      if(!member?.authSubject||!this.active(member))throw new ExtractionError(404,'chat_avatar_missing','This picture is unavailable.');
      const profile=await tx.chatProfile.findUnique({where:{authSubject:member.authSubject,avatarId},select:{picture:true}});
      if(!profile?.picture)throw new ExtractionError(404,'chat_avatar_missing','This picture is unavailable.');
      return profile.picture;
    });
  }
  async deleteMessage(actor:ChatActor,id:string,messageId:string){return this.locked(id,actor,async(tx,t,me)=>{
    const message=await tx.chatMessage.findFirst({where:{id:messageId,threadId:id}});if(!message)throw denied();if(message.memberId!==me.id)this.owner(t,me);if(message.deletedAt)return;
    await tx.chatAttachment.deleteMany({where:{messageId}});
    if(message.kind!=='person'){await tx.chatMessage.update({where:{id:messageId},data:{body:null,deletedAt:new Date(this.now()),changeVersion:t.version+1}});await tx.chatThread.update({where:{id},data:{version:{increment:1}}});return;}
    await tx.$queryRaw`SELECT id FROM fuzl.fuzl_sessions WHERE id=${t.sessionId}::uuid FOR UPDATE`;
    const sourceMap=t.sharedSources as Record<string,string>,removed=Object.keys(sourceMap).filter(key=>sourceMap[key]===messageId);
    const shared=removeNativeSources(savedSummarySchema.parse(t.sharedSummary),removed),session=await tx.planningSession.findUniqueOrThrow({where:{id:t.sessionId}});
    const summary=removeNativeSources(savedSummarySchema.parse(session.summary),removed),version=t.version+1;
    await tx.chatMessage.update({where:{id:messageId},data:{body:null,mentions:Prisma.DbNull,deletedAt:new Date(this.now()),changeVersion:version}});
    const confirmed = await this.confirmedVenue(tx, id);
    await tx.chatRequest.updateMany({where:{threadId:id},data:{state:'stale',result:undefined,message:'Source discussion changed or was removed. Generate and review a new proposal.'}});
    // DB JSON null explicitly removes previously derived quotes too.
    await tx.$executeRaw`UPDATE fuzl.fuzl_chat_requests SET result=NULL WHERE "threadId"=${id}::uuid`;
    // The approved venue snapshot contains listing evidence only. Withdraw
    // source quotes and derived claims without cancelling the selected outing.
    if (confirmed) await tx.chatRequest.update({ where: { id: confirmed.requestId }, data: {
      state: 'applied', sourceMap: json({}),
      result: json({ plan: { summary: emptySummary(), suggestions: [], usedMessages: 0, followUp: '', venues: confirmed.comparison } }),
      message: 'Shared venue retained. The removed source and derived quotes were withdrawn.',
    } });
    await tx.chatMessage.updateMany({where:{threadId:id,kind:'fuzl'},data:{body:'Fuzl response withdrawn after a source message was removed. Review the current plan.',changeVersion:version}});
    await tx.planningSession.update({where:{id:t.sessionId},data:{summary:json(supportingSummary(summary)),provenance:json((session.provenance as {sourceId:string}[]).filter(p=>!removed.includes(p.sourceId))),revision:{increment:1}}});
    await tx.chatThread.update({where:{id},data:{sharedSummary:json(shared),sharedSources:json(Object.fromEntries(Object.entries(sourceMap).filter(([key])=>!removed.includes(key)))),sharedVersion:{increment:1},contentVersion:{increment:1},version}});
  });}
  async saveOwnFact(actor:ChatActor,id:string,input:{submissionId:string;contentVersion:number;fact:PlanningFact}){
    return this.locked(id,actor,async(tx,t,me)=>{
      const hash=digest(JSON.stringify(input));
      const retry=await tx.chatMessage.findUnique({where:{threadId_memberId_submissionId:{threadId:id,memberId:me.id,submissionId:input.submissionId}}});
      if(retry){if(retry.submissionHash!==hash)throw stale();const summary=savedSummarySchema.parse(t.sharedSummary);return {ok:true,factId:summary.facts.find(f=>f.sourceIds.includes('cs-self-'+input.submissionId))?.id};}
      if(input.contentVersion!==t.contentVersion)throw stale();
      const summary=savedSummarySchema.parse(t.sharedSummary),person=me.planningParticipantId??me.id;
      const original=summary.facts.find(f=>f.id===input.fact.id);
      if(!['schedule','budget','travel','preference'].includes(input.fact.kind)||input.fact.guest||
        original&&(original.guest||participantForFact(original,summary)!==person||original.kind!==input.fact.kind))throw new ExtractionError(403,'chat_own_fact','You can edit only your own shared planning details.');
      if(!original&&summary.facts.length>=60)throw new ExtractionError(422,'chat_fact_limit','The shared fact limit is reached. Ask the organizer to review existing details.');
      const checked=applyFields(input.fact,editFields(input.fact));
      if(!checked.ok)throw new ExtractionError(422,'chat_fact_invalid',checked.error);
      if(summary.sources.length>=100||!summary.participants.some(p=>p.id===person)&&summary.participants.length>=20||!summary.speakers.some(s=>s.id==='csp-'+me.id)&&summary.speakers.length>=20)throw new ExtractionError(422,'chat_fact_limit','The shared detail limit is reached. Ask the organizer to review the existing details.');
      const sourceId='cs-self-'+input.submissionId,speakerId='csp-'+me.id;
      const sourceIds=[...(original?.sourceIds??[]).filter(id=>!id.startsWith('cs-self-')),sourceId];
      if(sourceIds.length>20)throw new ExtractionError(422,'chat_fact_sources','This fact has too many supporting sources for an inline correction. Ask the organizer to review it.');
      const fact:PlanningFact={...checked.fact,id:original?.id??'cf-self-'+digest(me.id+':'+input.submissionId).slice(0,24),subject:{kind:'participant',participantId:person},sourceIds,
        extraction:{reviewed:true,reportedStatus:checked.fact.status,scope:'current',supersedes:original?.extraction?.supersedes??[],uncertainty:'Explicitly updated by this conversation member. This does not confirm a group outing.'}};
      const text=`My shared ${kindLabels[fact.kind].toLowerCase()}: ${factValue(fact)}. Status: ${fact.status}; ${fact.strength}. This updates my own detail only, not anyone else’s availability or the confirmed outing.`;
      const source={id:sourceId,speakerId,text:`Member_${me.id.replaceAll('-','')}: ${JSON.stringify(text)}`};
      const next={...summary,participants:summary.participants.some(p=>p.id===person)?summary.participants:[...summary.participants,{id:person,name:me.displayName}],
        speakers:summary.speakers.some(s=>s.id===speakerId)?summary.speakers:[...summary.speakers,{id:speakerId,label:'Member_'+me.id.replaceAll('-',''),participantId:person}],
        sources:[...summary.sources,source],facts:original?summary.facts.map(f=>f.id===fact.id?fact:f):[...summary.facts,fact]};
      await tx.$queryRaw`SELECT id FROM fuzl.fuzl_sessions WHERE id=${t.sessionId}::uuid FOR UPDATE`;
      const session=await tx.planningSession.findUniqueOrThrow({where:{id:t.sessionId}}),privateSummary=savedSummarySchema.parse(session.summary);
      if(!original&&privateSummary.facts.some(f=>f.id===fact.id))throw new ExtractionError(403,'chat_own_fact','You can edit only your own shared planning details.');
      const combined={...privateSummary,participants:[...privateSummary.participants,...next.participants.filter(p=>!privateSummary.participants.some(old=>old.id===p.id))],speakers:[...privateSummary.speakers,...next.speakers.filter(p=>!privateSummary.speakers.some(old=>old.id===p.id))],sources:[...privateSummary.sources,...next.sources.filter(p=>!privateSummary.sources.some(old=>old.id===p.id))],facts:privateSummary.facts.some(f=>f.id===fact.id)?privateSummary.facts.map(f=>f.id===fact.id?fact:f):[...privateSummary.facts,fact]};
      const shared=savedSummarySchema.parse(supportingSummary(next)),saved=savedSummarySchema.parse(supportingSummary(combined));
      if(!summaryReferencesValid(shared)||!summaryReferencesValid(saved))throw new ExtractionError(422,'chat_fact_invalid','The edited detail could not be linked safely. Refresh and review your identity.');
      const messageId=randomUUID(),version=t.version+1;
      await tx.chatMessage.create({data:{id:messageId,threadId:id,memberId:me.id,author:me.displayName,submissionId:input.submissionId,submissionHash:hash,sequence:t.nextSequence+1,changeVersion:version,kind:'person',body:text}});
      await tx.planningSession.update({where:{id:t.sessionId},data:{summary:json(saved),revision:{increment:1}}});
      await tx.chatThread.update({where:{id},data:{sharedSummary:json(shared),sharedSources:json({...t.sharedSources as object,[sourceId]:messageId}),nextSequence:{increment:1},contentVersion:{increment:1},version}});
      return {ok:true,factId:fact.id};
    });
  }
  async prepareReview(actor:ChatActor,id:string,input:{contentVersion:number;sharedVersion:number}){return this.locked(id,actor,async(tx,t,me)=>{
    this.owner(t,me);if(t.contentVersion!==input.contentVersion||t.sharedVersion!==input.sharedVersion)throw stale();
    const summary=savedSummarySchema.parse(t.sharedSummary);if(!summary.facts.length)throw new ExtractionError(422,'chat_shared_empty','Apply a shared proposal first, or use the full workspace for a manual plan.');
    const session=await tx.planningSession.findUniqueOrThrow({where:{id:t.sessionId}}),job=await tx.chatRequest.create({data:{id:randomUUID(),threadId:id,memberId:me.id,inputHash:digest(JSON.stringify(input)),kind:'plan',state:'ready',contentVersion:t.contentVersion,sharedVersion:t.sharedVersion,sessionRevision:session.revision,sourceVersions:[],sourceMap:json(t.sharedSources),result:json({plan:{summary,suggestions:[],followUp:'Review the shared facts and apply corrections explicitly. No AI request ran.',usedMessages:0}}),message:'Organizer correction preview · no AI request.'}});
    await tx.chatThread.update({where:{id},data:{version:{increment:1}}});return this.requestDTO(job,t);
  });}
  async begin(actor:ChatActor,id:string,input:ChatRequestInput):Promise<ChatSnapshot>{return this.locked(id,actor,async(tx,t,me)=>{
    const usesProvider=input.kind==='plan'||!!input.imageId;
    if(usesProvider&&!me.canAI)throw new ExtractionError(403,'chat_ai_permission','Ask the organizer to make a plan or explicitly grant AI access. Recorded-fact questions remain available.');
    const hash=digest(JSON.stringify(input)),old=await tx.chatRequest.findUnique({where:{id:input.requestId}});
    const session=await tx.planningSession.findUniqueOrThrow({where:{id:t.sessionId}});
    if(old){if(old.threadId!==id||old.memberId!==me.id||old.inputHash!==hash)throw stale();return{thread:t,me,sessionRevision:session.revision,messages:[],job:old,existing:true};}
    if(t.contentVersion!==input.contentVersion||t.sharedVersion!==input.sharedVersion)throw stale();
    if(input.retryOf){
      const {retryOf, ...fields}=input;
      const previous=await tx.chatRequest.findFirst({where:{id:retryOf,threadId:id,memberId:me.id,state:'failed'}});
      const receipt=previous?.result as RequestFailureReceipt|null;
      // A retry is the same action against the same revisions. Chain retries may
      // themselves have a predecessor, which was part of their original hash.
      if(!previous||!receipt?.failure.retryable||previous.contentVersion!==t.contentVersion||
        previous.sharedVersion!==t.sharedVersion||previous.sessionRevision!==session.revision||
        previous.inputHash!==digest(JSON.stringify({...fields,requestId:retryOf,...(receipt.retriedFrom?{retryOf:receipt.retriedFrom}:{})})))throw stale();
    }
    if(usesProvider&&t.activeUntil&&t.activeUntil.getTime()>this.now())throw new ExtractionError(429,'chat_ai_busy','Fuzl is already planning for this thread. Wait or cancel your current request.');
    if(usesProvider&&process.env.NODE_ENV==='production'){
      if(!actor.subject)throw new ExtractionError(401,'chat_account_required','Sign in to request AI planning. Guest messaging remains available.');
      // One shared transaction lock makes quotas/leases effective across serverless instances.
      await tx.$queryRaw`SELECT pg_advisory_xact_lock(721104)::text`;
      const now=this.now(), authSubject=actor.subject;
      await tx.aiRequestLease.deleteMany({where:{createdAt:{lt:new Date(now-86400000)}}});
      const minute=await tx.aiRequestLease.count({where:{authSubject,createdAt:{gte:new Date(now-60000)}}});
      const day=await tx.aiRequestLease.count({where:{authSubject,createdAt:{gte:new Date(now-86400000)}}});
      const active=await tx.aiRequestLease.count({where:{expiresAt:{gt:new Date(now)}}});
      if(minute>=3||day>=20)throw new ExtractionError(429,'chat_ai_limit','AI limit reached: three requests per minute and twenty per 24 hours per account. No automatic retry or paid fallback.');
      if(active>=2)throw new ExtractionError(429,'chat_ai_busy','Two planning requests are already running. Wait, then retry deliberately.');
      await tx.aiRequestLease.create({data:{id:input.requestId,authSubject,createdAt:new Date(now),expiresAt:new Date(now+60000)}});
    }
    const messages=(await tx.chatMessage.findMany({where:{threadId:id,kind:'person',deletedAt:null},orderBy:{sequence:'desc'},take:40})).reverse();
    const job=await tx.chatRequest.create({data:{id:input.requestId,threadId:id,memberId:me.id,inputHash:hash,kind:input.kind,state:'pending',contentVersion:t.contentVersion,sharedVersion:t.sharedVersion,sessionRevision:session.revision,sourceVersions:json(messages.map(m=>({id:m.id,version:m.changeVersion}))),message:'Working from this thread’s shared context.'}});
    await tx.chatThread.update({where:{id},data:{version:{increment:1},...(usesProvider?{activeRequestId:job.id,activeUntil:new Date(this.now()+60000)}:{})}});
    return {thread:t,me,sessionRevision:session.revision,messages,job,existing:false};
  });}
  async receipt(actor:ChatActor,id:string,requestId:string){
    return this.locked(id,actor,async(tx,thread,member)=>{
      const row=await tx.chatRequest.findFirst({where:{id:requestId,threadId:id,memberId:member.id}});
      if(!row)throw new ExtractionError(404,'chat_receipt_missing','No previous request was found. Start a new plan when ready.');
      return this.requestDTO(row,thread);
    });
  }
  async finish(actor:ChatActor,id:string,jobId:string,result:{plan?:ChatPlan;answer?:PlanAnswer;image?:ChatImageReply;extraction?:AnalysisResponse;extractionReferenceDate?:string|null},sourceMap:Record<string,string>={},rankPlan?:(plan:ChatPlan,profiles:ParticipantPreferences[])=>ChatPlan){return this.locked(id,actor,async(tx,t,me)=>{
    const job=await tx.chatRequest.findFirst({where:{id:jobId,threadId:id,memberId:me.id}});if(!job)throw denied();if(job.state!=='pending')return this.requestDTO(job,t);
    const session=await tx.planningSession.findUniqueOrThrow({where:{id:t.sessionId}}),changed=t.contentVersion!==job.contentVersion||t.sharedVersion!==job.sharedVersion||session.revision!==job.sessionRevision;
    if (!changed && rankPlan && result.plan) {
      const members = t.members.filter(member => member.authSubject && this.active(member));
      const usable = await readUsablePreferences(tx, members.map(member => member.authSubject!));
      const profiles = members.flatMap(member => {
        const values = usable.get(member.authSubject!);
        return values ? [{ participantId: member.planningParticipantId ?? member.id, values }] : [];
      });
      if (profiles.length) result = { ...result, plan: rankPlan(result.plan, profiles) };
    }
    const version=t.version+1,message=changed?'The discussion or plan changed during this request. Nothing was applied. Request a current proposal.':result.plan?'Proposed outing ideas · unreviewed. Review the Plan panel; nothing is booked.':result.image?'Image reading ready for review.':'Answer from the recorded shared plan. No facts were changed.';
    const next=await tx.chatRequest.update({where:{id:jobId},data:{state:changed?'stale':'ready',result:changed?undefined:json(result),sourceMap:json(sourceMap),message}});
    await tx.chatMessage.create({data:{threadId:id,submissionId:randomUUID(),submissionHash:digest(jobId),author:'Fuzl',kind:'fuzl',body:message,requestId:jobId,sequence:t.nextSequence+1,changeVersion:version}});
    await tx.chatThread.update({where:{id},data:{version,nextSequence:{increment:1},...(t.activeRequestId===jobId?{activeRequestId:null,activeUntil:null}:{})}});return this.requestDTO(next,t);
  });}
  async fail(actor:ChatActor,id:string,jobId:string,cancelled:boolean,receipt?:RequestFailureReceipt,message?:string){
    return this.locked(id,actor,async(tx,t,me)=>{
      const job=await tx.chatRequest.findFirst({where:{id:jobId,threadId:id,memberId:me.id}});
      if(!job)throw new ExtractionError(404,'chat_receipt_missing','The request has no accessible receipt yet.');
      if(job.state!=='pending')return false;
      await tx.chatRequest.update({where:{id:jobId},data:{
        state:cancelled?'cancelled':'failed',
        message:cancelled?'Request cancelled. An already-started provider call may use quota.':message??'Fuzl couldn’t complete this request. Your existing plan is safe.',
        ...(receipt&&!cancelled?{result:json(receipt)}:{}),
      }});
      await tx.chatThread.update({where:{id},data:{version:{increment:1},...(t.activeRequestId===jobId?{activeRequestId:null,activeUntil:null}:{})}});
      return true;
    });
  }
  private async confirmedVenue(tx: Prisma.TransactionClient, threadId: string, recent: RequestRow[] = []) {
    const removal=await tx.chatPlanRemoval.findFirst({where:{threadId},orderBy:{sharedVersion:'desc'}});
    const selected = (row: RequestRow) => {
      const comparison = (row.result as unknown as VenueReceipt | null)?.plan?.venues;
      return row.state === 'applied' && (!removal||row.sharedVersion>=removal.sharedVersion) && comparison?.kind === 'venues' && comparison.selected
        ? { requestId: row.id, comparison } : undefined;
    };
    const known = recent.map(selected).find(value => value !== undefined);
    if (known) return known;
    const stored = await tx.chatRequest.findFirst({ where: {
      threadId, kind: 'plan', state: 'applied', ...(removal?{sharedVersion:{gte:removal.sharedVersion}}:{}), result: { path: ['plan', 'venues', 'selected'], not: Prisma.AnyNull },
    }, orderBy: { sharedVersion: 'desc' } });
    return stored ? selected(stored) : undefined;
  }
  private async venueReceipt(tx: Prisma.TransactionClient, thread: ThreadRow, requestId: string) {
    const job = await tx.chatRequest.findFirst({ where: { id: requestId, threadId: thread.id, kind: 'plan' } });
    const result = job?.result as unknown as VenueReceipt | null;
    const venues = result?.plan?.venues;
    if (!job || !result || venues?.kind !== 'venues' || !venues.options.length) throw denied();
    return { job, result, venues };
  }
  private async currentVenues(tx: Prisma.TransactionClient, thread: ThreadRow, job: RequestRow, venues: ChatVenueResults) {
    if (job.state !== 'ready' || job.contentVersion !== thread.contentVersion || job.sharedVersion !== thread.sharedVersion) throw stale();
    // Recheck old, unconfirmed receipts too. Matching revisions alone do not prove
    // a previously selected time agrees with the receipt's source-linked facts.
    const timing = receiptTiming(job, venues);
    if ('message' in timing) throw new ExtractionError(409, 'venue_time', timing.message);
    futureWindow(venues.query, venues.timeZone, this.now());
    const latest = await tx.chatRequest.findFirst({ where: { threadId: thread.id, kind: 'plan', state: { in: ['ready', 'pending', 'applied'] } }, orderBy: { createdAt: 'desc' }, select: { id: true } });
    if (latest?.id !== job.id) throw stale();
    const session = await tx.planningSession.findUniqueOrThrow({ where: { id: thread.sessionId } });
    if (job.sessionRevision !== session.revision) throw stale();
    const context = await loadPlaceContext(tx, thread.group.owner.authSubject, thread.sessionId, {
      summary: savedSummarySchema.parse(session.summary), sessionRevision: session.revision,
    }, this.now());
    if (job.contextHash !== context.version) throw stale();
  }
  private async routableVenues(tx:Prisma.TransactionClient,thread:ThreadRow,job:RequestRow,venues:ChatVenueResults){
    // A route is a personal estimate to fixed venue coordinates, not approval of
    // the outing time or proof of group fit. Chat edits must not strand origin setup.
    if (!venueRouteTargets(venues).length) throw new ExtractionError(409,'route_venue_location','These options need a resolved venue location before travel can be calculated.');
    const confirmed=await this.confirmedVenue(tx,thread.id);
    if(job.state==='applied'&&confirmed?.requestId===job.id)return;
    const removal=await tx.chatPlanRemoval.findFirst({where:{threadId:thread.id},orderBy:{sharedVersion:'desc'}});
    if(job.state!=='ready'||removal&&job.sharedVersion<removal.sharedVersion)throw stale();
    const latest=await tx.chatRequest.findFirst({where:{threadId:thread.id,kind:'plan',state:'ready',
      result:{path:['plan','venues','kind'],equals:'venues'}},orderBy:{createdAt:'desc'},select:{id:true}});
    if(latest?.id!==job.id)throw stale();
  }
  async venueVotes(actor: ChatActor, threadId: string, requestId: string) {
    return this.locked(threadId, actor, async (tx, thread, me) => {
      const { job, result, venues } = await this.venueReceipt(tx, thread, requestId);
      const active = new Set(thread.members.filter(member => this.active(member)).map(member => member.id));
      const votes = (result.votes ?? []).filter(vote => active.has(vote.memberId));
      const routes=liveRoutes(result,this.now()).filter(route=>active.has(route.memberId));
      const visible=routes.filter(route=>route.shared||route.memberId===me.id);
      const own=result.personalRoutes?.[me.id];
      const expired=own&&((own.state==='pending'&&this.now()-own.time>=ROUTE_PENDING_MS)||(own.state==='ready'&&!routes.some(route=>route.memberId===me.id)));
      let current = false, timingIssue: string | undefined;
      let availability:Extract<ReturnType<typeof suggestVenueTime>,{message:string}>['availability'];
      if (job.state === 'ready') {
        try {
          await this.currentVenues(tx, thread, job, venues);
          current = true;
        } catch (error) {
          if (!(error instanceof ExtractionError) || !['chat_stale', 'venue_time'].includes(error.code)) throw error;
          if (error.code === 'venue_time') {timingIssue = error.message;const timing=receiptTiming(job,venues);if('message' in timing)availability=timing.availability;}
        }
      }
      const counts = Object.fromEntries(venues.options.map(option => [
        option.candidate.id, votes.filter(vote => vote.optionId === option.candidate.id).length,
      ]));
      let canRoute=false,routeUnavailableReason:string|undefined=me.authSubject?undefined:'Sign in to calculate your own travel. Location is never shared with the group.';
      if(me.authSubject){try{await this.routableVenues(tx,thread,job,venues);canRoute=true;}catch(error){
        if(!(error instanceof ExtractionError)||!['chat_stale','venue_time','route_venue_location'].includes(error.code))throw error;
        routeUnavailableReason=error.code==='route_venue_location'?error.message:'These options have been replaced or removed. Open the latest options before estimating travel.';
      }}
      const confirmed = me.authSubject && job.state === 'applied' && (await this.confirmedVenue(tx, thread.id))?.requestId === job.id;
      const personalFit = me.authSubject && (current || confirmed) ? await personalVenueFit(venues,
        confirmed ? savedSummarySchema.parse(thread.sharedSummary) : result.plan.summary,
        me.planningParticipantId ? [me.id, me.planningParticipantId] : [me.id],
        (await readUsablePreferences(tx, [me.authSubject])).get(me.authSubject),
        routes.find(route => route.memberId === me.id), this.now(), async () => (await groupVisitHistory(tx, thread.groupId)).history) : undefined;
      return chatVenueResponseSchema.parse({
        vote: votes.find(vote => vote.memberId === me.id)?.optionId ?? null, counts, canVote: current,
        ...(timingIssue ? { timingIssue } : {}),...(availability?{availability}:{}),
        canRoute,...(routeUnavailableReason?{routeUnavailableReason}:{}),
        ...(canRoute&&!current?{routeNotice:'Travel estimates are to these listed venues, without live traffic. They do not confirm the outing time or group fit.'}:{}),routeState:own?{id:own.id,state:expired?'expired':own.state}:null,
        blocked: venues.options.filter(option=>routeConflicts(option.candidate.id, result.plan.summary,
          visible.filter(route=>route.memberId!==me.id), thread.members.filter(member => active.has(member.id)))).map(option=>option.candidate.id),
        personalBlocked:venues.options.filter(option=>routeConflicts(option.candidate.id,result.plan.summary,
          routes.filter(route=>route.memberId===me.id),thread.members.filter(member=>active.has(member.id)))).map(option=>option.candidate.id),
        routes: visible.map(route=>route.memberId===me.id?route:{memberId:route.memberId,minutes:route.minutes,mode:route.mode}),
        personalFit,
      });
    });
  }
  async voteVenue(actor: ChatActor, threadId: string, requestId: string, optionId: string) {
    return this.locked(threadId, actor, async (tx, thread, me) => {
      const {job, result, venues} = await this.venueReceipt(tx, thread, requestId);
      await this.currentVenues(tx, thread, job, venues);
      const option = venues.options.find(option => option.candidate.id === optionId);
      if (!option || option.candidate.listing?.issue || knownVenueClosure(option.candidate, venues.query, this.now()) ||
        routeConflicts(optionId, result.plan.summary, liveRoutes(result,this.now()).filter(route=>route.shared||route.memberId===me.id), thread.members.filter(member => this.active(member)))) {
        throw new ExtractionError(409, 'venue_vote_unavailable', 'That venue is unavailable or conflicts with a firm travel limit.');
      }
      const votes = result.votes ?? [];
      if (votes.some(vote => vote.memberId === me.id && vote.optionId === optionId)) return {ok: true};
      await tx.chatRequest.update({ where: { id: requestId }, data: { result: json({
        ...result, votes: [...votes.filter(vote => vote.memberId !== me.id), { memberId: me.id, optionId }],
      }) } });
      await tx.chatThread.update({ where: { id: threadId }, data: { version: { increment: 1 } } });
      return {ok: true};
    });
  }
  async prepareVenueRoutes(actor: ChatActor, threadId: string, requestId: string) {
    return this.locked(threadId, actor, async (tx, thread, me) => {
      const {job, result, venues} = await this.venueReceipt(tx, thread, requestId);
      await this.currentVenues(tx, thread, job, venues);
      if (!me.authSubject) throw new ExtractionError(401, 'route_account', 'Sign in to request an approximate driving time.');
      if(result.personalRoutes?.[me.id])throw new ExtractionError(409,'route_updated','Use the current starting-point controls to change this estimate.');
      const time = this.now();
      if (time - (result.routeAttempts?.[me.id] ?? -Infinity) < 60000) {
        throw new ExtractionError(429, 'route_rate', 'Wait a minute before calculating another starting area.');
      }
      await tx.chatRequest.update({ where: { id: requestId }, data: { result: json({
        ...result, routeAttempts: { ...result.routeAttempts, [me.id]: time },
      }) } });
      return { time, targets: venues.options.map(({candidate}) => ({ id: candidate.id, lat: candidate.lat!, lon: candidate.lon! })) };
    });
  }
  async saveVenueRoutes(actor: ChatActor, threadId: string, requestId: string, time: number, minutes: Record<string, number | null>, shared: boolean, mode?:ChatTravelMode) {
    await this.locked(threadId, actor, async (tx, thread, me) => {
      const {job, result, venues} = await this.venueReceipt(tx, thread, requestId);
      await this.currentVenues(tx, thread, job, venues);
      // An older ZIP-only request must never overwrite the newer personal route flow.
      if (result.personalRoutes?.[me.id] || result.routeAttempts?.[me.id] !== time) throw stale();
      const routes = [...(result.routes ?? []).filter(route => route.memberId !== me.id), {memberId: me.id, minutes, shared, mode}];
      await tx.chatRequest.update({where: {id: requestId}, data: {result: json({...result, routes})}});
      await tx.chatThread.update({where: {id: threadId}, data: {version: {increment: 1}}});
    });
    return this.venueVotes(actor, threadId, requestId);
  }
  async preparePersonalRoutes(actor:ChatActor,threadId:string,requestId:string,input:PersonalRouteInput){
    return this.locked(threadId,actor,async(tx,thread,me)=>{
      if(!me.authSubject)throw new ExtractionError(401,'route_account','Sign in to calculate your personal travel estimate.');
      const {job,result,venues}=await this.venueReceipt(tx,thread,requestId);
      await this.routableVenues(tx,thread,job,venues);
      const targets=venueRouteTargets(venues);
      if(!targets.length)throw new ExtractionError(422,'route_venue_location','These venues need a resolved address and coordinates before travel can be estimated. Your plan is unchanged.');
      const time=this.now(),hash=digest(JSON.stringify([input.origin,input.mode]));
      const previous=result.personalRoutes?.[me.id];
      if(previous?.id===input.submissionId){
        if(previous.hash!==hash)throw stale();
        if(previous.state!=='choose-origin'||!input.resolutionId||previous.continued)return null;
      }else{
        if(input.previousId!==(previous?.id??null))throw stale();
        if(previous?.state==='pending'&&time-previous.time<ROUTE_PENDING_MS)throw new ExtractionError(409,'route_pending','Your previous route is still being checked. Check its status or change your starting point explicitly.');
        if(previous?.hash===hash&&liveRoutes(result,time).some(route=>route.memberId===me.id))return null;
        if((previous?.recent??[]).filter(at=>time-at<60000).length>=3)throw new ExtractionError(429,'route_rate','Three route attempts were made this minute. Wait before calculating again.');
      }
      const recent=(previous?.recent??[]).filter(at=>time-at<60000);
      const state={id:input.submissionId,hash,time,state:'pending' as const,recent:previous?.id===input.submissionId?recent:[...recent,time],continued:!!input.resolutionId};
      await tx.chatRequest.update({where:{id:requestId},data:{result:json({...result,
        personalRoutes:{...result.personalRoutes,[me.id]:state},routes:(result.routes??[]).filter(route=>route.memberId!==me.id),
      })}});
      if((result.routes??[]).some(route=>route.memberId===me.id&&route.shared))await tx.chatThread.update({where:{id:threadId},data:{version:{increment:1}}});
      return {id:input.submissionId,targets};
    });
  }
  async finishPersonalRoutes(actor:ChatActor,threadId:string,requestId:string,id:string,route?:Omit<ChatRoutes[number],'memberId'|'shared'>,choices=false){
    await this.locked(threadId,actor,async(tx,thread,me)=>{
      const {job,result,venues}=await this.venueReceipt(tx,thread,requestId);
      await this.routableVenues(tx,thread,job,venues);
      const attempt=result.personalRoutes?.[me.id];
      if(!attempt||attempt.id!==id||attempt.state!=='pending'||this.now()-attempt.time>=ROUTE_PENDING_MS)throw stale();
      const checked=route?chatVenueResponseSchema.shape.routes.element.parse({...route,memberId:me.id,shared:false}):undefined;
      const state=route?'ready' as const:choices?'choose-origin' as const:'unavailable' as const;
      await tx.chatRequest.update({where:{id:requestId},data:{result:json({...result,
        personalRoutes:{...result.personalRoutes,[me.id]:{...attempt,state}},
        routes:[...(result.routes??[]).filter(row=>row.memberId!==me.id),...(checked?[checked]:[])],
      })}});
    });
    return this.venueVotes(actor,threadId,requestId);
  }
  async changePersonalRoute(actor:ChatActor,threadId:string,requestId:string,id:string,shared?:boolean){
    await this.locked(threadId,actor,async(tx,thread,me)=>{
      if(!me.authSubject)throw denied();
      const {result}=await this.venueReceipt(tx,thread,requestId);
      const attempt=result.personalRoutes?.[me.id];
      if(!attempt||attempt.id!==id)throw stale();
      if(shared!==undefined&&!liveRoutes(result,this.now()).some(route=>route.memberId===me.id))throw stale();
      await tx.chatRequest.update({where:{id:requestId},data:{result:json({...result,
        personalRoutes:{...result.personalRoutes,[me.id]:{...attempt,state:shared===undefined?'cancelled':attempt.state}},
        routes:(result.routes??[]).flatMap(route=>route.memberId!==me.id?[route]:shared===undefined?[]:[{...route,shared}]),
      })}});
      await tx.chatThread.update({where:{id:threadId},data:{version:{increment:1}}});
    });
    return this.venueVotes(actor,threadId,requestId);
  }
  async removePlan(actor:ChatActor,id:string,input:{id:string;requestId:string;sharedVersion:number;contentVersion:number;confirmed:true}){
    return this.locked(id,actor,async(tx,t,me)=>{
      this.owner(t,me);
      const old=await tx.chatPlanRemoval.findUnique({where:{id:input.id}});
      if(old){if(old.threadId!==id||old.requestId!==input.requestId||old.sharedVersion!==input.sharedVersion+1)throw stale();return {ok:true};}
      if(t.sharedVersion!==input.sharedVersion||t.contentVersion!==input.contentVersion)throw stale();
      const current=await this.confirmedVenue(tx,id);
      const applied=current?undefined:await tx.chatRequest.findFirst({where:{threadId:id,state:'applied',sharedVersion:t.sharedVersion-1},select:{id:true}});
      if((current?.requestId??applied?.id)!==input.requestId)throw stale();
      await tx.chatPlanRemoval.create({data:{id:input.id,threadId:id,requestId:input.requestId,sharedVersion:t.sharedVersion+1}});
      await tx.chatThread.update({where:{id},data:{sharedVersion:{increment:1},contentVersion:{increment:1},version:{increment:1}}});
      return {ok:true};
    });
  }
  async apply(actor:ChatActor,id:string,jobId:string,input:ChatApply){return this.locked(id,actor,async(tx,t,me)=>{
    this.owner(t,me);const job=await tx.chatRequest.findFirst({where:{id:jobId,threadId:id,kind:'plan'}});if(job?.state==='applied'&&(job.result as {acceptedHash?:string})?.acceptedHash===digest(JSON.stringify(input)))return{sessionId:t.sessionId,revision:job.sessionRevision+1};if(!job||job.state!=='ready'||job.contentVersion!==t.contentVersion||job.sharedVersion!==t.sharedVersion||input.contentVersion!==t.contentVersion||input.sharedVersion!==t.sharedVersion)throw stale();
    await tx.$queryRaw`SELECT id FROM fuzl.fuzl_sessions WHERE id=${t.sessionId}::uuid FOR UPDATE`;
    if(job.contextHash){const session=await tx.planningSession.findUniqueOrThrow({where:{id:t.sessionId}});const current=await loadPlaceContext(tx,t.group.owner.authSubject,t.sessionId,{summary:savedSummarySchema.parse(session.summary),sessionRevision:session.revision},this.now());if(current.version!==job.contextHash)throw stale();}
    const result=job.result as {plan:ChatPlan},allowed=result.plan.summary;
    if(result.plan.proposal&&(result.plan.proposal.fit==='does-not-fit'||planConflicts(result.plan.proposal,input.summary).length))throw new ExtractionError(422,'chat_proposal_conflict','The suggestion conflicts with a reviewed firm requirement. Update the discussion and request a new suggestion; nothing was applied.');
    if(input.summary.facts.some(f=>f.guest)||input.summary.organizerDecisions?.length||input.summary.participants.some(p=>!allowed.participants.some(a=>a.id===p.id))||input.summary.sources.some(s=>!allowed.sources.some(a=>a.id===s.id&&a.text===s.text&&a.speakerId===s.speakerId))||input.summary.speakers.some(s=>!allowed.speakers.some(a=>a.id===s.id&&a.participantId===s.participantId)))throw new ExtractionError(422,'chat_shared_sources','Share only reviewed thread facts and unchanged native source references. Private session data cannot be added through this action.');
    const session=await tx.planningSession.findUniqueOrThrow({where:{id:t.sessionId}});if(session.revision!==job.sessionRevision)throw stale();
    const shared=mergeNativeSummary(savedSummarySchema.parse(t.sharedSummary),input.summary),merged=mergeNativeSummary(savedSummarySchema.parse(session.summary),input.summary);
    let chosen: ChatVenueResults | undefined;
    if (result.plan.venues) {
      const { venues } = await this.venueReceipt(tx, t, jobId);
      const receipt = job.result as unknown as VenueReceipt;
      await this.currentVenues(tx, t, job, venues);
      const option = venues.options.find(option => option.candidate.id === input.venueId);
      if (!option) throw new ExtractionError(422, 'venue_choice_required', 'Choose a venue from these results before confirming the shared plan.');
      if(hasUnsupportedListingPrice(option))throw new ExtractionError(409,'chat_stale','This earlier price listing did not establish the activity cost. Refresh the comparison before confirming this venue. The current plan is unchanged.');
      if (option.priceSource && !currentVenuePrice(option, this.now())) throw stale();
      const latestContext = await loadPlaceContext(tx, t.group.owner.authSubject, t.sessionId,
        { summary: merged, sessionRevision: session.revision, query: venues.query }, this.now());
      const checking = latestContext.checkingSummary ?? merged;
      const check = assessPlaces([option.candidate], venues.area, venues.query, checking, latestContext.privateSpending,
        latestContext.memories, latestContext.visitHistory, latestContext.participation, latestContext.travel).ranked?.[0];
      const people = t.members.filter(member => this.active(member));
      if (!check || check.status === 'does-not-fit' || firmBudgetConflict(option.candidate, checking) || firmVenueActivityConflict(option.candidate,checking,!!venueEvidence(option.candidate,this.now())?.historyMuseum) || firmStartConflict(venues.query, checking) || knownVenueClosure(option.candidate,venues.query,this.now()) ||
        latestContext.privateSpending.some(limit=>limit.state==='known'&&overMaximum(option.candidate,limit)) ||
        routeConflicts(option.candidate.id, checking, liveRoutes(receipt,this.now()), people) ||
        routeConflicts(option.candidate.id, result.plan.summary, liveRoutes(receipt,this.now()), people)) {
        throw new ExtractionError(422, 'venue_firm_conflict', 'This venue conflicts with a current firm requirement. Review the constraints before choosing.');
      }
      chosen = { ...venues, selected: option.candidate.id };
    } else if (input.venueId) throw stale();

    await tx.planningSession.update({where:{id:t.sessionId},data:{summary:json(supportingSummary(merged)),revision:{increment:1},origin:'ai'}});
    await tx.chatThread.update({where:{id},data:{sharedSummary:json(shared),sharedSources:json({...t.sharedSources as object,...job.sourceMap as object}),sharedVersion:{increment:1},version:{increment:1},contentVersion:{increment:1}}});
    await tx.chatRequest.update({where:{id:jobId},data:{state:'applied',result:json({...result,...(chosen?{plan:{...result.plan,venues:chosen}}:{}),acceptedHash:digest(JSON.stringify(input))}),message:'Organizer explicitly applied the shared proposal. Published plans and RSVPs are unchanged.'}});
    return {sessionId:t.sessionId,revision:session.revision+1};
  });}
}
