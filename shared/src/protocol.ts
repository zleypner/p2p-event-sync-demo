import { z } from 'zod';

// ============================================================================
// Core Event Types
// ============================================================================

export const EventTypeSchema = z.enum(['CREATE', 'UPDATE', 'DELETE']);
export type EventType = z.infer<typeof EventTypeSchema>;

// ============================================================================
// Note Payload Schema (the entity being synced)
// ============================================================================

export const NotePayloadSchema = z.object({
  title: z.string().min(1).max(200),
  content: z.string().max(10000),
});
export type NotePayload = z.infer<typeof NotePayloadSchema>;

// For DELETE events, payload can be empty
export const DeletePayloadSchema = z.object({}).optional();

// Combined payload schema based on event type
export const PayloadSchema = z.union([NotePayloadSchema, DeletePayloadSchema]);
export type Payload = z.infer<typeof PayloadSchema>;

// ============================================================================
// Core Event Schema
// ============================================================================

// Base event without serverSeq (client-generated)
export const ClientEventSchema = z.object({
  eventId: z.string().uuid(),
  actorId: z.string().uuid(),
  entityId: z.string().uuid(),
  type: EventTypeSchema,
  timestamp: z.number().int().positive(),
  payload: PayloadSchema,
});
export type ClientEvent = z.infer<typeof ClientEventSchema>;

// Full event with server-assigned sequence (after server processing)
export const ServerEventSchema = ClientEventSchema.extend({
  serverSeq: z.number().int().positive(),
});
export type ServerEvent = z.infer<typeof ServerEventSchema>;

// ============================================================================
// Client-to-Server Messages
// ============================================================================

// HELLO - Client sends on connect/reconnect
export const HelloMessageSchema = z.object({
  type: z.literal('HELLO'),
  actorId: z.string().uuid(),
  lastSeenSeq: z.number().int().nonnegative(), // 0 if first connection
});
export type HelloMessage = z.infer<typeof HelloMessageSchema>;

// EVENT - Client sends new event
export const EventMessageSchema = z.object({
  type: z.literal('EVENT'),
  event: ClientEventSchema,
});
export type EventMessage = z.infer<typeof EventMessageSchema>;

// Union of all client-to-server messages
export const ClientMessageSchema = z.discriminatedUnion('type', [
  HelloMessageSchema,
  EventMessageSchema,
]);
export type ClientMessage = z.infer<typeof ClientMessageSchema>;

// ============================================================================
// Server-to-Client Messages
// ============================================================================

// WELCOME - Server response to HELLO
export const WelcomeMessageSchema = z.object({
  type: z.literal('WELCOME'),
  serverTime: z.number().int().positive(),
  currentSeq: z.number().int().nonnegative(),
});
export type WelcomeMessage = z.infer<typeof WelcomeMessageSchema>;

// SYNC - Server sends missed events after HELLO
export const SyncMessageSchema = z.object({
  type: z.literal('SYNC'),
  events: z.array(ServerEventSchema),
  hasMore: z.boolean(), // For pagination
});
export type SyncMessage = z.infer<typeof SyncMessageSchema>;

// BROADCAST - Server broadcasts accepted event to all clients
export const BroadcastMessageSchema = z.object({
  type: z.literal('BROADCAST'),
  event: ServerEventSchema,
});
export type BroadcastMessage = z.infer<typeof BroadcastMessageSchema>;

// ACK - Server acknowledges receipt of event
export const AckMessageSchema = z.object({
  type: z.literal('ACK'),
  eventId: z.string().uuid(),
  serverSeq: z.number().int().positive(),
});
export type AckMessage = z.infer<typeof AckMessageSchema>;

// ERROR - Server sends error
export const ErrorMessageSchema = z.object({
  type: z.literal('ERROR'),
  code: z.enum([
    'INVALID_MESSAGE',
    'VALIDATION_ERROR',
    'RATE_LIMITED',
    'MESSAGE_TOO_LARGE',
    'DUPLICATE_EVENT',
    'INTERNAL_ERROR',
  ]),
  message: z.string(),
  eventId: z.string().uuid().optional(), // If error relates to specific event
});
export type ErrorMessage = z.infer<typeof ErrorMessageSchema>;

// Union of all server-to-client messages
export const ServerMessageSchema = z.discriminatedUnion('type', [
  WelcomeMessageSchema,
  SyncMessageSchema,
  BroadcastMessageSchema,
  AckMessageSchema,
  ErrorMessageSchema,
]);
export type ServerMessage = z.infer<typeof ServerMessageSchema>;

// ============================================================================
// Application State Types
// ============================================================================

export interface Note {
  id: string;
  title: string;
  content: string;
  createdAt: number;
  updatedAt: number;
  createdBy: string;
  updatedBy: string;
  deleted: boolean;
}

export interface AppState {
  notes: Map<string, Note>;
  lastAppliedSeq: number;
}

// ============================================================================
// Connection Status Types
// ============================================================================

export type ConnectionStatus = 'disconnected' | 'connecting' | 'connected' | 'reconnecting' | 'synced';

// ============================================================================
// Constants
// ============================================================================

export const MAX_MESSAGE_SIZE = 65536; // 64KB
export const MAX_EVENTS_PER_SYNC = 1000;
export const RATE_LIMIT_WINDOW_MS = 60000;
export const RATE_LIMIT_MAX_REQUESTS = 100;
