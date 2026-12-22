'use client';

import React, { useState, useEffect, useRef } from 'react';
import Link from 'next/link';
import { Search as SearchIcon, Loader2, FileText } from 'lucide-react';
import { formatDistanceToNow } from 'date-fns';

interface SearchResult {
  id: string;
  slug: string;
  title: string;
  headline: string;
  role: string;
  updated_at: string;
}

export default function SearchPage() {
  const [query, setQuery] = useState('');
  const [results, setResults] = useState<SearchResult[]>([]);
  const [loading, setLoading] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const inputRef = useRef<HTMLInputElement>(null);

  // Keyboard shortcut '/' to focus search input
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement !== inputRef.current) {
        e.preventDefault();
        inputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  // Debounced search query
  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setHasSearched(false);
      return;
    }

    setLoading(true);
    const timer = setTimeout(async () => {
      try {
        const res = await fetch(`/api/search?q=${encodeURIComponent(trimmed)}`);
        const json = await res.json();
        if (res.ok && json.data) {
          setResults(json.data);
        } else {
          setResults([]);
        }
      } catch (err) {
        console.error('Search request failed:', err);
        setResults([]);
      } finally {
        setLoading(false);
        setHasSearched(true);
      }
    }, 200);

    return () => clearTimeout(timer);
  }, [query]);

  return (
    <div className="w-full max-w-[1040px] mx-auto px-6 py-12 flex-1">
      {/* Search Input Well */}
      <div className="relative mb-8">
        <div className="absolute inset-y-0 left-0 pl-3.5 flex items-center pointer-events-none text-[#8A9099]">
          <SearchIcon className="w-4 h-4" />
        </div>
        <input
          ref={inputRef}
          type="text"
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search notes across titles and contents… (press / to focus)"
          aria-label="Search query"
          autoFocus
          className="w-full h-12 pl-10 pr-10 rounded-[6px] bg-[#F4F5F7] border border-[#E3E5EA] text-[#14161A] text-base placeholder:text-[#8A9099] focus:outline-none focus:border-[#2C4BD8] focus:bg-white transition-all shadow-xs"
        />
        {loading && (
          <div className="absolute inset-y-0 right-0 pr-3.5 flex items-center text-[#8A9099]">
            <Loader2 className="w-4 h-4 animate-spin" />
          </div>
        )}
      </div>

      {/* Results List */}
      <div>
        {query.trim() === '' ? (
          <div className="py-16 text-center text-[#8A9099] font-serif italic text-base">
            Type to search your notes and manuscripts
          </div>
        ) : hasSearched && results.length === 0 && !loading ? (
          <div className="py-16 text-center text-[#8A9099] font-serif italic text-base">
            No notes found matching &ldquo;{query}&rdquo;
          </div>
        ) : (
          <div className="divide-y divide-[#E3E5EA]">
            {results.map((item) => {
              const timeAgo = formatDistanceToNow(new Date(item.updated_at), { addSuffix: true });
              return (
                <Link
                  key={item.id}
                  href={`/d/${item.slug}`}
                  className="group block py-5 px-2 -mx-2 rounded-[4px] hover:bg-[#F4F5F7]/60 transition-colors"
                >
                  <div className="flex items-center justify-between gap-4 mb-1">
                    <h2 className="font-serif text-lg font-medium text-[#14161A] group-hover:text-[#2C4BD8] transition-colors flex items-center gap-2">
                      <FileText className="w-4 h-4 text-[#8A9099] shrink-0" />
                      <span>{item.title || 'Untitled'}</span>
                    </h2>
                    <span className="text-xs text-[#8A9099] font-sans shrink-0">{timeAgo}</span>
                  </div>

                  {/* Headline Excerpt with Highlighted Keywords */}
                  <div
                    className="text-[0.9375rem] text-[#4A4F58] font-serif italic leading-relaxed max-w-[68ch] pl-6 [&_b]:bg-[rgba(44,75,216,0.12)] [&_b]:text-[#14161A] [&_b]:font-semibold [&_b]:px-0.5 [&_b]:rounded-xs"
                    dangerouslySetInnerHTML={{ __html: item.headline || '…' }}
                  />
                </Link>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}
