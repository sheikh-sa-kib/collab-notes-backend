import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';

describe('Scoped UndoManager — Isolated Collaborative Undo', () => {
  it('undoes only the local client edits and never reverts remote collaborator edits', () => {
    const ydoc = new Y.Doc();
    const text = ydoc.getText('content');

    const LOCAL_ORIGIN = Symbol('local-binding-origin');
    const REMOTE_ORIGIN = Symbol('remote-peer-origin');

    // Scoped UndoManager tracking strictly the local origin
    const undoManager = new Y.UndoManager(text, {
      trackedOrigins: new Set([LOCAL_ORIGIN]),
      captureTimeout: 0,
    });

    // 1. Client A (local) types "Hello "
    ydoc.transact(() => {
      text.insert(0, 'Hello ');
    }, LOCAL_ORIGIN);
    undoManager.stopCapturing();

    expect(text.toString()).toBe('Hello ');

    // 2. Client B (remote peer) types "World! "
    ydoc.transact(() => {
      text.insert(text.length, 'World! ');
    }, REMOTE_ORIGIN);

    expect(text.toString()).toBe('Hello World! ');

    // 3. Client A types "How are you?"
    ydoc.transact(() => {
      text.insert(text.length, 'How are you?');
    }, LOCAL_ORIGIN);
    undoManager.stopCapturing();

    expect(text.toString()).toBe('Hello World! How are you?');

    // 4. Client A hits Undo (undoes "How are you?")
    undoManager.undo();
    expect(text.toString()).toBe('Hello World! ');

    // 5. Client A hits Undo again (undoes "Hello ")
    undoManager.undo();
    // CRITICAL INVARIANT: Client B's "World! " remains completely intact!
    expect(text.toString()).toBe('World! ');

    // 6. Client A hits Redo (redone: "Hello ")
    undoManager.redo();
    expect(text.toString()).toContain('World! ');
    expect(text.toString()).toContain('Hello ');
  });
});
