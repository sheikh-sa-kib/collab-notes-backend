import http from 'http';
import { WebSocketServer, WebSocket } from 'ws';
import dotenv from 'dotenv';
import path from 'path';
import { verifySocketTicket, db } from './auth';
import { rooms } from './rooms';
import { metrics } from './metrics';
import { handleRevokeRequest } from './revoke';

dotenv.config({ path: path.resolve(process.cwd(), '../../.env') });
dotenv.config({ path: path.resolve(process.cwd(), '.env') });
dotenv.config();

const PORT = parseInt(process.env.PORT || '4100', 10);
// /metrics and /debug/rooms name documents and users; a hosted server is reachable by anyone
const exposeDiagnostics = process.env.NODE_ENV !== 'production';

const server = http.createServer((req, res) => {
  const url = new URL(req.url || '/', `http://${req.headers.host}`);

  if (req.method === 'GET' && url.pathname === '/healthz') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ status: 'ok', timestamp: new Date().toISOString() }));
    return;
  }

  if (req.method === 'GET' && url.pathname === '/metrics' && exposeDiagnostics) {
    res.writeHead(200, { 'Content-Type': 'text/plain; version=0.0.4' });
    res.end(metrics.formatPrometheus());
    return;
  }

  if (req.method === 'GET' && url.pathname === '/debug/rooms' && exposeDiagnostics) {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(rooms.getDebugInfo(), null, 2));
    return;
  }

  if (req.method === 'POST' && url.pathname === '/internal/revoke') {
    handleRevokeRequest(req, res);
    return;
  }

  res.writeHead(404, { 'Content-Type': 'text/plain' });
  res.end('Not Found');
});

// maxPayload enforces the 256KB frame cap (TechSpec §10) before ws buffers the frame; the
// library default is 100MB per message.
const wss = new WebSocketServer({ noServer: true, maxPayload: 256 * 1024 });

wss.on('connection', (ws: WebSocket, req: http.IncomingMessage, { docId, auth }: any) => {
  let closed = false;
  let currentRoom: any = null;
  // y-websocket sends SyncStep1 the moment the socket opens, while a cold room is still loading
  // from Postgres. Queue those frames: dropping them means the client never gets SyncStep2
  // (the document) and never reaches "synced".
  const queued: Uint8Array[] = [];
  const handle = (bytes: Uint8Array) => {
    // Malformed frames throw while decoding; unhandled, the rejection would crash the server
    currentRoom.handleMessage(ws, bytes).catch((err: unknown) => {
      console.error('[SOCKET MESSAGE ERROR]', err);
    });
  };

  ws.on('message', (message: Buffer) => {
    const bytes = new Uint8Array(message);
    if (currentRoom) handle(bytes);
    else queued.push(bytes);
  });

  const onClose = () => {
    closed = true;
    if (currentRoom) {
      currentRoom.removeConnection(ws);
      if (currentRoom.conns.size === 0) {
        rooms.scheduleGc(docId);
      }
    }
  };

  ws.on('close', onClose);

  rooms.getOrCreate(docId).then((room) => {
    if (closed || ws.readyState === WebSocket.CLOSING || ws.readyState === WebSocket.CLOSED) {
      if (room.conns.size === 0) {
        rooms.scheduleGc(docId);
      }
      return;
    }
    currentRoom = room;
    room.addConnection(ws, auth);
    for (const bytes of queued.splice(0)) handle(bytes);
  }).catch((err) => {
    console.error(`[ROOM GET ERROR] Doc ${docId}:`, err);
    ws.close(1011, 'Internal Server Error');
  });
});

server.on('upgrade', async (request, socket, head) => {
  try {
    const url = new URL(request.url || '', `http://${request.headers.host}`);
    const match = url.pathname.match(/^\/doc\/([a-f0-9-]+)$/i);

    if (!match) {
      socket.write('HTTP/1.1 400 Bad Request\r\n\r\n');
      socket.destroy();
      return;
    }

    const docId = match[1];
    const ticket = url.searchParams.get('ticket');

    if (!ticket) {
      socket.write('HTTP/1.1 401 Unauthorized\r\n\r\n');
      socket.destroy();
      return;
    }

    const verification = await verifySocketTicket(ticket, docId);
    if (!verification.auth) {
      console.warn(`[SOCKET UPGRADE DENIED] Doc ${docId}: ${verification.reason}`);
      socket.write(`HTTP/1.1 ${verification.closeCode === 4403 ? '403 Forbidden' : '401 Unauthorized'}\r\n\r\n`);
      socket.destroy();
      return;
    }

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, request, { docId, auth: verification.auth });
    });
  } catch (err) {
    console.error('[UPGRADE ERROR]', err);
    socket.write('HTTP/1.1 500 Internal Server Error\r\n\r\n');
    socket.destroy();
  }
});

// Graceful Shutdown (T10.1 & Rules §4)
async function shutdown(signal: string) {
  console.log(`[SYNC SERVER] ${signal} received. Initiating graceful shutdown...`);
  server.close(() => {
    console.log('[SYNC SERVER] HTTP server closed.');
  });

  try {
    // Flush all dirty rooms to Postgres before exit
    await rooms.flushAll();
    console.log('[SYNC SERVER] All dirty rooms flushed.');

    // Close all connected sockets with 1001 (Going away)
    for (const client of wss.clients) {
      client.close(1001, 'Server going away');
    }

    await db.end();
    console.log('[SYNC SERVER] Database pool closed.');
    process.exit(0);
  } catch (err) {
    console.error('[SYNC SHUTDOWN ERROR]', err);
    process.exit(1);
  }
}

process.on('SIGTERM', () => shutdown('SIGTERM'));
process.on('SIGINT', () => shutdown('SIGINT'));

server.listen(PORT, () => {
  console.log(`[SYNC SERVER] Listening on http://localhost:${PORT}`);
});

export { server, wss };
