import { z } from 'zod';

// Roles
export const RoleSchema = z.enum(['owner', 'editor', 'commenter', 'viewer']);
export type Role = z.infer<typeof RoleSchema>;

export function canWrite(role: Role): boolean {
  return role === 'owner' || role === 'editor';
}

export function canComment(role: Role): boolean {
  return role === 'owner' || role === 'editor' || role === 'commenter';
}

export function canAdmin(role: Role): boolean {
  return role === 'owner';
}

export const PRESENCE_COLORS = [
  '#1F7A5C', // 1 pine
  '#B4402B', // 2 rust
  '#5B39A8', // 3 iris
  '#0F6E8C', // 4 teal-deep
  '#8A5A00', // 5 ochre
  '#A8246B', // 6 magenta
  '#3B5C1E', // 7 moss
  '#5A4636', // 8 umber
] as const;

export function colorForSeed(seed: number): string {
  return PRESENCE_COLORS[Math.abs(seed) % PRESENCE_COLORS.length];
}

export function getPresenceColor(userIdOrSeed: string | number): string {
  if (typeof userIdOrSeed === 'number') {
    return colorForSeed(userIdOrSeed);
  }
  let hash = 0;
  for (let i = 0; i < userIdOrSeed.length; i++) {
    hash = ((hash << 5) - hash) + userIdOrSeed.charCodeAt(i);
    hash |= 0;
  }
  return PRESENCE_COLORS[Math.abs(hash) % PRESENCE_COLORS.length];
}

// Presence & Awareness (TechSpec §9)
export const AwarenessUserSchema = z.object({
  id: z.string().uuid(),
  name: z.string().min(1).max(60),
  color: z.string().regex(/^#[0-9a-fA-F]{6}$/),
  role: RoleSchema.optional(),
});
export type AwarenessUser = z.infer<typeof AwarenessUserSchema>;

export const AwarenessState = z.object({
  user: AwarenessUserSchema,
  cursor: z.object({
    anchor: z.unknown(),
    head: z.unknown()
  }).nullable().optional(),
  typingUntil: z.number().int().optional(),
});
export type AwarenessState = z.infer<typeof AwarenessState>;

// Socket Ticket Payload
export const TicketPayloadSchema = z.object({
  jti: z.string().uuid(),
  docId: z.string().uuid(),
  userId: z.string().uuid(),
  name: z.string().min(1).max(60),
  role: RoleSchema,
  exp: z.number().int(),
});
export type TicketPayload = z.infer<typeof TicketPayloadSchema>;

// Document Members
export const MemberSummarySchema = z.object({
  id: z.string().uuid(),
  name: z.string(),
  email: z.string().email(),
  role: RoleSchema,
  colorSeed: z.number().int().min(0).max(7),
});
export type MemberSummary = z.infer<typeof MemberSummarySchema>;

// Document Summaries
export const DocumentSummarySchema = z.object({
  id: z.string().uuid(),
  slug: z.string(),
  title: z.string(),
  snippet: z.string(),
  updatedAt: z.string(),
  lastEditor: z.string().nullable().optional(),
  myRole: RoleSchema,
  members: z.array(z.object({
    id: z.string().uuid(),
    name: z.string(),
    seed: z.number().int().min(0).max(7),
  })).default([]),
});
export type DocumentSummary = z.infer<typeof DocumentSummarySchema>;

// User Profile
export const UserProfileSchema = z.object({
  id: z.string().uuid(),
  email: z.string().email(),
  name: z.string().min(1).max(60),
  colorSeed: z.number().int().min(0).max(7),
});
export type UserProfile = z.infer<typeof UserProfileSchema>;

// Error Codes (TechSpec §8)
export const ErrorCodeSchema = z.enum([
  'DOC_NOT_FOUND',
  'ROLE_INSUFFICIENT',
  'TICKET_EXPIRED',
  'TICKET_REPLAYED',
  'DOC_TOO_LARGE',
  'RATE_LIMITED',
  'UNAUTHORIZED',
  'FORBIDDEN',
  'VALIDATION_ERROR',
  'INTERNAL_ERROR',
]);
export type ErrorCode = z.infer<typeof ErrorCodeSchema>;

// API Envelope
export interface ApiResponse<T = unknown> {
  success: boolean;
  data?: T;
  error?: string | null;
  code?: ErrorCode | string;
}
