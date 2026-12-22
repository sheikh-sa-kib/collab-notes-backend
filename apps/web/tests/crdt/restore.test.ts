import { describe, it, expect } from 'vitest';
import * as Y from 'yjs';
import { restoreInto } from '../../lib/collab/versions';

function para(doc: Y.Doc, text: string) {
  const p = new Y.XmlElement('paragraph');
  p.insert(0, [new Y.XmlText(text)]);
  doc.getXmlFragment('default').push([p]);
}
const text = (doc: Y.Doc) => doc.getXmlFragment('default').toString();

describe('restore points', () => {
  it('restores old content and title as a normal edit that syncs to other replicas', () => {
    const a = new Y.Doc();
    const b = new Y.Doc();
    a.on('update', (u: Uint8Array) => Y.applyUpdate(b, u));

    a.getMap('meta').set('title', 'Draft 1');
    para(a, 'first version');
    const v1 = Y.encodeStateAsUpdate(a);

    a.getXmlFragment('default').delete(0, 1);
    para(a, 'second version');
    a.getMap('meta').set('title', 'Draft 2');

    restoreInto(a, v1);

    expect(text(a)).toBe('<paragraph>first version</paragraph>');
    expect(a.getMap('meta').get('title')).toBe('Draft 1');
    expect(text(b)).toBe(text(a)); // peer converged through the update stream
  });

  it('a concurrent edit on another replica survives the restore', () => {
    const a = new Y.Doc();
    para(a, 'base');
    const v = Y.encodeStateAsUpdate(a);
    const b = new Y.Doc();
    Y.applyUpdate(b, v);

    para(b, 'typed by B while A restores'); // offline edit on B
    restoreInto(a, v);

    Y.applyUpdate(a, Y.encodeStateAsUpdate(b));
    Y.applyUpdate(b, Y.encodeStateAsUpdate(a));
    expect(text(a)).toBe(text(b));
    expect(text(a)).toContain('typed by B while A restores');
  });
});
