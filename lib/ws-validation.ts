/**
 * Zod schemas for validating all WebSocket messages.
 * Protects against malformed/malicious input.
 */

import { z } from "zod"

export const JoinSchema = z.object({
  type: z.literal("join"),
  peerId: z.string().min(1).max(128),
  alias: z.string().min(1).max(64),
  publicKey: z.string().min(1).max(2048),
})

export const ChallengeResponseSchema = z.object({
  type: z.literal("challenge-response"),
  signature: z.string().min(1).max(4096),
})

export const PingSchema = z.object({
  type: z.literal("ping"),
  peerId: z.string().min(1).max(128),
})

export const LeaveSchema = z.object({
  type: z.literal("leave"),
  peerId: z.string().min(1).max(128),
})

export const OfferSchema = z.object({
  type: z.literal("offer"),
  to: z.string().min(1).max(128),
  from: z.string().min(1).max(128),
  sdp: z.unknown(),
})

export const AnswerSchema = z.object({
  type: z.literal("answer"),
  to: z.string().min(1).max(128),
  from: z.string().min(1).max(128),
  sdp: z.unknown(),
})

export const IceSchema = z.object({
  type: z.literal("ice"),
  to: z.string().min(1).max(128),
  from: z.string().min(1).max(128),
  candidate: z.unknown(),
})

export const ContactRequestSchema = z.object({
  type: z.literal("contact-request"),
  from: z.string().min(1).max(128),
  to: z.string().min(1).max(128),
  alias: z.string().min(1).max(64),
  publicKey: z.string().min(1).max(2048),
  message: z.string().min(1).max(10000),
})

export const ContactResponseSchema = z.object({
  type: z.literal("contact-response"),
  from: z.string().min(1).max(128),
  to: z.string().min(1).max(128),
  status: z.enum(["accepted", "declined"]),
})

export const GetContactsSchema = z.object({
  type: z.literal("get-contacts"),
  peerId: z.string().min(1).max(128),
})

export const GetPendingRequestsSchema = z.object({
  type: z.literal("get-pending-requests"),
  peerId: z.string().min(1).max(128),
})

export const RemoveContactSchema = z.object({
  type: z.literal("remove-contact"),
  ownerId: z.string().min(1).max(128),
  contactPeerId: z.string().min(1).max(128),
})

export const SetTrustedContactSchema = z.object({
  type: z.literal("set-trusted-contact"),
  ownerId: z.string().min(1).max(128),
  trustedPeerId: z.string().min(1).max(128),
  trustedAlias: z.string().min(1).max(64),
  shareIndex: z.number().int().min(1).max(255),
  shareBase64: z.string().min(1).max(8192),
})

export const GetMySharesSchema = z.object({
  type: z.literal("get-my-shares"),
  peerId: z.string().min(1).max(128),
})

export const RecoveryRequestShareSchema = z.object({
  type: z.literal("recovery-request-share"),
  requesterPeerId: z.string().min(1).max(128),
  ownerPeerId: z.string().min(1).max(128),
})

export const RemoveTrustedContactSchema = z.object({
  type: z.literal("remove-trusted-contact"),
  ownerId: z.string().min(1).max(128),
  trustedPeerId: z.string().min(1).max(128),
})

export const GroupCreateSchema = z.object({
  type: z.literal("group-create"),
  groupId: z.string().min(1).max(128),
  name: z.string().min(1).max(256),
  creator: z.string().min(1).max(128),
  members: z.array(z.string().min(1).max(128)),
  encryptedKeys: z.record(z.string(), z.string()),
})

export const GroupAcceptSchema = z.object({
  type: z.literal("group-accept"),
  groupId: z.string().min(1).max(128),
  memberPeerId: z.string().min(1).max(128),
})

export const GroupMessageSchema = z.object({
  type: z.literal("group-message"),
  groupId: z.string().min(1).max(128),
  fromPeerId: z.string().min(1).max(128),
  fromAlias: z.string().min(1).max(64),
  content: z.string().max(10000),
  id: z.string().min(1).max(128),
  timestamp: z.number(),
})

export const GroupGetPendingInvitesSchema = z.object({
  type: z.literal("group-get-pending-invites"),
  peerId: z.string().min(1).max(128),
})

export const GroupGetUndeliveredMessagesSchema = z.object({
  type: z.literal("group-get-undelivered-messages"),
  peerId: z.string().min(1).max(128),
})

export const MessagePinnedSchema = z.object({
  type: z.literal("message-pinned"),
  messageId: z.string().min(1).max(128),
  content: z.string().max(10000),
  fromMe: z.boolean(),
  timestamp: z.number(),
  messageType: z.enum(["text", "file"]),
  fileName: z.string().optional(),
})

export const MessageUnpinnedSchema = z.object({
  type: z.literal("message-unpinned"),
  messageId: z.string().min(1).max(128),
})

export const MessageEditedSchema = z.object({
  type: z.literal("message-edited"),
  messageId: z.string().min(1).max(128),
  newContent: z.string().max(10000),
  editedAt: z.number(),
})

export const MessageDeletedSchema = z.object({
  type: z.literal("message-deleted"),
  messageId: z.string().min(1).max(128),
  deletedAt: z.number(),
})

export const ProfileUpdatedSchema = z.object({
  type: z.literal("profile-updated"),
  avatar: z.string().max(50000).optional(),
  displayName: z.string().max(64).optional(),
  updatedAt: z.number(),
})

export const CallOfferSchema = z.object({
  type: z.literal("call-offer"),
  to: z.string().min(1).max(128),
  from: z.string().min(1).max(128),
  sdp: z.unknown(),
})

export const CallAnswerSchema = z.object({
  type: z.literal("call-answer"),
  to: z.string().min(1).max(128),
  from: z.string().min(1).max(128),
  sdp: z.unknown(),
})

export const CallIceSchema = z.object({
  type: z.literal("call-ice"),
  to: z.string().min(1).max(128),
  from: z.string().min(1).max(128),
  candidate: z.unknown(),
})

const schemaMap: Record<string, z.ZodSchema> = {
  join: JoinSchema,
  "challenge-response": ChallengeResponseSchema,
  ping: PingSchema,
  leave: LeaveSchema,
  offer: OfferSchema,
  answer: AnswerSchema,
  ice: IceSchema,
  "contact-request": ContactRequestSchema,
  "contact-response": ContactResponseSchema,
  "get-contacts": GetContactsSchema,
  "get-pending-requests": GetPendingRequestsSchema,
  "remove-contact": RemoveContactSchema,
  "set-trusted-contact": SetTrustedContactSchema,
  "get-my-shares": GetMySharesSchema,
  "recovery-request-share": RecoveryRequestShareSchema,
  "remove-trusted-contact": RemoveTrustedContactSchema,
  "group-create": GroupCreateSchema,
  "group-accept": GroupAcceptSchema,
  "group-message": GroupMessageSchema,
  "group-get-pending-invites": GroupGetPendingInvitesSchema,
  "group-get-undelivered-messages": GroupGetUndeliveredMessagesSchema,
  "message-pinned": MessagePinnedSchema,
  "message-unpinned": MessageUnpinnedSchema,
  "message-edited": MessageEditedSchema,
  "message-deleted": MessageDeletedSchema,
  "profile-updated": ProfileUpdatedSchema,
  "call-offer": CallOfferSchema,
  "call-answer": CallAnswerSchema,
  "call-ice": CallIceSchema,
}

export function validateWsMessage(msg: Record<string, unknown>): { valid: true; data: Record<string, unknown> } | { valid: false; error: string } {
  const type = msg.type as string
  const schema = schemaMap[type]
  if (!schema) return { valid: true, data: msg }
  const result = schema.safeParse(msg)
  if (!result.success) {
    return { valid: false, error: `Invalid ${type}: ${result.error.errors[0]?.message ?? result.error.message}` }
  }
  return { valid: true, data: result.data }
}
