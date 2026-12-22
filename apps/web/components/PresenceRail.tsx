'use client';

import React from 'react';
import { useSessionUi, PeerPresence } from '../stores/useSessionUi';

export function PresenceRail() {
  const { peers, connectionState } = useSessionUi();
  const isDashed = connectionState === 'offline' || connectionState === 'local';

  // Group peers by approximate row position (within 24px) to stack horizontally
  const rowGroups: PeerPresence[][] = [];
  peers.forEach((peer) => {
    const pos = peer.offsetTop || 60;
    const existingGroup = rowGroups.find((g) => Math.abs((g[0]?.offsetTop || 60) - pos) < 24);
    if (existingGroup) {
      existingGroup.push(peer);
    } else {
      rowGroups.push([peer]);
    }
  });

  return (
    <div
      aria-label="Presence rail"
      className="relative w-14 shrink-0 select-none pointer-events-none"
    >
      {/* The 2px Margin Rule */}
      <div
        className={`absolute right-4 top-0 bottom-0 w-[2px] transition-all duration-300 ${
          isDashed
            ? 'border-r-2 border-dashed border-[#C8CCD4]'
            : 'bg-[#E3E5EA] animate-margin-draw'
        }`}
      />

      {/* Collaborator Ticks sitting on the rule */}
      {rowGroups.map((group, gIdx) => {
        const top = group[0]?.offsetTop || 60;
        return (
          <div
            key={`group-${gIdx}`}
            className="absolute right-1.5 flex items-center transition-transform duration-120 ease-out pointer-events-auto"
            style={{ transform: `translateY(${top}px)` }}
          >
            {group.slice(0, 3).map((peer, idx) => {
              const initial = (peer.name || 'U').charAt(0).toUpperCase();
              const isViewer = peer.role === 'viewer';
              const color = peer.color || '#1F7A5C';

              return (
                <div
                  key={peer.id}
                  className="group relative cursor-pointer"
                  style={{ transform: `translateX(-${idx * 14}px)` }}
                >
                  <div
                    className={`w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-medium transition-transform duration-150 group-hover:scale-110 shadow-xs ${
                      isViewer
                        ? 'border-2 bg-white'
                        : 'text-white'
                    }`}
                    style={{
                      borderColor: color,
                      backgroundColor: isViewer ? '#FFFFFF' : color,
                      color: isViewer ? color : '#FFFFFF',
                    }}
                  >
                    {initial}
                  </div>

                  {/* Hover Expanded Label */}
                  <div className="absolute left-6 top-1/2 -translate-y-1/2 hidden group-hover:flex items-center gap-1.5 px-2.5 py-1 bg-white border border-[#E3E5EA] shadow-md rounded-[4px] whitespace-nowrap z-50 pointer-events-none animate-in fade-in zoom-in-95 duration-100">
                    <span
                      className="w-2 h-2 rounded-full"
                      style={{ backgroundColor: color }}
                    />
                    <span className="font-medium text-[#14161A] text-xs">
                      {peer.name}
                    </span>
                    <span className="text-[#8A9099] text-[11px]">
                      · {peer.role || 'editing'}
                    </span>
                  </div>
                </div>
              );
            })}

            {group.length > 3 && (
              <div
                className="w-5 h-5 rounded-full bg-[#E3E5EA] text-[#4A4F58] text-[9px] font-bold flex items-center justify-center -ml-2.5 z-10"
              >
                +{group.length - 3}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
