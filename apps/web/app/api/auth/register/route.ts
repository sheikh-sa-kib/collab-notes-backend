import { NextRequest } from 'next/server';
import { z } from 'zod';
import { queryOne, queryOneOrNone } from '@/lib/db';
import { hashPassword, createSession, SESSION_COOKIE_NAME, SESSION_DURATION_MS } from '@/lib/auth';
import { successResponse, errorResponse } from '@/lib/errors';

const RegisterSchema = z.object({
  email: z.string().email(),
  name: z.string().trim().min(1).max(60), // users.name CHECKs btrim length
  password: z.string().min(6),
});

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const parsed = RegisterSchema.safeParse(body);
    if (!parsed.success) {
      return errorResponse('Invalid input fields', 'VALIDATION_ERROR', 400);
    }

    const { email, name, password } = parsed.data;

    const existing = await queryOneOrNone(`SELECT id FROM users WHERE email = $1`, [email]);
    if (existing) {
      return errorResponse('An account with this email already exists', 'VALIDATION_ERROR', 409);
    }

    const passwordHash = await hashPassword(password);
    const colorSeed = Math.floor(Math.random() * 8);

    let user: { id: string; email: string; name: string; color_seed: number };
    try {
      user = await queryOne(
        `INSERT INTO users (email, name, password_hash, color_seed)
         VALUES ($1, $2, $3, $4)
         RETURNING id, email, name, color_seed`,
        [email, name, passwordHash, colorSeed]
      );
    } catch (err: any) {
      // A concurrent sign-up can pass the check above; the unique index decides
      if (err?.code === '23505') {
        return errorResponse('An account with this email already exists', 'VALIDATION_ERROR', 409);
      }
      throw err;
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
      201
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
    console.error('[AUTH REGISTER ERROR]', err);
    return errorResponse('Internal server error', 'INTERNAL_ERROR', 500);
  }
}
