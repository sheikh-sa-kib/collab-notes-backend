import http from 'http';
import { rooms } from './rooms';
import type { Role } from '@marginalia/shared';

const INTERNAL_API_SECRET = process.env.INTERNAL_API_SECRET || '';

export async function handleRevokeRequest(
  req: http.IncomingMessage,
  res: http.ServerResponse
): Promise<void> {
  const secret = req.headers['x-internal-secret'];
  if (!secret || secret !== INTERNAL_API_SECRET) {
    res.writeHead(401, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ success: false, error: 'Unauthorized internal call' }));
    return;
  }

  let body = '';
  req.on('data', (chunk) => {
    body += chunk;
  });

  req.on('end', () => {
    try {
      const payload = JSON.parse(body || '{}') as {
        docId?: string;
        userId?: string;
        newRole?: Role | null;
      };

      if (!payload.docId || !payload.userId) {
        res.writeHead(400, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ success: false, error: 'docId and userId required' }));
        return;
      }

      const result = rooms.revokeUser(payload.docId, payload.userId, payload.newRole || null);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: true, ...result }));
    } catch (err: any) {
      res.writeHead(500, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ success: false, error: err.message }));
    }
  });
}
