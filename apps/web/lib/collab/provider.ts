import * as Y from 'yjs';
import { WebsocketProvider } from 'y-websocket';
import { IndexeddbPersistence } from 'y-indexeddb';
import * as decoding from 'lib0/decoding';
import { getColorForUser } from './colors';
import type { UserProfile, Role } from '@marginalia/shared';
import type { ConnectionState } from '../../stores/useSessionUi';

export interface CollabSession {
  ydoc: Y.Doc;
  localIdb?: IndexeddbPersistence;
  wsProvider: WebsocketProvider;
  retryConnect: () => void;
  destroy: () => void;
}

// Production serves the sync server on the same origin (Caddy routes /doc/* to it), so the
// URL is derived from the page; NEXT_PUBLIC_WS_URL overrides it for local dev.
function wsUrl(): string {
  if (process.env.NEXT_PUBLIC_WS_URL) return process.env.NEXT_PUBLIC_WS_URL;
  if (typeof window === 'undefined') return 'ws://localhost:4100';
  return `${window.location.protocol === 'https:' ? 'wss' : 'ws'}://${window.location.host}`;
}

export function createCollabSession(
  docId: string,
  user: UserProfile,
  userRole: Role,
  callbacks: {
    onStateChange: (state: ConnectionState) => void;
    onSyncSummary?: (msg: string) => void;
    onCountdown?: (sec: number) => void;
    onStorageWarning?: (msg: string) => void;
    onAuthMessage?: (reason: string) => void;
  }
): CollabSession {
  const ydoc = new Y.Doc();
  let isDestroyed = false;
  let reconnectAttempt = 0;
  let reconnectTimer: NodeJS.Timeout | null = null;
  let countdownInterval: NodeJS.Timeout | null = null;
  let summaryTimer: NodeJS.Timeout | null = null;

  // Remote update tracking for "Synced · N changes from Author" (T7.5)
  let remoteChangeCount = 0;
  const remoteAuthors = new Set<string>();

  callbacks.onStateChange('local');

  // 1. Local-first: IndexedDB persistence with F8 (no IDB) and F9 (corrupt IDB) handling
  let localIdb: IndexeddbPersistence | undefined;
  try {
    if (typeof window !== 'undefined' && 'indexedDB' in window) {
      localIdb = new IndexeddbPersistence(`marginalia:${docId}`, ydoc);

      localIdb.on('synced', () => {
        if (!isDestroyed && navigator.onLine) {
          callbacks.onStateChange('syncing');
        }
      });
    } else {
      callbacks.onStorageWarning?.('Local storage unavailable. Changes will sync over network only.');
    }
  } catch (err) {
    console.warn('[COLLAB] IndexedDB initialization failed (F8/F9 fallback):', err);
    callbacks.onStorageWarning?.('Local cache could not be initialized. Operating in memory-only mode.');
  }

  // 2. Network provider (connect: false initially, fresh ticket injected)
  const wsProvider = new WebsocketProvider(wsUrl(), `doc/${docId}`, ydoc, {
    connect: false,
    maxBackoffTime: 30000,
  });

  // The sync server's MessageAuth (type 2) frames carry a bare reason string (ROLE_CHANGED:<role>,
  // ACCESS_REVOKED, DOC_TOO_LARGE, ...). y-websocket's default handler expects a y-protocols auth
  // sub-type first and silently drops these, so the client never learned it was downgraded.
  wsProvider.messageHandlers[2] = (_encoder, decoder) => {
    callbacks.onAuthMessage?.(decoding.readVarString(decoder));
  };

  // Track remote updates
  ydoc.on('update', (_update: Uint8Array, origin: any) => {
    if (origin !== 'persistence' && origin !== ydoc.clientID && origin !== null) {
      remoteChangeCount++;
      // Try resolving author name from awareness if available
      const states = wsProvider.awareness.getStates();
      states.forEach((s: any, clientId: number) => {
        if (clientId !== ydoc.clientID && s?.user?.name) {
          remoteAuthors.add(s.user.name);
        }
      });
    }
  });

  // Awareness configuration
  const userColor = getColorForUser(user.id, user.colorSeed);
  wsProvider.awareness.setLocalStateField('user', {
    id: user.id,
    name: user.name,
    color: userColor,
    role: userRole,
  });

  function clearTimers() {
    if (reconnectTimer) {
      clearTimeout(reconnectTimer);
      reconnectTimer = null;
    }
    if (countdownInterval) {
      clearInterval(countdownInterval);
      countdownInterval = null;
    }
  }

  // Fetch ticket and connect (T7.4: fresh ticket per attempt)
  async function connectWithTicket() {
    clearTimers();
    if (isDestroyed) return;

    if (!navigator.onLine) {
      callbacks.onStateChange('offline');
      return;
    }

    callbacks.onStateChange('syncing');

    try {
      const res = await fetch(`/api/documents/${docId}/ticket`, { method: 'POST' });
      if (!res.ok) {
        if (res.status === 401 || res.status === 404) {
          callbacks.onStateChange('offline');
          return;
        }
        throw new Error(`Ticket request failed: ${res.status}`);
      }

      const json = await res.json();
      if (json.data?.ticket && !isDestroyed) {
        // Set query ticket param and trigger connection
        wsProvider.params.ticket = json.data.ticket;
        wsProvider.connect();
      }
    } catch (err) {
      console.warn('[COLLAB] Reconnect ticket fetch error:', err);
      if (!isDestroyed) {
        scheduleReconnect();
      }
    }
  }

  // Schedule exponential backoff with jitter, capped at 30s (T7.4)
  function scheduleReconnect() {
    clearTimers();
    if (isDestroyed || !navigator.onLine) return;

    callbacks.onStateChange('reconnecting');

    const baseDelay = Math.min(30000, 1000 * Math.pow(1.5, reconnectAttempt));
    const jitter = Math.random() * 800;
    const delayMs = Math.round(baseDelay + jitter);
    let secondsRemaining = Math.ceil(delayMs / 1000);

    callbacks.onCountdown?.(secondsRemaining);

    countdownInterval = setInterval(() => {
      secondsRemaining--;
      if (secondsRemaining > 0) {
        callbacks.onCountdown?.(secondsRemaining);
      } else {
        if (countdownInterval) clearInterval(countdownInterval);
      }
    }, 1000);

    reconnectTimer = setTimeout(() => {
      reconnectAttempt++;
      connectWithTicket();
    }, delayMs);
  }

  // User-invoked "Retry now" action
  function retryConnect() {
    reconnectAttempt = 0;
    connectWithTicket();
  }

  // Handle WS status events
  wsProvider.on('status', (event: { status: string }) => {
    if (isDestroyed) return;

    if (event.status === 'connected') {
      reconnectAttempt = 0;
      clearTimers();
      callbacks.onStateChange('syncing');
    } else if (event.status === 'connecting') {
      callbacks.onStateChange('syncing');
    } else if (event.status === 'disconnected') {
      if (!navigator.onLine) {
        callbacks.onStateChange('offline');
      } else {
        scheduleReconnect();
      }
    }
  });

  // Handle WS sync event (T7.5)
  wsProvider.on('sync', (isSynced: boolean) => {
    if (isDestroyed) return;

    if (isSynced) {
      callbacks.onStateChange('synced');

      if (remoteChangeCount > 0) {
        const authors = Array.from(remoteAuthors);
        const authorText =
          authors.length > 0
            ? authors.slice(0, 2).join(' and ') + (authors.length > 2 ? ` +${authors.length - 2}` : '')
            : 'remote';
        const msg = `Synced · ${remoteChangeCount} ${remoteChangeCount === 1 ? 'change' : 'changes'} from ${authorText}`;
        callbacks.onSyncSummary?.(msg);

        // Reset after 6 seconds (Design §7)
        if (summaryTimer) clearTimeout(summaryTimer);
        summaryTimer = setTimeout(() => {
          if (!isDestroyed) {
            callbacks.onSyncSummary?.('Synced');
          }
        }, 6000);

        remoteChangeCount = 0;
        remoteAuthors.clear();
      } else {
        callbacks.onSyncSummary?.('Synced');
      }
    }
  });

  // Browser offline/online listeners
  const handleOffline = () => {
    clearTimers();
    callbacks.onStateChange('offline');
  };

  const handleOnline = () => {
    callbacks.onStateChange('syncing');
    retryConnect();
  };

  window.addEventListener('offline', handleOffline);
  window.addEventListener('online', handleOnline);

  // Initial connection
  connectWithTicket();

  const destroy = () => {
    isDestroyed = true;
    clearTimers();
    if (summaryTimer) clearTimeout(summaryTimer);

    window.removeEventListener('offline', handleOffline);
    window.removeEventListener('online', handleOnline);

    try {
      // Ephemeral awareness cleanup before socket teardown
      wsProvider.awareness.setLocalState(null);
    } catch {}

    wsProvider.destroy();
    localIdb?.destroy();
  };

  return {
    ydoc,
    localIdb,
    wsProvider,
    retryConnect,
    destroy,
  };
}
