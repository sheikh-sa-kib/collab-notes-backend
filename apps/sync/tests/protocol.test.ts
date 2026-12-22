import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import * as awarenessProtocol from 'y-protocols/awareness';
import * as decoding from 'lib0/decoding';
import * as syncProtocol from 'y-protocols/sync';
import {
  MESSAGE_SYNC,
  MESSAGE_AWARENESS,
  MESSAGE_AUTH,
  encodeSyncStep1,
  encodeSyncStep2,
  encodeUpdate,
  encodeAwareness,
  encodeAuthDenial,
  decodeMessageType,
  decodeAuthDenial,
} from '../src/protocol';

describe('Sync Binary Protocol — Message Encoder / Decoder', () => {
  it('encodes and decodes MessageSync: SyncStep1', () => {
    const doc = new Y.Doc();
    doc.getText('test').insert(0, 'Hello');

    const msg = encodeSyncStep1(doc);
    const { type, decoder } = decodeMessageType(msg);

    expect(type).toBe(MESSAGE_SYNC);
    const syncType = decoding.readVarUint(decoder);
    expect(syncType).toBe(syncProtocol.messageYjsSyncStep1);
  });

  it('encodes and decodes MessageSync: SyncStep2', () => {
    const doc = new Y.Doc();
    doc.getText('test').insert(0, 'Hello World');

    const msg = encodeSyncStep2(doc);
    const { type, decoder } = decodeMessageType(msg);

    expect(type).toBe(MESSAGE_SYNC);
    const syncType = decoding.readVarUint(decoder);
    expect(syncType).toBe(syncProtocol.messageYjsSyncStep2);
  });

  it('encodes and decodes MessageSync: Update', () => {
    const update = new Uint8Array([1, 2, 3, 4, 5]);
    const msg = encodeUpdate(update);
    const { type, decoder } = decodeMessageType(msg);

    expect(type).toBe(MESSAGE_SYNC);
    const syncType = decoding.readVarUint(decoder);
    expect(syncType).toBe(syncProtocol.messageYjsUpdate);
    const decodedPayload = decoding.readVarUint8Array(decoder);
    expect(decodedPayload).toEqual(update);
  });

  it('encodes and decodes MessageAwareness', () => {
    const doc = new Y.Doc();
    const awareness = new awarenessProtocol.Awareness(doc);
    awareness.setLocalState({ user: { name: 'Alice' } });

    const msg = encodeAwareness(awareness, [doc.clientID]);
    const { type, decoder } = decodeMessageType(msg);

    expect(type).toBe(MESSAGE_AWARENESS);
    const awarenessUpdate = decoding.readVarUint8Array(decoder);
    expect(awarenessUpdate.length).toBeGreaterThan(0);
  });

  it('encodes and decodes MessageAuth denial', () => {
    const reason = 'ROLE_INSUFFICIENT';
    const msg = encodeAuthDenial(reason);
    const { type, decoder } = decodeMessageType(msg);

    expect(type).toBe(MESSAGE_AUTH);
    const decodedReason = decodeAuthDenial(decoder);
    expect(decodedReason).toBe(reason);
  });
});
