import { create } from 'zustand';

export type ConnectionState = 'local' | 'syncing' | 'synced' | 'offline' | 'reconnecting';

export interface PeerPresence {
  id: string;
  name: string;
  color: string;
  role?: string;
  offsetTop?: number;
  isIdle?: boolean;
}

interface SessionUiState {
  connectionState: ConnectionState;
  reconnectInSeconds: number;
  syncSummary: string;
  peers: PeerPresence[];
  readOnlyNotice: string | null;

  setConnectionState: (state: ConnectionState) => void;
  setReconnectCountdown: (sec: number) => void;
  setSyncSummary: (summary: string) => void;
  setPeers: (peers: PeerPresence[]) => void;
  setReadOnlyNotice: (notice: string | null) => void;
}

export const useSessionUi = create<SessionUiState>((set) => ({
  connectionState: 'local',
  reconnectInSeconds: 0,
  syncSummary: 'Synced',
  peers: [],
  readOnlyNotice: null,

  setConnectionState: (connectionState) => set({ connectionState }),
  setReconnectCountdown: (reconnectInSeconds) => set({ reconnectInSeconds }),
  setSyncSummary: (syncSummary) => set({ syncSummary }),
  setPeers: (peers) => set({ peers }),
  setReadOnlyNotice: (readOnlyNotice) => set({ readOnlyNotice }),
}));
