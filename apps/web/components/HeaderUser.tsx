'use client';

import React, { useEffect, useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { colorForSeed } from '@marginalia/shared';
import { LogOut } from 'lucide-react';

interface User {
  id: string;
  name: string;
  email: string;
  colorSeed: number;
}

export function HeaderUser() {
  const router = useRouter();
  const [user, setUser] = useState<User | null>(null);
  const [loaded, setLoaded] = useState(false);

  useEffect(() => {
    fetch('/api/me')
      .then((res) => (res.ok ? res.json() : null))
      .then((json) => {
        if (json?.data?.user) {
          setUser(json.data.user);
        }
      })
      .catch(() => {})
      .finally(() => setLoaded(true));
  }, []);

  const handleLogout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUser(null);
    router.push('/sign-in');
    router.refresh();
  };

  if (!loaded) {
    return <div className="w-16 h-6" />;
  }

  if (!user) {
    return (
      <Link
        href="/sign-in"
        className="text-[#4A4F58] hover:text-[#14161A] text-xs font-medium px-2.5 py-1 rounded-[4px] border border-[#E3E5EA] hover:border-[#14161A] transition-colors"
      >
        Sign in
      </Link>
    );
  }

  const color = colorForSeed(user.colorSeed);

  return (
    <div className="flex items-center gap-3 text-xs">
      <div className="flex items-center gap-1.5 text-[#14161A]">
        <span
          style={{ backgroundColor: color }}
          className="w-4 h-4 rounded-full text-white text-[9px] font-bold flex items-center justify-center"
        >
          {user.name.charAt(0).toUpperCase()}
        </span>
        <span className="font-medium truncate max-w-[120px]">{user.name}</span>
      </div>
      <button
        type="button"
        onClick={handleLogout}
        title="Sign out"
        className="text-[#8A9099] hover:text-[#B4402B] p-1 rounded-xs transition-colors cursor-pointer"
        aria-label="Sign out"
      >
        <LogOut className="w-3.5 h-3.5" />
      </button>
    </div>
  );
}
