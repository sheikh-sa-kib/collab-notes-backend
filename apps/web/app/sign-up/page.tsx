'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import Link from 'next/link';

export default function SignUpPage() {
  const router = useRouter();

  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setLoading(true);

    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name, email, password }),
      });

      const data = await res.json();
      if (!res.ok) {
        throw new Error(data.error || 'Failed to register');
      }

      router.push('/');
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
          Create an account
        </h1>
        <p className="text-[0.9375rem] text-[#4A4F58]">
          Start writing collaboratively in Marginalia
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
            Your name
          </label>
          <input
            type="text"
            required
            value={name}
            onChange={(e) => setName(e.target.value)}
            className="w-full h-10 px-3 rounded-[4px] bg-[#F4F5F7] border border-[#E3E5EA] text-[#14161A] text-sm focus:outline-none focus:border-[#2C4BD8] focus:bg-white transition-colors"
            placeholder="Nadia"
          />
        </div>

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
            Password (at least 8 characters)
          </label>
          <input
            type="password"
            required
            minLength={8}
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
          {loading ? 'Creating account…' : 'Create account'}
        </button>
      </form>

      <div className="mt-6 text-center text-xs text-[#4A4F58]">
        Already have an account?{' '}
        <Link href="/sign-in" className="text-[#2C4BD8] hover:underline font-medium">
          Sign in
        </Link>
      </div>
    </div>
  );
}
