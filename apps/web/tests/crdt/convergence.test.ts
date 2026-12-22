import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';

describe('CRDT Convergence Suite — Mandatory Invariants C1, C2, C3', () => {
  /**
   * C1 Concurrent insert at the same offset:
   * 3 docs, each inserts 200 chars at position 0 with no sync, then all-to-all merge.
   * Assert: all 3 docs identical; length === 600.
   */
  it('C1: 3 concurrent inserts at position 0 merge deterministically to identical 600-char docs', () => {
    const doc1 = new Y.Doc();
    doc1.clientID = 101;
    const doc2 = new Y.Doc();
    doc2.clientID = 102;
    const doc3 = new Y.Doc();
    doc3.clientID = 103;

    const text1 = doc1.getText('body');
    const text2 = doc2.getText('body');
    const text3 = doc3.getText('body');

    // 200 characters each
    const chars1 = 'A'.repeat(200);
    const chars2 = 'B'.repeat(200);
    const chars3 = 'C'.repeat(200);

    text1.insert(0, chars1);
    text2.insert(0, chars2);
    text3.insert(0, chars3);

    const u1 = Y.encodeStateAsUpdate(doc1);
    const u2 = Y.encodeStateAsUpdate(doc2);
    const u3 = Y.encodeStateAsUpdate(doc3);

    // All-to-all cross merge
    // Doc 1 receives 2, 3
    Y.applyUpdate(doc1, u2);
    Y.applyUpdate(doc1, u3);

    // Doc 2 receives 1, 3
    Y.applyUpdate(doc2, u1);
    Y.applyUpdate(doc2, u3);

    // Doc 3 receives 1, 2
    Y.applyUpdate(doc3, u1);
    Y.applyUpdate(doc3, u2);

    const s1 = text1.toString();
    const s2 = text2.toString();
    const s3 = text3.toString();

    expect(s1.length).toBe(600);
    expect(s2.length).toBe(600);
    expect(s3.length).toBe(600);

    expect(s1).toEqual(s2);
    expect(s2).toEqual(s3);

    // Ensure all characters from all three clients exist intact without truncation
    expect(s1).toContain(chars1);
    expect(s1).toContain(chars2);
    expect(s1).toContain(chars3);
  });

  /**
   * C2 Offline divergence:
   * Doc A and B sync, disconnect both, each edits the SAME paragraph, reconnect.
   * Assert: both contain both edits; identical; no duplicated substrings.
   */
  it('C2: Offline divergence in the same paragraph converges with both edits intact and zero duplication', () => {
    const docA = new Y.Doc();
    docA.clientID = 201;
    const docB = new Y.Doc();
    docB.clientID = 202;

    const textA = docA.getText('paragraph');
    const textB = docB.getText('paragraph');

    // Initial synchronized baseline
    const baseText = 'The quick brown fox jumps over the lazy dog.';
    textA.insert(0, baseText);
    Y.applyUpdate(docB, Y.encodeStateAsUpdate(docA));

    expect(textB.toString()).toBe(baseText);

    // Simulating disconnect: each client edits locally at offset 19 ("jumps")
    const offset = 19;
    const wordLen = 5; // "jumps"

    // Capture deltas during disconnect
    const updatesA: Uint8Array[] = [];
    docA.on('update', (u: Uint8Array) => updatesA.push(u));
    textA.delete(offset, wordLen);
    textA.insert(offset, 'swiftly leaps');

    const updatesB: Uint8Array[] = [];
    docB.on('update', (u: Uint8Array) => updatesB.push(u));
    textB.delete(offset, wordLen);
    textB.insert(offset, 'gracefully springs');

    // Reconnection: exchange offline updates
    const mergedA = Y.mergeUpdates(updatesA);
    const mergedB = Y.mergeUpdates(updatesB);

    Y.applyUpdate(docB, mergedA);
    Y.applyUpdate(docA, mergedB);

    const resultA = textA.toString();
    const resultB = textB.toString();

    // 1. Invariant: Identical convergence
    expect(resultA).toEqual(resultB);

    // 2. Invariant: Both contributions survive
    expect(resultA).toContain('swiftly leaps');
    expect(resultA).toContain('gracefully springs');
    expect(resultA).toContain('The quick brown fox');
    expect(resultA).toContain('over the lazy dog.');

    // 3. Invariant: No duplicate fragments of the base sentence
    expect((resultA.match(/The quick brown fox/g) || []).length).toBe(1);
    expect((resultA.match(/over the lazy dog\./g) || []).length).toBe(1);
  });

  /**
   * C3 Idempotence and order independence:
   * Apply updates [u1, u2, u3] in 6 different permutations, plus each update twice.
   * Assert: all 12 resulting docs identical.
   */
  it('C3: Idempotence and order independence holds across 6 permutations and replay', () => {
    const u1Doc = new Y.Doc();
    u1Doc.clientID = 301;
    u1Doc.getText('test').insert(0, 'Alpha ');
    const u1 = Y.encodeStateAsUpdate(u1Doc);

    const u2Doc = new Y.Doc();
    u2Doc.clientID = 302;
    u2Doc.getText('test').insert(0, 'Beta ');
    const u2 = Y.encodeStateAsUpdate(u2Doc);

    const u3Doc = new Y.Doc();
    u3Doc.clientID = 303;
    u3Doc.getText('test').insert(0, 'Gamma ');
    const u3 = Y.encodeStateAsUpdate(u3Doc);

    const permutations = [
      [u1, u2, u3],
      [u1, u3, u2],
      [u2, u1, u3],
      [u2, u3, u1],
      [u3, u1, u2],
      [u3, u2, u1],
    ];

    const results: string[] = [];

    // 1. Test 6 standard permutations
    for (const perm of permutations) {
      const doc = new Y.Doc();
      for (const update of perm) {
        Y.applyUpdate(doc, update);
      }
      results.push(doc.getText('test').toString());
    }

    // 2. Test 6 permutations with each update applied twice (idempotence)
    for (const perm of permutations) {
      const doc = new Y.Doc();
      for (const update of perm) {
        Y.applyUpdate(doc, update);
        Y.applyUpdate(doc, update); // duplicate
      }
      results.push(doc.getText('test').toString());
    }

    expect(results.length).toBe(12);
    const expected = results[0];
    for (let i = 1; i < results.length; i++) {
      expect(results[i]).toEqual(expected);
    }
  });
});
