'use client';

import React, { useCallback, useEffect, useState } from 'react';
import type * as Y from 'yjs';
import { History } from 'lucide-react';
import { restoreInto } from '@/lib/collab/versions';

interface Version {
  id: string;
  label: string | null;
  byteSize: number;
  createdAt: string;
  createdBy: string | null;
}

interface Props {
  docId: string;
  ydoc: Y.Doc | null;
  canRestore: boolean;
}

/** Restore points: auto-saved at every compaction, plus manual "Save version". */
export function VersionHistory({ docId, ydoc, canRestore }: Props) {
  const [open, setOpen] = useState(false);
  const [versions, setVersions] = useState<Version[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    const res = await fetch(`/api/documents/${docId}/versions`);
    const body = await res.json();
    if (!res.ok) return setError(body.error ?? 'Could not load history');
    setVersions(body.data.versions);
  }, [docId]);

  useEffect(() => {
    if (open) void load();
  }, [open, load]);

  const save = async (label: string) => {
    const res = await fetch(`/api/documents/${docId}/versions`, {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ label }),
    });
    if (!res.ok) throw new Error((await res.json()).error ?? 'Could not save version');
  };

  const restore = async (v: Version) => {
    if (!ydoc) return;
    setBusy(v.id);
    setError(null);
    try {
      await save('Before restore'); // so the restore itself can be undone from this list
      const res = await fetch(`/api/documents/${docId}/versions/${v.id}`);
      const body = await res.json();
      if (!res.ok) throw new Error(body.error ?? 'Could not load version');
      restoreInto(ydoc, Uint8Array.from(atob(body.data.state), (c) => c.charCodeAt(0)));
      setConfirmId(null);
      await load();
    } catch (e) {
      setError((e as Error).message);
    } finally {
      setBusy(null);
    }
  };

  return (
    <div className="relative">
      <button
        type="button"
        aria-expanded={open}
        aria-controls="version-history"
        onClick={() => setOpen((o) => !o)}
        className="text-xs text-[#4A4F58] hover:text-[#2C4BD8] font-medium flex items-center gap-1.5 px-2.5 py-1 rounded-[4px] border border-[#E3E5EA] hover:border-[#2C4BD8] transition-colors"
      >
        <History className="w-3.5 h-3.5" aria-hidden="true" />
        <span>History</span>
      </button>

      {open && (
        <section
          id="version-history"
          aria-label="Version history"
          className="absolute right-0 top-9 z-20 w-80 max-w-[90vw] bg-white border border-[#E3E5EA] rounded-[4px] shadow-sm p-3 text-xs text-[#4A4F58]"
        >
          <div className="flex items-center justify-between mb-2">
            <h2 className="font-semibold text-[#14161A]">Restore points</h2>
            {canRestore && (
              <button
                type="button"
                disabled={busy !== null}
                onClick={async () => {
                  setBusy('save');
                  try {
                    await save('Saved by hand');
                    await load();
                  } catch (e) {
                    setError((e as Error).message);
                  } finally {
                    setBusy(null);
                  }
                }}
                className="text-[#2C4BD8] hover:underline disabled:opacity-50"
              >
                {busy === 'save' ? 'Saving…' : 'Save version'}
              </button>
            )}
          </div>

          {error && <p role="alert" className="mb-2 text-[#B3261E]">{error}</p>}
          {versions === null && !error && <p>Loading…</p>}
          {versions?.length === 0 && (
            <p>No restore points yet. One is saved automatically as the document grows, or use “Save version”.</p>
          )}

          <ul className="max-h-72 overflow-y-auto divide-y divide-[#E3E5EA]">
            {versions?.map((v) => (
              <li key={v.id} className="py-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="text-[#14161A]">{v.label ?? 'Restore point'}</div>
                    <time dateTime={v.createdAt} className="text-[#8A9099]">
                      {new Date(v.createdAt).toLocaleString()}
                      {v.createdBy ? ` · ${v.createdBy}` : ''}
                    </time>
                  </div>
                  {canRestore && confirmId !== v.id && (
                    <button type="button" onClick={() => setConfirmId(v.id)} className="text-[#2C4BD8] hover:underline">
                      Restore
                    </button>
                  )}
                </div>
                {confirmId === v.id && (
                  <div className="mt-2 flex items-center gap-3">
                    <span>Replace the document for everyone?</span>
                    <button
                      type="button"
                      disabled={busy !== null}
                      onClick={() => restore(v)}
                      className="font-semibold text-[#2C4BD8] hover:underline disabled:opacity-50"
                    >
                      {busy === v.id ? 'Restoring…' : 'Yes, restore'}
                    </button>
                    <button type="button" onClick={() => setConfirmId(null)} className="hover:underline">
                      Cancel
                    </button>
                  </div>
                )}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}
