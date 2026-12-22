import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';

describe('CRDT Basics — In-Process Yjs Verifications', () => {
  it('two Y.Docs converge when updates are exchanged', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();

    const textA = docA.getText('content');
    const textB = docB.getText('content');

    textA.insert(0, 'Hello from Client A! ');
    textB.insert(0, 'Greetings from Client B! ');

    const updateA = Y.encodeStateAsUpdate(docA);
    const updateB = Y.encodeStateAsUpdate(docB);

    Y.applyUpdate(docB, updateA);
    Y.applyUpdate(docA, updateB);

    expect(textA.toString()).toEqual(textB.toString());
    expect(textA.toString()).toContain('Hello from Client A!');
    expect(textA.toString()).toContain('Greetings from Client B!');
  });

  it('a state vector is substantially smaller than the full document', () => {
    const doc = new Y.Doc();
    const text = doc.getText('content');

    // Insert 2000 characters
    for (let i = 0; i < 50; i++) {
      text.insert(text.length, `Line ${i}: The quick brown fox jumps over the lazy dog.\n`);
    }

    const stateVector = Y.encodeStateVector(doc);
    const fullDocUpdate = Y.encodeStateAsUpdate(doc);

    expect(stateVector.byteLength).toBeLessThan(fullDocUpdate.byteLength / 5);
    expect(stateVector.byteLength).toBeLessThan(100);
  });

  it('Y.encodeStateAsUpdate with remote state vector encodes only the delta', () => {
    const docA = new Y.Doc();
    const docB = new Y.Doc();

    const textA = docA.getText('content');
    const textB = docB.getText('content');

    // Base synchronization
    textA.insert(0, 'Shared foundation text.\n');
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    // A types a small addition
    textA.insert(textA.length, 'Delta update.');

    const vectorB = Y.encodeStateVector(docB);
    const deltaForB = Y.encodeStateAsUpdate(docA, vectorB);
    const fullDocA = Y.encodeStateAsUpdate(docA);

    expect(deltaForB.byteLength).toBeLessThan(fullDocA.byteLength);

    // Apply delta to B
    Y.applyUpdate(docB, deltaForB);
    expect(textB.toString()).toEqual(textA.toString());
  });

  it('Y.mergeUpdates produces a single update equivalent to sequential applications', () => {
    const docSource = new Y.Doc();
    const textSource = docSource.getText('content');

    const updates: Uint8Array[] = [];
    docSource.on('update', (update: Uint8Array) => {
      updates.push(update);
    });

    textSource.insert(0, 'First ');
    textSource.insert(textSource.length, 'Second ');
    textSource.insert(textSource.length, 'Third');

    expect(updates.length).toBe(3);

    const merged = Y.mergeUpdates(updates);

    // Doc 1: sequential
    const docSequential = new Y.Doc();
    for (const u of updates) {
      Y.applyUpdate(docSequential, u);
    }

    // Doc 2: merged
    const docMerged = new Y.Doc();
    Y.applyUpdate(docMerged, merged);

    expect(docMerged.getText('content').toString()).toEqual(docSequential.getText('content').toString());
    expect(docMerged.getText('content').toString()).toBe('First Second Third');
  });
});
