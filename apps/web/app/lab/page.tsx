'use client';

import React, { useState, useEffect, useRef } from 'react';
import * as Y from 'yjs';
import { Wifi, WifiOff, Play, RefreshCw, AlertTriangle, CheckCircle2, ArrowRightLeft } from 'lucide-react';

interface OpLogEntry {
  id: string;
  time: string;
  client: 'A' | 'B';
  author: string;
  color: string;
  byteSize: number;
  textSnippet: string;
}

export default function SplitBrainLabPage() {
  // In-memory headless Y.Docs for Client A and Client B
  const docARef = useRef<Y.Doc | null>(null);
  const docBRef = useRef<Y.Doc | null>(null);

  // Connection toggles
  const [onlineA, setOnlineA] = useState(true);
  const [onlineB, setOnlineB] = useState(true);

  // Content text states
  const [textA, setTextA] = useState('');
  const [textB, setTextB] = useState('');

  // Metrics
  const [vectorA, setVectorA] = useState<string>('{}');
  const [vectorB, setVectorB] = useState<string>('{}');
  const [bytesA, setBytesA] = useState(0);
  const [bytesB, setBytesB] = useState(0);

  // Operation log
  const [opLog, setOpLog] = useState<OpLogEntry[]>([]);

  // LWW comparison state
  const [lwwText, setLwwText] = useState<string>('');
  const [lwwLost, setLwwLost] = useState<number>(0);

  // Initialize docs
  useEffect(() => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();
    docA.clientID = 101;
    docB.clientID = 102;

    docARef.current = docA;
    docBRef.current = docB;

    const initialSeed = 'The quick brown fox jumps over the lazy dog.';
    docA.getText('content').insert(0, initialSeed);
    docB.getText('content').insert(0, initialSeed);

    setTextA(initialSeed);
    setTextB(initialSeed);
    setLwwText(initialSeed);

    updateStats();

    return () => {
      docA.destroy();
      docB.destroy();
    };
  }, []);

  const updateStats = () => {
    if (!docARef.current || !docBRef.current) return;

    const vA = Y.encodeStateVector(docARef.current);
    const vB = Y.encodeStateVector(docBRef.current);
    const stateA = Y.encodeStateAsUpdate(docARef.current);
    const stateB = Y.encodeStateAsUpdate(docBRef.current);

    // Format state vector map
    const mapA: Record<number, number> = {};
    const decA = Y.decodeStateVector(vA);
    decA.forEach((clock, client) => {
      mapA[client] = clock;
    });

    const mapB: Record<number, number> = {};
    const decB = Y.decodeStateVector(vB);
    decB.forEach((clock, client) => {
      mapB[client] = clock;
    });

    setVectorA(JSON.stringify(mapA));
    setVectorB(JSON.stringify(mapB));
    setBytesA(stateA.byteLength);
    setBytesB(stateB.byteLength);
  };

  const syncNodes = () => {
    if (!docARef.current || !docBRef.current) return;

    // Bidirectional exchange
    const vA = Y.encodeStateVector(docARef.current);
    const vB = Y.encodeStateVector(docBRef.current);

    const diffToB = Y.encodeStateAsUpdate(docARef.current, vB);
    const diffToA = Y.encodeStateAsUpdate(docBRef.current, vA);

    if (diffToB.byteLength > 0) {
      Y.applyUpdate(docBRef.current, diffToB, 'network');
    }
    if (diffToA.byteLength > 0) {
      Y.applyUpdate(docARef.current, diffToA, 'network');
    }

    const resA = docARef.current.getText('content').toString();
    const resB = docBRef.current.getText('content').toString();

    setTextA(resA);
    setTextB(resB);
    updateStats();

    setOpLog((prev) => [
      {
        id: crypto.randomUUID(),
        time: new Date().toLocaleTimeString(),
        client: 'A',
        author: 'Network Sync',
        color: '#2C4BD8',
        byteSize: diffToA.byteLength + diffToB.byteLength,
        textSnippet: 'Bidirectional state vector cross-merge applied. Docs converged.',
      },
      ...prev.slice(0, 40),
    ]);
  };

  const handleEditA = (newVal: string) => {
    if (!docARef.current) return;
    const ytext = docARef.current.getText('content');
    const oldVal = ytext.toString();

    ytext.delete(0, oldVal.length);
    ytext.insert(0, newVal);
    setTextA(newVal);

    setOpLog((prev) => [
      {
        id: crypto.randomUUID(),
        time: new Date().toLocaleTimeString(),
        client: 'A',
        author: 'Nadia',
        color: '#1F7A5C',
        byteSize: newVal.length,
        textSnippet: newVal.slice(0, 45) + (newVal.length > 45 ? '…' : ''),
      },
      ...prev.slice(0, 40),
    ]);

    // If both online, sync immediately
    if (onlineA && onlineB && docBRef.current) {
      const update = Y.encodeStateAsUpdate(docARef.current, Y.encodeStateVector(docBRef.current));
      Y.applyUpdate(docBRef.current, update, 'network');
      setTextB(docBRef.current.getText('content').toString());
    }

    updateStats();
  };

  const handleEditB = (newVal: string) => {
    if (!docBRef.current) return;
    const ytext = docBRef.current.getText('content');
    const oldVal = ytext.toString();

    ytext.delete(0, oldVal.length);
    ytext.insert(0, newVal);
    setTextB(newVal);

    setOpLog((prev) => [
      {
        id: crypto.randomUUID(),
        time: new Date().toLocaleTimeString(),
        client: 'B',
        author: 'Rafael',
        color: '#B4402B',
        byteSize: newVal.length,
        textSnippet: newVal.slice(0, 45) + (newVal.length > 45 ? '…' : ''),
      },
      ...prev.slice(0, 40),
    ]);

    // If both online, sync immediately
    if (onlineA && onlineB && docARef.current) {
      const update = Y.encodeStateAsUpdate(docBRef.current, Y.encodeStateVector(docARef.current));
      Y.applyUpdate(docARef.current, update, 'network');
      setTextA(docARef.current.getText('content').toString());
    }

    updateStats();
  };

  // Scripted Scenario C2 Conflict
  const triggerConflictScript = () => {
    if (!docARef.current || !docBRef.current) return;

    // 1. Disconnect both
    setOnlineA(false);
    setOnlineB(false);

    // 2. Base text
    const base = 'The quick brown fox jumps over the lazy dog.';
    docARef.current.getText('content').delete(0, docARef.current.getText('content').length);
    docARef.current.getText('content').insert(0, base);

    docBRef.current.getText('content').delete(0, docBRef.current.getText('content').length);
    docBRef.current.getText('content').insert(0, base);

    // 3. Concurrent edits offline
    // A replaces "jumps" with "swiftly leaps"
    docARef.current.getText('content').delete(20, 5);
    docARef.current.getText('content').insert(20, 'swiftly leaps');
    const editA = docARef.current.getText('content').toString();
    setTextA(editA);

    // B replaces "jumps" with "gracefully springs"
    docBRef.current.getText('content').delete(20, 5);
    docBRef.current.getText('content').insert(20, 'gracefully springs');
    const editB = docBRef.current.getText('content').toString();
    setTextB(editB);

    // 4. Naive LWW comparison: whichever arrived last completely overwrites A
    setLwwText('The quick brown fox gracefully springs over the lazy dog.');
    setLwwLost(13); // "swiftly leaps" is 13 chars destroyed

    updateStats();

    setOpLog((prev) => [
      {
        id: crypto.randomUUID(),
        time: new Date().toLocaleTimeString(),
        client: 'B',
        author: 'Rafael',
        color: '#B4402B',
        byteSize: 18,
        textSnippet: 'Offline replace "jumps" → "gracefully springs"',
      },
      {
        id: crypto.randomUUID(),
        time: new Date().toLocaleTimeString(),
        client: 'A',
        author: 'Nadia',
        color: '#1F7A5C',
        byteSize: 13,
        textSnippet: 'Offline replace "jumps" → "swiftly leaps"',
      },
      ...prev.slice(0, 40),
    ]);
  };

  const isConverged = textA === textB;

  return (
    <div className="w-full max-w-[1280px] mx-auto px-6 py-8 flex-1 flex flex-col">
      {/* Header */}
      <div className="flex flex-col md:flex-row md:items-center justify-between pb-6 mb-6 border-b border-[#E3E5EA] gap-4">
        <div>
          <div className="flex items-center gap-2 mb-1">
            <span className="font-mono text-xs font-semibold px-2 py-0.5 rounded-[4px] bg-[#2C4BD8]/10 text-[#2C4BD8]">
              SPLIT BRAIN LAB
            </span>
            <span className="text-xs text-[#8A9099]">TechSpec §11 Interactive Verification</span>
          </div>
          <h1 className="font-serif text-2xl font-bold text-[#14161A]">
            Deterministic CRDT Convergence Simulator
          </h1>
          <p className="text-sm text-[#4A4F58] mt-0.5">
            Test concurrent offline divergence, vector clocks, and compare against Naive Last-Write-Wins.
          </p>
        </div>

        {/* Global Actions */}
        <div className="flex items-center gap-2.5">
          <button
            type="button"
            onClick={triggerConflictScript}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-[4px] bg-[#F4F5F7] hover:bg-[#E3E5EA] text-[#14161A] text-xs font-medium border border-[#E3E5EA] transition-colors cursor-pointer"
          >
            <Play className="w-3.5 h-3.5 text-[#8A5A00]" />
            <span>Scripted Conflict (C2)</span>
          </button>

          <button
            type="button"
            onClick={() => {
              setOnlineA(true);
              setOnlineB(true);
              syncNodes();
            }}
            className="flex items-center gap-1.5 px-3.5 py-1.5 rounded-[4px] bg-[#14161A] hover:bg-[#2C4BD8] text-white text-xs font-medium transition-colors cursor-pointer shadow-xs"
          >
            <ArrowRightLeft className="w-3.5 h-3.5" />
            <span>Reconnect & Sync</span>
          </button>
        </div>
      </div>

      {/* Convergence Status Bar */}
      <div
        className={`mb-6 p-3 rounded-[6px] border text-xs flex items-center justify-between transition-colors ${
          isConverged
            ? 'bg-[#1F7A5C]/10 border-[#1F7A5C]/20 text-[#1F7A5C]'
            : 'bg-[#8A5A00]/10 border-[#8A5A00]/20 text-[#8A5A00]'
        }`}
      >
        <div className="flex items-center gap-2 font-medium">
          {isConverged ? (
            <>
              <CheckCircle2 className="w-4 h-4" />
              <span>Documents Converged: Both state vectors reflect identical content.</span>
            </>
          ) : (
            <>
              <AlertTriangle className="w-4 h-4" />
              <span>Split Brain Divergence: Network partition active. Edits pending sync.</span>
            </>
          )}
        </div>
        <button
          type="button"
          onClick={syncNodes}
          className="flex items-center gap-1 px-2 py-0.5 rounded-[4px] bg-white border border-current font-semibold hover:opacity-80 transition-opacity cursor-pointer"
        >
          <RefreshCw className="w-3 h-3" />
          <span>Cross-Merge Now</span>
        </button>
      </div>

      {/* Dual Split-Screen Editors */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        {/* Node A (Nadia) */}
        <div className="border border-[#E3E5EA] rounded-[8px] bg-white p-5 flex flex-col shadow-xs">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#E3E5EA]">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#1F7A5C]" />
              <span className="font-semibold text-sm text-[#14161A]">Client A (Nadia)</span>
              <span className="text-[11px] font-mono text-[#8A9099]">clientID: 101</span>
            </div>
            <button
              type="button"
              onClick={() => setOnlineA(!onlineA)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-[4px] text-xs font-medium cursor-pointer transition-colors ${
                onlineA
                  ? 'bg-[#1F7A5C]/10 text-[#1F7A5C] hover:bg-[#1F7A5C]/20'
                  : 'bg-[#8A5A00]/10 text-[#8A5A00] hover:bg-[#8A5A00]/20'
              }`}
            >
              {onlineA ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              <span>{onlineA ? 'Online' : 'Disconnected'}</span>
            </button>
          </div>

          <textarea
            value={textA}
            onChange={(e) => handleEditA(e.target.value)}
            rows={7}
            className="w-full font-serif text-base leading-relaxed text-[#14161A] p-3 rounded-[4px] bg-[#FCFCFD] border border-[#E3E5EA] focus:outline-none focus:border-[#1F7A5C] resize-none"
            placeholder="Type as Nadia…"
          />

          {/* Metrics Footer */}
          <div className="mt-4 pt-3 border-t border-[#E3E5EA] flex items-center justify-between text-xs font-mono text-[#4A4F58]">
            <div>
              State Vector:{' '}
              <span className="bg-[#F4F5F7] px-1.5 py-0.5 rounded-xs text-[#14161A]">
                {vectorA}
              </span>
            </div>
            <div>
              Doc Size:{' '}
              <span className="font-semibold text-[#14161A]">{bytesA} B</span>
            </div>
          </div>
        </div>

        {/* Node B (Rafael) */}
        <div className="border border-[#E3E5EA] rounded-[8px] bg-white p-5 flex flex-col shadow-xs">
          <div className="flex items-center justify-between pb-3 mb-4 border-b border-[#E3E5EA]">
            <div className="flex items-center gap-2">
              <span className="w-2.5 h-2.5 rounded-full bg-[#B4402B]" />
              <span className="font-semibold text-sm text-[#14161A]">Client B (Rafael)</span>
              <span className="text-[11px] font-mono text-[#8A9099]">clientID: 102</span>
            </div>
            <button
              type="button"
              onClick={() => setOnlineB(!onlineB)}
              className={`flex items-center gap-1 px-2.5 py-1 rounded-[4px] text-xs font-medium cursor-pointer transition-colors ${
                onlineB
                  ? 'bg-[#1F7A5C]/10 text-[#1F7A5C] hover:bg-[#1F7A5C]/20'
                  : 'bg-[#8A5A00]/10 text-[#8A5A00] hover:bg-[#8A5A00]/20'
              }`}
            >
              {onlineB ? <Wifi className="w-3 h-3" /> : <WifiOff className="w-3 h-3" />}
              <span>{onlineB ? 'Online' : 'Disconnected'}</span>
            </button>
          </div>

          <textarea
            value={textB}
            onChange={(e) => handleEditB(e.target.value)}
            rows={7}
            className="w-full font-serif text-base leading-relaxed text-[#14161A] p-3 rounded-[4px] bg-[#FCFCFD] border border-[#E3E5EA] focus:outline-none focus:border-[#B4402B] resize-none"
            placeholder="Type as Rafael…"
          />

          {/* Metrics Footer */}
          <div className="mt-4 pt-3 border-t border-[#E3E5EA] flex items-center justify-between text-xs font-mono text-[#4A4F58]">
            <div>
              State Vector:{' '}
              <span className="bg-[#F4F5F7] px-1.5 py-0.5 rounded-xs text-[#14161A]">
                {vectorB}
              </span>
            </div>
            <div>
              Doc Size:{' '}
              <span className="font-semibold text-[#14161A]">{bytesB} B</span>
            </div>
          </div>
        </div>
      </div>

      {/* Side-by-Side: CRDT vs Naive LWW Control */}
      <div className="grid grid-cols-1 md:grid-cols-2 gap-6 mb-8">
        {/* CRDT Result */}
        <div className="p-4 rounded-[6px] border border-[#1F7A5C]/30 bg-[#1F7A5C]/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#1F7A5C] uppercase tracking-wider">
              CRDT Result (Marginalia Invariant)
            </span>
            <span className="text-[11px] font-mono text-[#1F7A5C]">Zero Data Loss</span>
          </div>
          <p className="font-serif text-sm text-[#14161A] bg-white p-3 rounded-[4px] border border-[#1F7A5C]/20 leading-relaxed">
            {textA}
          </p>
          <div className="mt-2 text-[11px] text-[#4A4F58]">
            Both Nadia&apos;s and Rafael&apos;s concurrent edits are deterministically preserved.
          </div>
        </div>

        {/* Naive LWW Result */}
        <div className="p-4 rounded-[6px] border border-[#B4402B]/30 bg-[#B4402B]/5">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-[#B4402B] uppercase tracking-wider">
              Naive Last-Write-Wins (LWW) Control
            </span>
            <span className="text-[11px] font-mono text-[#B4402B] font-bold">
              {lwwLost > 0 ? `-${lwwLost} chars silently destroyed` : 'No conflict yet'}
            </span>
          </div>
          <p className="font-serif text-sm text-[#14161A] bg-white p-3 rounded-[4px] border border-[#B4402B]/20 leading-relaxed">
            {lwwText}
          </p>
          <div className="mt-2 text-[11px] text-[#B4402B]">
            {lwwLost > 0
              ? 'LWW blindly replaced the document with the later timestamp. Nadia\'s edit was obliterated.'
              : 'Whole-document replace will erase the earlier contributor upon merge.'}
          </div>
        </div>
      </div>

      {/* Author-Colored Operation Log */}
      <div className="border border-[#E3E5EA] rounded-[8px] bg-white p-5">
        <h3 className="font-mono text-xs font-bold text-[#4A4F58] uppercase tracking-wider mb-3">
          Author-Colored Operation Ledger ({opLog.length})
        </h3>
        <div className="divide-y divide-[#E3E5EA] max-h-56 overflow-y-auto font-mono text-xs">
          {opLog.length === 0 ? (
            <div className="py-4 text-center text-[#8A9099] italic">
              Perform an edit or click &ldquo;Scripted Conflict&rdquo; to observe operation deltas
            </div>
          ) : (
            opLog.map((op) => (
              <div key={op.id} className="py-2 flex items-center justify-between gap-4">
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    style={{ backgroundColor: op.color }}
                    className="w-2 h-2 rounded-full shrink-0"
                  />
                  <span className="text-[#8A9099]">{op.time}</span>
                  <span className="font-semibold text-[#14161A]">{op.author}:</span>
                  <span className="text-[#4A4F58] truncate font-serif italic text-[13px]">
                    &ldquo;{op.textSnippet}&rdquo;
                  </span>
                </div>
                <span className="text-[#8A9099] shrink-0">{op.byteSize} B</span>
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
