import { chatVenueComparisonSchema, chatVenueIdSchema, chatVenueInputSchema, chatVenueSearchSchema } from './chat-venues.js';
import { chatAttachmentSchema,chatImageReplySchema,chatImageLimit,chatMentionSchema,encodedImage } from './chat-media.js';
import { outingProposalSchema } from './proposed-plan.js';
import { analysisRequestSchema } from './contract.js';
import { z } from 'zod';
import { guestTokenSchema } from './guests.js';
import { recordId, savedSummarySchema, summaryReferencesValid } from './saved.js';
import { assessedPlaceSchema } from './places.js';
import { planAnswerSchema } from './plan-questions.js';
const revision=z.number().int().nonnegative();
const name=z.string().trim().min(1).max(60);
export const chatDestinationSchema=z.strictObject({label:z.string().trim().min(1).max(100),timeZone:z.string().max(60).refine(value=>{try{new Intl.DateTimeFormat('en',{timeZone:value});return true;}catch{return false;}})});
export const chatCreateSchema=z.strictObject({creationId:recordId,groupId:recordId,sessionId:recordId.optional(),title:z.string().trim().min(1).max(100),displayName:name,destination:chatDestinationSchema.optional()});
export const chatRenameSchema=z.strictObject({title:z.string().trim().min(1).max(100),version:revision});
export const chatInviteInput=z.strictObject({id:recordId,token:guestTokenSchema,days:z.union([z.literal(1),z.literal(7),z.literal(14)]),allowAI:z.boolean()});
export const chatJoinSchema=z.strictObject({joinId:recordId,credential:guestTokenSchema,displayName:name,acknowledgeHistory:z.literal(true)});
export const chatSendSchema=z.strictObject({submissionId:recordId,text:z.string().max(1000),mentions:z.array(chatMentionSchema).max(20).optional(),
  images:z.array(encodedImage).max(chatImageLimit).optional(),
}).refine(input=>!!input.text.trim()||!!input.images?.length);
export const chatMemberSchema=z.strictObject({id:recordId,name,role:z.enum(['organizer','member']),identity:z.enum(['account','guest']),canAI:z.boolean(),active:z.boolean(),avatar:recordId.nullable().optional(),planningParticipantId:z.string().max(80).nullable()});
export const chatMessageSchema=z.strictObject({id:recordId,submissionId:recordId,memberId:recordId.nullable(),author:name,kind:z.enum(['person','fuzl','system']),sequence:revision,changeVersion:revision,text:z.string().max(2000).nullable(),createdAt:z.string().datetime(),deleted:z.boolean(),requestId:recordId.nullable(),attachments:z.array(chatAttachmentSchema).max(chatImageLimit).optional(),mentions:z.array(chatMentionSchema).max(20).optional()});
export const chatPlanResultSchema=z.strictObject({venues:chatVenueComparisonSchema.optional(),extractionReused:z.boolean().optional(),proposal:outingProposalSchema.optional(),summary:savedSummarySchema.refine(summaryReferencesValid),suggestions:z.array(assessedPlaceSchema).max(3),followUp:z.string().max(600),usedMessages:z.number().int().nonnegative().max(40)});
export const chatFailureSchema=z.strictObject({
  code:z.string().regex(/^[a-z_]{1,64}$/),
  reference:recordId,
  stage:z.enum(['recorded_answer','venue_discovery','image_reading','extraction','validation','idea_selection','fit_check','receipt']),
  status:z.number().int().min(400).max(599),
  upstreamStatus:z.number().int().min(400).max(599).optional(),
  retryable:z.boolean(),
});
export type ChatRequestFailure=z.infer<typeof chatFailureSchema>;
export const chatRequestResultSchema=z.strictObject({id:recordId,memberId:recordId,kind:z.enum(['plan','question']),state:z.enum(['pending','ready','stale','failed','cancelled','applied']),contentVersion:revision,sharedVersion:revision,plan:chatPlanResultSchema.nullable(),answer:planAnswerSchema.nullable(),image:chatImageReplySchema.optional(),failure:chatFailureSchema.optional(),message:z.string().max(1000),sourceMessages:z.record(z.string(),recordId).default({}),createdAt:z.string().datetime()});
export const chatThreadSchema=z.strictObject({id:recordId,groupId:recordId,groupName:z.string(),sessionId:recordId,title:z.string(),destination:chatDestinationSchema.nullable().default(null),version:revision,contentVersion:revision,sharedVersion:revision,sharedSummary:savedSummarySchema.refine(summaryReferencesValid),currentPlanRemoved:z.boolean().optional(),confirmedVenue:z.strictObject({requestId:recordId,comparison:chatVenueComparisonSchema}).optional(),me:chatMemberSchema,members:z.array(chatMemberSchema).max(20),requests:z.array(chatRequestResultSchema).max(12)});
export const chatPageSchema=z.strictObject({messages:z.array(chatMessageSchema).max(100),version:revision,hasOlder:z.boolean(),reset:z.boolean()});
export const chatRequestInput=z.strictObject({requestId:recordId,kind:z.enum(['plan','question']),question:z.string().trim().min(1).max(300).optional(),contentVersion:revision,sharedVersion:revision,participantId:z.string().min(1).max(80).optional(),venueSearch:chatVenueSearchSchema.optional(),venueIntent:chatVenueInputSchema.optional(),referenceDate:analysisRequestSchema.shape.referenceDate.optional(),imageId:recordId.optional(),retryOf:recordId.optional()}).refine(v=>v.kind==='plan'?!v.imageId&&!(v.venueSearch&&v.venueIntent):!!v.question&&!v.venueSearch&&!v.venueIntent);
export const chatApplySchema=z.strictObject({contentVersion:revision,sharedVersion:revision,summary:savedSummarySchema.refine(summaryReferencesValid),venueId:chatVenueIdSchema.optional(),approved:z.literal(true)});
export const chatRemovePlanSchema=z.strictObject({id:recordId,requestId:recordId,sharedVersion:revision,contentVersion:revision,confirmed:z.literal(true)});
export const chatOwnFactSchema=z.strictObject({submissionId:recordId,contentVersion:revision,fact:savedSummarySchema.shape.facts.element});
export const chatMappingSchema=z.strictObject({avatar:recordId.nullable().optional(),planningParticipantId:z.string().min(1).max(80).nullable(),contentVersion:revision});
export type ChatThread=z.infer<typeof chatThreadSchema>;
export type ChatMember=z.infer<typeof chatMemberSchema>;
export type ChatMessage=z.infer<typeof chatMessageSchema>;
export type ChatPage=z.infer<typeof chatPageSchema>;
export type ChatRequest=z.infer<typeof chatRequestResultSchema>;
export type ChatPlan=z.infer<typeof chatPlanResultSchema>;
export type ChatRequestInput=z.infer<typeof chatRequestInput>;
export type ChatCreate=z.infer<typeof chatCreateSchema>;
export type ChatJoin=z.infer<typeof chatJoinSchema>;
export type ChatSend=z.infer<typeof chatSendSchema>;
export type ChatApply=z.infer<typeof chatApplySchema>;
export type ChatActor={subject:string;credential?:never}|{credential:string;subject?:never};
