import { NextRequest } from 'next/server';
import { SignJWT } from 'jose';
import crypto from 'crypto';
import { getAuthUser } from '@/lib/auth';
import { successResponse, errorResponse, checkRole } from '@/lib/errors';

interface RouteContext {
  params: Promise<{ id: string }>;
}

export async function POST(req: NextRequest, context: RouteContext) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  const { id } = await context.params;
  const access = await checkRole(id, user.id, 'viewer');
  if (!access.allowed) {
    return errorResponse(access.error, access.code, access.status);
  }

  // No fallback: a guessable default secret would let anyone mint tickets for any document
  const secretString = process.env.SOCKET_TICKET_SECRET;
  if (!secretString) {
    return errorResponse('SOCKET_TICKET_SECRET is not configured', 'INTERNAL_ERROR', 500);
  }
  const secret = new TextEncoder().encode(secretString);

  const jti = crypto.randomUUID();
  const token = await new SignJWT({
    jti,
    docId: access.docId,
    userId: user.id,
    name: user.name,
    role: access.role,
  })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime('30s')
    .sign(secret);

  return successResponse({
    ticket: token,
    expiresIn: 30,
  });
}
