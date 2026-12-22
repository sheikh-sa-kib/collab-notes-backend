import { NextRequest } from 'next/server';
import { z } from 'zod';
import { queryOneOrNone } from '@/lib/db';
import { verifyPassword, createSession, SESSION_COOKIE_NAME, SESSION_DURATION_MS } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/errors';

const LoginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = LoginSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('Invalid email or password format', 'VALIDATION_ERROR', 400);
    }

    const { email, password } = parsed.data;

    const user = await queryOneOrNone<{
      id: string;
      email: string;
      name: string;
      password_hash: string;
      color_seed: number;
    }>(
      `SELECT id, email, name, password_hash, color_seed
       FROM users
       WHERE email = $1`,
      [email]
    );

    if (!user) {
      return errorResponse('Invalid email or password', 'UNAUTHORIZED', 401);
    }

    const isValid = await verifyPassword(user.password_hash, password);
    if (!isValid) {
      return errorResponse('Invalid email or password', 'UNAUTHORIZED', 401);
    }

    const token = await createSession(
      user.id,
      req.headers.get('user-agent'),
      req.headers.get('x-forwarded-for') || null
    );

    const res = successResponse(
      {
        user: {
          id: user.id,
          email: user.email,
          name: user.name,
          colorSeed: user.color_seed,
        },
      },
      200
    );

    res.cookies.set(SESSION_COOKIE_NAME, token, {
      httpOnly: true,
      sameSite: 'lax',
      secure: process.env.NODE_ENV === 'production',
      path: '/',
      maxAge: SESSION_DURATION_MS / 1000,
    });

    return res;
  } catch (err: any) {
    console.error('[AUTH LOGIN ERROR]', err);
    return errorResponse('Internal server error', 'INTERNAL_ERROR', 500);
  }
}
