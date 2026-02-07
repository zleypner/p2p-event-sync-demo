# Architecture Documentation

## System Overview

```
┌─────────────────────────────────────────────────────────────────────────┐
│                           P2P Event Sync Demo                           │
├─────────────────────────────────────────────────────────────────────────┤
│                                                                         │
│   ┌─────────────┐     ┌─────────────┐     ┌─────────────┐             │
│   │  Client A   │     │  Client B   │     │  Client C   │             │
│   │  (Browser)  │     │  (Browser)  │     │  (Browser)  │             │
│   │             │     │             │     │             │             │
│   │ ┌─────────┐ │     │ ┌─────────┐ │     │ ┌─────────┐ │             │
│   │ │  State  │ │     │ │  State  │ │     │ │  State  │ │             │
│   │ │ Reducer │ │     │ │ Reducer │ │     │ │ Reducer │ │             │
│   │ └─────────┘ │     │ └─────────┘ │     │ └─────────┘ │             │
│   └──────┬──────┘     └──────┬──────┘     └──────┬──────┘             │
│          │                   │                   │                     │
│          │    WebSocket      │    WebSocket      │    WebSocket       │
│          └───────────────────┼───────────────────┘                     │
│                              │                                         │
│                              ▼                                         │
│                    ┌─────────────────┐                                 │
│                    │   WS Server     │                                 │
│                    │                 │                                 │
│                    │ ┌─────────────┐ │                                 │
│                    │ │  Validator  │ │                                 │
│                    │ │   (Zod)     │ │                                 │
│                    │ └─────────────┘ │                                 │
│                    │                 │                                 │
│                    │ ┌─────────────┐ │                                 │
│                    │ │   Dedupe    │ │                                 │
│                    │ │   Check     │ │                                 │
│                    │ └─────────────┘ │                                 │
│                    │                 │                                 │
│                    │ ┌─────────────┐ │                                 │
│                    │ │  Sequencer  │ │                                 │
│                    │ │ (serverSeq) │ │                                 │
│                    │ └─────────────┘ │                                 │
│                    │                 │                                 │
│                    │ ┌─────────────┐ │                                 │
│                    │ │ Broadcaster │ │                                 │
│                    │ └─────────────┘ │                                 │
│                    └────────┬────────┘                                 │
│                             │                                          │
│                             ▼                                          │
│                    ┌─────────────────┐                                 │
│                    │    SQLite DB    │                                 │
│                    │  (Event Log)    │                                 │
│                    └─────────────────┘                                 │
│                                                                         │
└─────────────────────────────────────────────────────────────────────────┘
```

## Data Flow

### Event Creation Flow

```
Client A                         Server                           Client B
   │                               │                                  │
   │  1. User creates note         │                                  │
   │  ──────────────────►          │                                  │
   │                               │                                  │
   │  2. EVENT { event }           │                                  │
   │  ─────────────────────────────►                                  │
   │                               │                                  │
   │                               │  3. Validate (Zod)               │
   │                               │  4. Check duplicate              │
   │                               │  5. Assign serverSeq             │
   │                               │  6. Persist to SQLite            │
   │                               │                                  │
   │  7. ACK { eventId, seq }      │                                  │
   │  ◄─────────────────────────────                                  │
   │                               │                                  │
   │                               │  8. BROADCAST { event }          │
   │                               │  ─────────────────────────────────►
   │                               │                                  │
   │                               │                                  │  9. Apply event
   │                               │                                  │     to reducer
   │                               │                                  │
```

### Reconnection Flow

```
Client A                         Server
   │                               │
   │  1. Connection lost           │
   │  ✕ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─ ─│
   │                               │
   │  ... exponential backoff ...  │
   │                               │
   │  2. Reconnect                 │
   │  ─────────────────────────────►
   │                               │
   │  3. HELLO { actorId,          │
   │     lastSeenSeq: 42 }         │
   │  ─────────────────────────────►
   │                               │
   │  4. WELCOME { currentSeq: 57 }│
   │  ◄─────────────────────────────
   │                               │
   │  5. SYNC { events: [43...57], │
   │     hasMore: false }          │
   │  ◄─────────────────────────────
   │                               │
   │  6. Apply events 43-57        │
   │     to catch up               │
   │                               │
```

## Event Lifecycle

### 1. Event Creation (Client)

```typescript
// Client generates event with local ID and timestamp
const event: ClientEvent = {
  eventId: uuid(),           // Globally unique
  actorId: myActorId,        // Persistent client ID
  entityId: noteId,          // Target note ID
  type: 'CREATE',
  timestamp: Date.now(),     // Informational only
  payload: { title, content }
};
```

### 2. Event Validation (Server)

```typescript
// Zod schema validation
const result = ClientEventSchema.safeParse(event);
if (!result.success) {
  send({ type: 'ERROR', code: 'VALIDATION_ERROR', message: result.error.message });
  return;
}
```

### 3. Deduplication Check (Server)

```typescript
// Check if eventId already exists
if (eventStore.hasEvent(event.eventId)) {
  send({ type: 'ERROR', code: 'DUPLICATE_EVENT', eventId: event.eventId });
  return;
}
```

### 4. Sequence Assignment (Server)

```typescript
// Assign monotonically increasing serverSeq
const serverSeq = ++this.currentSeq;
const serverEvent: ServerEvent = { ...event, serverSeq };
```

### 5. Persistence (Server)

```typescript
// Store in SQLite with serverSeq as primary key
db.prepare('INSERT INTO events (server_seq, ...) VALUES (?, ...)')
  .run(serverSeq, event.eventId, ...);
```

### 6. Broadcast (Server)

```typescript
// Send to all connected clients except sender
for (const client of clients) {
  if (client.id !== senderId && client.isAuthenticated) {
    client.send({ type: 'BROADCAST', event: serverEvent });
  }
}
```

### 7. State Update (Client)

```typescript
// Deterministic reducer applies event
function applyEvent(state: AppState, event: ServerEvent): AppState {
  // Reject if already applied
  if (event.serverSeq <= state.lastAppliedSeq) return state;

  // Reject if out of order
  if (event.serverSeq !== state.lastAppliedSeq + 1) return state;

  // Apply based on event type
  switch (event.type) {
    case 'CREATE': return createNote(state, event);
    case 'UPDATE': return updateNote(state, event);
    case 'DELETE': return deleteNote(state, event);
  }
}
```

## Consistency Guarantees

### Total Order

The server is the single source of truth for event ordering:

```
Client A sends: [E1, E2]
Client B sends: [E3]

Server receives: E1, E3, E2
Server assigns:  E1→seq1, E3→seq2, E2→seq3

All clients apply: seq1, seq2, seq3 in order
Result: Identical state on all clients
```

### Idempotency

Events are identified by `eventId`. Applying the same event twice has no effect:

```typescript
if (appliedEventIds.has(event.eventId)) {
  return state; // No change
}
```

### Determinism

The reducer is pure and deterministic:
- Same events in same order → same state
- No external dependencies in reducer
- All data needed is in the event

## Component Details

### EventStore (SQLite)

```sql
CREATE TABLE events (
  server_seq INTEGER PRIMARY KEY,  -- Total order
  event_id TEXT UNIQUE NOT NULL,   -- Dedup key
  actor_id TEXT NOT NULL,
  entity_id TEXT NOT NULL,
  type TEXT NOT NULL,
  timestamp INTEGER NOT NULL,
  payload TEXT NOT NULL
);
```

### RateLimiter

- Sliding window algorithm
- Per-client tracking
- 100 requests per 60 seconds (configurable)
- Automatic cleanup of expired windows

### WebSocketHandler

- Client connection management
- Message routing
- Authentication state
- Broadcast coordination

## Security Architecture

```
┌──────────────────────────────────────────────────────────────┐
│                     Security Layers                          │
├──────────────────────────────────────────────────────────────┤
│                                                              │
│  1. Transport Layer                                          │
│     └── WebSocket (ws:// for demo, wss:// for production)   │
│                                                              │
│  2. Message Layer                                            │
│     ├── Size limits (64KB)                                   │
│     └── Rate limiting (100/min)                              │
│                                                              │
│  3. Validation Layer                                         │
│     ├── Zod schema validation                                │
│     └── Type checking                                        │
│                                                              │
│  4. Authentication Layer                                     │
│     └── ActorId verification                                 │
│                                                              │
│  5. Deduplication Layer                                      │
│     └── EventId uniqueness check                             │
│                                                              │
│  6. Application Layer                                        │
│     └── Content sanitization (HTML escape)                   │
│                                                              │
└──────────────────────────────────────────────────────────────┘
```

## Error Handling

### Error Codes

| Code | Description | Recovery |
|------|-------------|----------|
| `INVALID_MESSAGE` | Malformed JSON | Log and ignore |
| `VALIDATION_ERROR` | Schema validation failed | Fix message format |
| `RATE_LIMITED` | Too many requests | Backoff and retry |
| `MESSAGE_TOO_LARGE` | Exceeds size limit | Reduce message size |
| `DUPLICATE_EVENT` | Event already processed | Safe to ignore |
| `INTERNAL_ERROR` | Server error | Retry with backoff |

### Client Recovery

```typescript
// Exponential backoff for reconnection
let delay = 1000;
const MAX_DELAY = 30000;

function reconnect() {
  setTimeout(() => {
    connect();
    delay = Math.min(delay * 2, MAX_DELAY);
  }, delay);
}
```

## Performance Considerations

### Server

- SQLite with WAL mode for concurrent reads
- In-memory sequence counter (no DB query per event)
- Prepared statements for common queries
- Bounded sync batch size (1000 events)

### Client

- Bounded event ID cache (10,000 entries)
- Event log limited to last 1000 entries
- Single WebSocket connection per client
- Optimistic UI updates

## Future Improvements

1. **Conflict Resolution**: CRDT-based merging for concurrent edits
2. **Snapshots**: Periodic state snapshots to reduce sync size
3. **Partitioning**: Shard events by entity for horizontal scaling
4. **Offline Support**: IndexedDB for offline event queue
5. **End-to-End Encryption**: Client-side encryption of payloads
