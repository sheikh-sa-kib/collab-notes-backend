'use client';

import React, { useEffect, useRef, useState } from 'react';
import { useSessionUi } from '../stores/useSessionUi';
import { RefreshCw, WifiOff } from 'lucide-react';

export function ConnectionPill({ onRetry }: { onRetry?: () => void }) {
  const { connectionState, reconnectInSeconds, syncSummary } = useSessionUi();
  const [announcement, setAnnouncement] = useState('');
  const prevStatusRef = useRef(connectionState);

  // Polite screen-reader announcements on state changes ONLY (Design §7)
  useEffect(() => {
    if (prevStatusRef.current !== connectionState) {
      prevStatusRef.current = connectionState;
      let text = '';
      switch (connectionState) {
        case 'local':
          text = 'Loading your copy';
          break;
        case 'syncing':
          text = 'Syncing';
          break;
        case 'synced':
          text = syncSummary || 'Synced';
          break;
        case 'offline':
          text = 'Offline, saved on this device';
          break;
        case 'reconnecting':
          text = 'Reconnecting';
          break;
      }
      setAnnouncement(text);
    }
  }, [connectionState, syncSummary]);

  const isWarn = connectionState === 'offline' || connectionState === 'reconnecting';

  return (
    <div
      className={`fixed bottom-6 left-6 z-40 h-8 px-3.5 flex items-center gap-2.5 rounded-[10px] bg-white border text-[0.8125rem] select-none shadow-[0_2px_8px_rgba(0,0,0,0.06)] transition-all duration-200 ${
        isWarn ? 'border-l-4 border-l-[#8A5A00] border-[#E3E5EA]' : 'border-[#E3E5EA]'
      }`}
    >
      {/* Screen Reader Announcement - Polite on state change only */}
      <span className="sr-only" aria-live="polite">
        {announcement}
      </span>

      {/* Visual State Representation */}
      <div aria-hidden="true" className="flex items-center gap-2.5">
        {connectionState === 'local' && (
          <span className="text-[#8A9099]">Loading your copy…</span>
        )}

        {connectionState === 'syncing' && (
          <div className="flex items-center gap-2">
            <div className="w-12 h-1 bg-[#F4F5F7] rounded-full overflow-hidden relative">
              <div className="absolute top-0 bottom-0 w-6 bg-[#2C4BD8] rounded-full animate-sweep" />
            </div>
            <span className="text-[#4A4F58]">Syncing…</span>
          </div>
        )}

        {connectionState === 'synced' && (
          <div className="flex items-center gap-2">
            <span className="w-2 h-2 rounded-full bg-[#1F7A5C]" />
            <span className="text-[#4A4F58]">{syncSummary || 'Synced'}</span>
          </div>
        )}

        {connectionState === 'offline' && (
          <div className="flex items-center gap-2 text-[#8A5A00]">
            <WifiOff className="w-3.5 h-3.5" />
            <span>Offline · saved on this device</span>
          </div>
        )}

        {connectionState === 'reconnecting' && (
          <div className="flex items-center gap-2 text-[#8A5A00]">
            <span>Reconnecting {reconnectInSeconds > 0 ? `in ${reconnectInSeconds}s` : '…'}</span>
            {onRetry && (
              <button
                type="button"
                onClick={onRetry}
                className="flex items-center gap-1 text-[#14161A] hover:text-[#2C4BD8] font-medium ml-1 cursor-pointer transition-colors"
                aria-label="Retry connection now"
              >
                <RefreshCw className="w-3 h-3" />
                <span>Retry</span>
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
