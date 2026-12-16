import { z } from 'zod';
import { recordId } from './saved.js';

export const chatImageLimit = 2;
export const chatImageBytes = 1024 * 1024;
export const avatarBytes = 512 * 1024;
export const encodedImage = z.string().min(4).max(4 * Math.ceil(chatImageBytes / 3));
export const chatAttachmentSchema = z.strictObject({
  id: recordId,
  width: z.number().int().min(1).max(2048),
  height: z.number().int().min(1).max(2048),
});
export const chatMentionSchema = z.strictObject({
  memberId: recordId,
  start: z.number().int().min(0).max(999),
  end: z.number().int().min(1).max(1000),
});
export const chatProfileSchema = z.strictObject({
  name: z.string().trim().min(1).max(60),
  avatar: recordId.nullable(),
});
export type ChatAttachment = z.infer<typeof chatAttachmentSchema>;
export type ChatMention = z.infer<typeof chatMentionSchema>;
export type ChatProfile = z.infer<typeof chatProfileSchema>;

export const chatImageReadingSchema = z.strictObject({
  observations:z.array(z.strictObject({
    excerpt:z.string().max(200),
    interpretation:z.string().min(1).max(220),
    clarity:z.enum(['readable','unclear']),
  })).max(4),
  followUp:z.string().max(220).nullable(),
});
export const chatImageReplySchema = chatImageReadingSchema.extend({
  attachmentId:recordId,
  messageId:recordId,
});
export type ChatImageReply = z.infer<typeof chatImageReplySchema>;
