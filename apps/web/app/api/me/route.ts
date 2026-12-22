import { NextRequest } from 'next/server';
import { getAuthUser } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/errors';

export async function GET(req: NextRequest) {
  const user = await getAuthUser();
  if (!user) {
    return errorResponse('Not authenticated', 'UNAUTHORIZED', 401);
  }

  return successResponse({ user }, 200);
}
