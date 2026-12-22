'use client';

import React, { useState } from 'react';
import { useRouter } from 'next/navigation';
import { Plus } from 'lucide-react';

export function NewNoteButton() {
  const router = useRouter();
  const [loading, setLoading] = useState(false);

  const handleCreate = async () => {
    setLoading(true);
    try {
      const res = await fetch('/api/documents', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ title: 'Untitled' }),
      });

      const json = await res.json();
      if (!res.ok) {
        throw new Error(json.error || 'Failed to create note');
      }

      if (json.data?.slug) {
        router.push(`/d/${json.data.slug}`);
      }
    } catch (err) {
      console.error('Failed to create document:', err);
      alert('Failed to create new document. Please try again.');
      setLoading(false);
    }
  };

  return (
    <button
      type="button"
      onClick={handleCreate}
      disabled={loading}
      className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-[4px] bg-[#14161A] hover:bg-[#2C4BD8] text-white text-sm font-medium transition-colors cursor-pointer disabled:opacity-60 shadow-xs"
    >
      <Plus className="w-3.5 h-3.5" />
      <span>{loading ? 'Creating…' : 'New note'}</span>
    </button>
  );
}
