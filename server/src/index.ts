import { WebSocketServer } from 'ws';
import http from 'http';
import { EventStore } from './database.js';
import { RateLimiter } from './rate-limiter.js';
import { WebSocketHandler } from './ws-handler.js';

const PORT = parseInt(process.env.PORT || '3001', 10);
const HOST = process.env.HOST || 'localhost';
const DATABASE_PATH = process.env.DATABASE_PATH || './data/events.db';

// Initialize components
const eventStore = new EventStore(DATABASE_PATH);
const rateLimiter = new RateLimiter();

// Create HTTP server for health checks and potential REST endpoints
const server = http.createServer((req, res) => {
  // CORS headers for development
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  if (req.url === '/health' && req.method === 'GET') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      status: 'ok',
      currentSeq: eventStore.getCurrentSeq(),
      timestamp: Date.now(),
    }));
    return;
  }

  if (req.url === '/state' && req.method === 'GET') {
    // Return current state snapshot (for debugging)
    const events = eventStore.getEventsAfter(0, 10000);
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({
      currentSeq: eventStore.getCurrentSeq(),
      eventCount: events.length,
      events,
    }));
    return;
  }

  res.writeHead(404, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ error: 'Not found' }));
});

// Create WebSocket server attached to HTTP server
const wss = new WebSocketServer({ server });

// Initialize WebSocket handler
const wsHandler = new WebSocketHandler(wss, eventStore, rateLimiter);

// Start server
server.listen(PORT, HOST, () => {
  console.log(`
╔═══════════════════════════════════════════════════════════╗
║           P2P Event Sync Server Started                   ║
╠═══════════════════════════════════════════════════════════╣
║  WebSocket: ws://${HOST}:${PORT}
║  Health:    http://${HOST}:${PORT}/health
║  State:     http://${HOST}:${PORT}/state
║  Database:  ${DATABASE_PATH}
╚═══════════════════════════════════════════════════════════╝
  `);
});

// Graceful shutdown
const shutdown = () => {
  console.log('\nShutting down...');

  wss.clients.forEach((client) => {
    client.close(1001, 'Server shutting down');
  });

  wss.close(() => {
    server.close(() => {
      eventStore.close();
      rateLimiter.destroy();
      console.log('Server shut down gracefully');
      process.exit(0);
    });
  });
};

process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

// Log periodic stats
setInterval(() => {
  console.log(
    `[Stats] Connected: ${wsHandler.getClientCount()}, ` +
    `Authenticated: ${wsHandler.getAuthenticatedClientCount()}, ` +
    `CurrentSeq: ${eventStore.getCurrentSeq()}`
  );
}, 30000);
