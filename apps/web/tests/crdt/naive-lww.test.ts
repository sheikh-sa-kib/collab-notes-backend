import { describe, it, expect } from 'vitest';

/**
 * Naive Last-Write-Wins (LWW) Document Store
 *
 * Simulates traditional whole-document overwriting based on timestamps:
 * Each keystroke burst sends the complete text to the server.
 * The server simply sets `currentText = payload.text` if `timestamp >= lastTimestamp`.
 */
export class NaiveLwwDocument {
  private content: string;
  private lastTimestamp: number;

  constructor(initialContent: string, initialTimestamp: number = 0) {
    this.content = initialContent;
    this.lastTimestamp = initialTimestamp;
  }

  public read(): string {
    return this.content;
  }

  public write(newContent: string, timestamp: number): void {
    if (timestamp >= this.lastTimestamp) {
      this.content = newContent;
      this.lastTimestamp = timestamp;
    }
  }
}

describe('Control Group — Naive Last-Write-Wins (LWW) Control Test', () => {
  it('PROVES DATA LOSS: Naive LWW destroys concurrent edits in Scenario C2', () => {
    const baseText = 'The quick brown fox jumps over the lazy dog.';
    const serverDoc = new NaiveLwwDocument(baseText);

    // Two disconnected clients start from baseText
    let clientAText = baseText;
    let clientBText = baseText;

    // Both edit the word "jumps" concurrently
    clientAText = clientAText.replace('jumps', 'swiftly leaps');
    clientBText = clientBText.replace('jumps', 'gracefully springs');

    // Both reconnect and push their entire document to the server
    const timeA = 1000;
    const timeB = 1005; // Client B arrives 5ms later

    serverDoc.write(clientAText, timeA);
    serverDoc.write(clientBText, timeB);

    const finalResult = serverDoc.read();

    // Client B's write completely wiped out Client A's contribution!
    expect(finalResult).toBe('The quick brown fox gracefully springs over the lazy dog.');
    expect(finalResult).not.toContain('swiftly leaps');

    // In a CRDT, both edits survive. Under Naive LWW, Client A lost their edit silently!
    const charactersLost = 'swiftly leaps'.length;
    expect(charactersLost).toBeGreaterThan(0);
  });
});
