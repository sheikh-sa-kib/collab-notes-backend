'use client';

import React, { useState, Suspense } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import Link from 'next/link';

function SignInForm() {
  const router = useRouter();
  const searchParams = useSearchParams();
  // Same-origin paths only, or ?next= becomes an open redirect after sign-in
  const rawNext = searchParams.get('next');
  const next = rawNext && /^\/(?![/\\])/.test(rawNext) ? rawNext : '/';

  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to sign in');
      }

      router.push(next);
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  const quickSignIn = async (userEmail: string) => {
    setEmail(userEmail);
    setPassword('password123');
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: userEmail, password: 'password123' }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to sign in');
      }

      router.push(next);
      router.refresh();
    } catch (err: any) {
      setError(err.message || 'An error occurred');
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="w-full max-w-sm mx-auto my-auto py-16 px-4">
      <div className="mb-8 text-center">
        <h1 className="font-serif text-3xl font-semibold text-[#14161A] mb-2">
          Sign in to Marginalia
        </h1>
        <p className="text-[0.9375rem] text-[#4A4F58]">
          Continue to your manuscripts and notes
        </p>
      </div>

      {error && (
        <div className="mb-6 p-3 rounded-[4px] bg-[#B4402B]/10 border border-[#B4402B]/20 text-[#B4402B] text-sm">
          {error}
        </div>
      )}

      <form onSubmit={handleSubmit} className="space-y-4">
        <div>
          <label className="block text-xs font-medium text-[#4A4F58] mb-1.5 uppercase tracking-wider">
            Email
          </label>
          <input
            type="email"
            required
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="w-full h-10 px-3 rounded-[4px] bg-[#F4F5F7] border border-[#E3E5EA] text-[#14161A] text-sm focus:outline-none focus:border-[#2C4BD8] focus:bg-white transition-colors"
            placeholder="name@example.com"
          />
        </div>

        <div>
          <label className="block text-xs font-medium text-[#4A4F58] mb-1.5 uppercase tracking-wider">
            Password
          </label>
          <input
            type="password"
            required
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full h-10 px-3 rounded-[4px] bg-[#F4F5F7] border border-[#E3E5EA] text-[#14161A] text-sm focus:outline-none focus:border-[#2C4BD8] focus:bg-white transition-colors"
            placeholder="••••••••"
          />
        </div>

        <button
          type="submit"
          disabled={loading}
          className="w-full h-10 rounded-[4px] bg-[#14161A] hover:bg-[#2C4BD8] text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-50"
        >
          {loading ? 'Signing in…' : 'Sign in'}
        </button>
      </form>

      {/* Quick-switch Persona for testing & demoing */}
      <div className="mt-8 pt-6 border-t border-[#E3E5EA]">
        <p className="text-xs text-[#8A9099] mb-3 text-center">
          Quick-switch persona (seeded test accounts)
        </p>
        <div className="grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={() => quickSignIn('nadia@marginalia.local')}
            className="px-2.5 py-1.5 text-xs rounded-[4px] border border-[#E3E5EA] hover:border-[#1F7A5C] hover:bg-[#1F7A5C]/5 text-[#14161A] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <span className="w-2 h-2 rounded-full bg-[#1F7A5C]" />
            Nadia (Owner)
          </button>
          <button
            type="button"
            onClick={() => quickSignIn('rafael@marginalia.local')}
            className="px-2.5 py-1.5 text-xs rounded-[4px] border border-[#E3E5EA] hover:border-[#B4402B] hover:bg-[#B4402B]/5 text-[#14161A] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <span className="w-2 h-2 rounded-full bg-[#B4402B]" />
            Rafael (Editor)
          </button>
          <button
            type="button"
            onClick={() => quickSignIn('elena@marginalia.local')}
            className="px-2.5 py-1.5 text-xs rounded-[4px] border border-[#E3E5EA] hover:border-[#5B39A8] hover:bg-[#5B39A8]/5 text-[#14161A] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <span className="w-2 h-2 rounded-full bg-[#5B39A8]" />
            Elena (Commenter)
          </button>
          <button
            type="button"
            onClick={() => quickSignIn('marcus@marginalia.local')}
            className="px-2.5 py-1.5 text-xs rounded-[4px] border border-[#E3E5EA] hover:border-[#0F6E8C] hover:bg-[#0F6E8C]/5 text-[#14161A] flex items-center gap-1.5 transition-colors cursor-pointer"
          >
            <span className="w-2 h-2 rounded-full bg-[#0F6E8C]" />
            Marcus (Viewer)
          </button>
        </div>
      </div>

      <div className="mt-6 text-center text-xs text-[#4A4F58]">
        Don&apos;t have an account?{' '}
        <Link href="/sign-up" className="text-[#2C4BD8] hover:underline font-medium">
          Create one
        </Link>
      </div>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense fallback={<div className="text-center py-20 text-[#8A9099]">Loading…</div>}>
      <SignInForm />
    </Suspense>
  );
}
