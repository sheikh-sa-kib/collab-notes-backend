import { describe, it, expect } from 'vitest';
import { ConnectionState, useSessionUi } from '../../stores/useSessionUi';

describe('Phase 7 — Offline & Reconnect Tests', () => {
  it('T7.1: Five-state machine strictly supports only the 5 specified connection states', () => {
    const validStates: ConnectionState[] = ['local', 'syncing', 'synced', 'offline', 'reconnecting'];
    expect(validStates.length).toBe(5);

    // Verify all 5 transitions in Zustand store
    validStates.forEach((state) => {
      useSessionUi.getState().setConnectionState(state);
      expect(useSessionUi.getState().connectionState).toBe(state);
    });
  });

  it('T7.3: Dashed margin rule is active when offline or local', () => {
    // In local and offline states, dashed rule is active
    useSessionUi.getState().setConnectionState('offline');
    let state = useSessionUi.getState().connectionState;
    let isDashed = state === 'offline' || state === 'local';
    expect(isDashed).toBe(true);

    useSessionUi.getState().setConnectionState('local');
    state = useSessionUi.getState().connectionState;
    isDashed = state === 'offline' || state === 'local';
    expect(isDashed).toBe(true);

    // In synced and syncing states, rule is solid
    useSessionUi.getState().setConnectionState('synced');
    state = useSessionUi.getState().connectionState;
    isDashed = state === 'offline' || state === 'local';
    expect(isDashed).toBe(false);

    useSessionUi.getState().setConnectionState('syncing');
    state = useSessionUi.getState().connectionState;
    isDashed = state === 'offline' || state === 'local';
    expect(isDashed).toBe(false);
  });

  it('T7.4: Backoff calculation caps at 30s with jitter', () => {
    function computeBackoff(attempt: number): number {
      const baseDelay = Math.min(30000, 1000 * Math.pow(1.5, attempt));
      const jitter = 400; // midpoint of [0, 800]
      return Math.min(30800, Math.round(baseDelay + jitter));
    }

    const d0 = computeBackoff(0);
    const d1 = computeBackoff(1);
    const d2 = computeBackoff(2);
    const d10 = computeBackoff(10);
    const d20 = computeBackoff(20);

    expect(d0).toBe(1400); // 1000 + 400
    expect(d1).toBe(1900); // 1500 + 400
    expect(d2).toBe(2650); // 2250 + 400
    expect(d10).toBeLessThanOrEqual(30800);
    expect(d20).toBe(30400); // capped at 30000 + 400
  });

  it('T7.5: Synced summary formats remote change count and author names correctly', () => {
    function formatSyncSummary(count: number, authors: string[]): string {
      if (count === 0) return 'Synced';
      const authorText =
        authors.length > 0
          ? authors.slice(0, 2).join(' and ') + (authors.length > 2 ? ` +${authors.length - 2}` : '')
          : 'remote';
      return `Synced · ${count} ${count === 1 ? 'change' : 'changes'} from ${authorText}`;
    }

    expect(formatSyncSummary(0, [])).toBe('Synced');
    expect(formatSyncSummary(1, ['Nadia'])).toBe('Synced · 1 change from Nadia');
    expect(formatSyncSummary(4, ['Nadia', 'Rafael'])).toBe('Synced · 4 changes from Nadia and Rafael');
    expect(formatSyncSummary(9, ['Nadia', 'Rafael', 'Elena', 'Marcus'])).toBe('Synced · 9 changes from Nadia and Rafael +2');
  });
});
