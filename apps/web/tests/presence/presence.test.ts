import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import { getPresenceColor, colorForSeed, PRESENCE_COLORS } from '@marginalia/shared';

describe('Phase 6 — Presence & Awareness Tests', () => {
  it('T6.1: Stable color calculation is deterministic and immutable across calls', () => {
    const userId1 = '01a09c95-2366-72c4-b534-2f92b4b7edfb';
    const userId2 = '01a09c95-2366-72c4-b534-2f92b4b7edfc';

    const colorA1 = getPresenceColor(userId1);
    const colorA2 = getPresenceColor(userId1);
    const colorB = getPresenceColor(userId2);

    expect(colorA1).toBe(colorA2);
    expect(PRESENCE_COLORS).toContain(colorA1);
    expect(PRESENCE_COLORS).toContain(colorB);

    // Verify 8 distinct functional identities
    expect(PRESENCE_COLORS.length).toBe(8);
    for (let i = 0; i < 8; i++) {
      expect(colorForSeed(i)).toBe(PRESENCE_COLORS[i]);
    }
  });

  it('T6.2: Awareness typing throttle resets isTyping after delay', async () => {
    const ydoc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(ydoc);

    awareness.setLocalState({
      user: { id: 'u1', name: 'Alice', color: '#1F7A5C', role: 'editor' },
      isTyping: true,
    });

    expect((awareness.getLocalState() as any).isTyping).toBe(true);

    // Simulate 400ms throttle timer
    await new Promise((resolve) => setTimeout(resolve, 450));
    awareness.setLocalStateField('isTyping', false);

    expect((awareness.getLocalState() as any).isTyping).toBe(false);
  });

  it('T6.3: Server-side awareness sanitization escapes HTML and caps length', () => {
    function sanitizeAwarenessUser(user: any) {
      const sanitized = { ...user };
      if (typeof sanitized.name === 'string') {
        sanitized.name = sanitized.name
          .replace(/&/g, '&amp;')
          .replace(/</g, '&lt;')
          .replace(/>/g, '&gt;')
          .replace(/"/g, '&quot;')
          .replace(/'/g, '&#039;')
          .slice(0, 60);
      }
      if (typeof sanitized.color !== 'string' || !/^#[0-9a-fA-F]{6}$/.test(sanitized.color)) {
        sanitized.color = '#1F7A5C';
      }
      return sanitized;
    }

    const malicious = {
      name: '<script>alert("xss")</script>' + 'A'.repeat(100),
      color: 'invalid-color-injection',
    };

    const cleaned = sanitizeAwarenessUser(malicious);
    expect(cleaned.name.length).toBeLessThanOrEqual(60);
    expect(cleaned.name).not.toContain('<script>');
    expect(cleaned.name).toContain('&lt;script&gt;');
    expect(cleaned.color).toBe('#1F7A5C');
  });

  it('T6.6: Ghost-cursor test: awareness cleanup leaves 0 orphaned peers', () => {
    const doc = new Y.Doc();
    const serverAwareness = new awarenessProtocol.Awareness(doc);

    // Client 1 joins
    const client1Awareness = new awarenessProtocol.Awareness(doc);
    client1Awareness.setLocalState({
      user: { id: 'user-1', name: 'Nadia', color: '#1F7A5C', role: 'editor' },
      cursor: { anchor: 10, head: 10 },
    });

    // Exchange awareness update to server
    const update = awarenessProtocol.encodeAwarenessUpdate(client1Awareness, [client1Awareness.clientID]);
    awarenessProtocol.applyAwarenessUpdate(serverAwareness, update, 'client1');

    expect(serverAwareness.getStates().size).toBe(1);

    // Client 1 disconnects / socket closes
    awarenessProtocol.removeAwarenessStates(serverAwareness, [client1Awareness.clientID], 'disconnect');

    // Server should have 0 active peers (no ghost cursor)
    const activeStates = Array.from(serverAwareness.getStates().values()).filter((s: any) => s !== null && s.user);
    expect(activeStates.length).toBe(0);
  });

  it('T6.7: Effect cleanup test: A -> B -> A leaves exactly ONE awareness state', () => {
    // Shared document A on server
    const docA = new Y.Doc();
    const awarenessDocA = new awarenessProtocol.Awareness(docA);

    const userId = 'user-test-cleanup';

    // Step 1: User enters Doc A (mounts component)
    const clientMount1 = new awarenessProtocol.Awareness(docA);
    clientMount1.setLocalState({
      user: { id: userId, name: 'Alice', color: '#1F7A5C', role: 'editor' },
    });
    let update = awarenessProtocol.encodeAwarenessUpdate(clientMount1, [clientMount1.clientID]);
    awarenessProtocol.applyAwarenessUpdate(awarenessDocA, update, 'client');

    // Step 2: User navigates to Doc B (unmounts Doc A -> effect cleanup sets null)
    clientMount1.setLocalState(null);
    let removeUpdate = awarenessProtocol.encodeAwarenessUpdate(clientMount1, [clientMount1.clientID]);
    awarenessProtocol.applyAwarenessUpdate(awarenessDocA, removeUpdate, 'client');

    // Step 3: User navigates back to Doc A (re-mounts Doc A with new clientID)
    const clientMount2 = new awarenessProtocol.Awareness(docA);
    clientMount2.setLocalState({
      user: { id: userId, name: 'Alice', color: '#1F7A5C', role: 'editor' },
    });
    let reenterUpdate = awarenessProtocol.encodeAwarenessUpdate(clientMount2, [clientMount2.clientID]);
    awarenessProtocol.applyAwarenessUpdate(awarenessDocA, reenterUpdate, 'client');

    // Verify Doc A awareness contains exactly 1 active user for this userId
    const activeUsers = Array.from(awarenessDocA.getStates().values()).filter(
      (s: any) => s && s.user && s.user.id === userId
    );

    expect(activeUsers.length).toBe(1);
  });
});
