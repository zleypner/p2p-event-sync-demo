# P2P Event Sync Demo

A real-time event-driven synchronization demo where multiple clients converge on shared state (notes) using WebSockets.

## Features

- Real-time sync across multiple browser windows
- Event-driven architecture with deterministic state updates
- Server-assigned total ordering (serverSeq)
- Automatic reconnection with exponential backoff
- Event deduplication and idempotency
- SQLite persistence for event log
- Rate limiting and message size validation

## Quick Start

```bash
# Install all dependencies
npm install
cd shared && npm install && npm run build && cd ..
cd server && npm install && cd ..
cd client && npm install && cd ..

# Run the app (server + client concurrently)
npm run dev
```

Open http://localhost:3000 in multiple browser windows to see sync in action.

## Project Structure

```
p2p-event-sync-demo/
├── shared/           # Shared types, schemas, and reducer
│   └── src/
│       ├── protocol.ts    # Zod schemas and TypeScript types
│       ├── reducer.ts     # Deterministic state reducer
│       └── index.ts       # Exports
├── server/           # WebSocket server (Node.js + TypeScript)
│   └── src/
│       ├── index.ts       # Server entry point
│       ├── database.ts    # SQLite event store
│       ├── ws-handler.ts  # WebSocket connection handler
│       └── rate-limiter.ts
├── client/           # React + TypeScript frontend
│   └── src/
│       ├── App.tsx
│       ├── hooks/         # useWebSocket, useActorId
│       └── components/    # UI components
└── docs/             # Architecture documentation
```

## Protocol Summary

### Client-to-Server Messages

| Message | Purpose |
|---------|---------|
| `HELLO { actorId, lastSeenSeq }` | Client authentication and resync request |
| `EVENT { event }` | Submit a new event |

### Server-to-Client Messages

| Message | Purpose |
|---------|---------|
| `WELCOME { serverTime, currentSeq }` | Response to HELLO |
| `SYNC { events, hasMore }` | Missed events since lastSeenSeq |
| `BROADCAST { event }` | New event from another client |
| `ACK { eventId, serverSeq }` | Event acceptance confirmation |
| `ERROR { code, message }` | Error notification |

### Event Structure

```typescript
interface Event {
  eventId: string;      // UUID, globally unique
  actorId: string;      // Client ID
  entityId: string;     // Note ID
  type: 'CREATE' | 'UPDATE' | 'DELETE';
  timestamp: number;    // Client timestamp (informational only)
  serverSeq: number;    // Server-assigned sequence (total order)
  payload: { title: string; content: string };
}
```

## Consistency Model

**Server-assigned total order**: The server assigns a monotonically increasing `serverSeq` to each accepted event. Clients apply events strictly in `serverSeq` order. This ensures all clients converge to the same state regardless of when they receive events.

Key guarantees:
- Events are applied in a deterministic order
- Client timestamps are never trusted for ordering
- Duplicate events are detected by `eventId`
- Out-of-order events are rejected or queued

## Fault Tolerance

### Reconnection
- Automatic reconnection with exponential backoff (1s → 30s max)
- On reconnect, client sends `HELLO` with `lastSeenSeq`
- Server sends `SYNC` with all events since that sequence

### Deduplication
- Server tracks all `eventId`s in the event log
- Duplicate events return `DUPLICATE_EVENT` error
- Client maintains bounded cache of applied `eventId`s

### Out-of-Order Handling
- Server assigns strict ordering via `serverSeq`
- Reducer rejects events that skip sequence numbers
- Events must be applied in exact order

## Security Notes

### Implemented Protections

1. **Input Validation**: All messages validated with Zod schemas
2. **Rate Limiting**: 100 requests per minute per client
3. **Message Size Limits**: 64KB max per message
4. **Deduplication**: Prevents replay attacks
5. **Content Sanitization**: UI escapes HTML in user content

### Threat Model (Demo-Level)

| Threat | Status | Notes |
|--------|--------|-------|
| ActorId Spoofing | Mitigated | Server validates actorId matches authenticated session |
| Replay Attacks | Mitigated | EventId deduplication |
| Event Flooding | Mitigated | Rate limiting |
| Data Tampering | Partial | Zod validation, but no cryptographic integrity |
| DoS | Basic | Message size limits, rate limiting |

### Production Gaps

For production use, add:
- TLS/WSS for encrypted transport
- Proper authentication (JWT, sessions)
- Cryptographic event signing
- Persistent rate limit storage
- More sophisticated anti-abuse measures

## Running Tests

```bash
# Run all unit tests
npm test

# Run integration tests
npm run test:integration

# Run tests for specific package
npm run test:shared
npm run test:server
```

## API Endpoints

- `ws://localhost:3001` - WebSocket endpoint
- `GET /health` - Health check
- `GET /state` - Debug endpoint showing all events

## Configuration

Copy `.env.example` to `.env`:

```bash
PORT=3001
HOST=localhost
DATABASE_PATH=./data/events.db
VITE_WS_URL=ws://localhost:3001
```

## Demo Instructions

1. Start the app: `npm run dev`
2. Open http://localhost:3000 in 2+ browser windows
3. Create notes in one window - they appear in all windows
4. Edit or delete notes - changes sync in real-time
5. Close a window, make changes, reopen - it syncs missed events
6. Click "Debug" button to see event log

## Architecture Docs

See [docs/architecture.md](docs/architecture.md) for detailed architecture diagrams and event lifecycle explanation.
