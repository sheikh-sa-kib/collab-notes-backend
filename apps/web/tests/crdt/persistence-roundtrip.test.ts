import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';

describe('CRDT Persistence & Compaction Round-Trip (Pure in-memory)', () => {
  it('applies 1000 updates, compacts into a snapshot, and verifies identical document with >80% reduction', () => {
    const liveDoc = new Y.Doc();
    const liveText = liveDoc.getText('content');

    const appendLog: Uint8Array[] = [];

    // Capture every update as an append log
    liveDoc.on('update', (u: Uint8Array) => {
      appendLog.push(u);
    });

    // 1. Generate 1000 sequential updates (simulating keystrokes & typing bursts with periodic edits)
    for (let i = 0; i < 1000; i++) {
      liveDoc.transact(() => {
        if (i % 50 === 0 && liveText.length > 20) {
          // Edit/backspace
          liveText.delete(liveText.length - 10, 10);
        } else {
          // Sequential character insertion
          const char = String.fromCharCode(97 + (i % 26));
          liveText.insert(liveText.length, char);
        }
      });
    }

    expect(appendLog.length).toBe(1000);
    const expectedText = liveText.toString();
    expect(expectedText.length).toBeGreaterThan(0);

    // 2. Simulate Loading without compaction: apply all 1000 updates sequentially
    const uncompactedDoc = new Y.Doc();
    for (const update of appendLog) {
      Y.applyUpdate(uncompactedDoc, update);
    }
    expect(uncompactedDoc.getText('content').toString()).toEqual(expectedText);

    // 3. Compact: Materialize current state as a single snapshot update
    const snapshot = Y.encodeStateAsUpdate(liveDoc);

    // Calculate compression ratio
    const totalLogBytes = appendLog.reduce((acc, u) => acc + u.byteLength, 0);
    const snapshotBytes = snapshot.byteLength;
    const reductionRatio = ((totalLogBytes - snapshotBytes) / totalLogBytes) * 100;

    console.log(`[COMPACTION TEST] Total Log: ${totalLogBytes} bytes -> Snapshot: ${snapshotBytes} bytes (${reductionRatio.toFixed(1)}% reduction)`);
    // Assert >80% reduction per PRD §5 US-07
    expect(reductionRatio).toBeGreaterThan(80);

    // 4. Simulate Loading after compaction: load ONLY the snapshot, discarding all 1000 updates
    const compactedDoc = new Y.Doc();
    Y.applyUpdate(compactedDoc, snapshot);

    expect(compactedDoc.getText('content').toString()).toEqual(expectedText);

    // 5. Verify future updates still merge identically into compactedDoc as into liveDoc
    liveText.insert(0, 'PREPEND-');
    const futureUpdate = Y.encodeStateAsUpdate(liveDoc, Y.encodeStateVector(compactedDoc));
    Y.applyUpdate(compactedDoc, futureUpdate);

    expect(compactedDoc.getText('content').toString()).toEqual(liveText.toString());
  });
});
