import * as Y from 'yjs';

/** Number of restore points kept per document; older ones are pruned on insert. */
export const MAX_VERSIONS_PER_DOC = 50;

/**
 * Makes `target` look like the document stored in `versionState`, as ONE ordinary Yjs
 * transaction: delete the current blocks, insert copies of the old ones. Because it is a
 * normal edit, it syncs to every connected client, persists through the usual path, and
 * concurrent edits made at the same moment still merge instead of being overwritten.
 */
export function restoreInto(target: Y.Doc, versionState: Uint8Array, origin: unknown = 'restore'): void {
  const old = new Y.Doc();
  Y.applyUpdate(old, versionState);
  const from = old.getXmlFragment('default');
  const to = target.getXmlFragment('default');
  const oldTitle = old.getMap('meta').get('title');

  target.transact(() => {
    to.delete(0, to.length);
    to.insert(0, from.toArray().map((node) => (node as Y.XmlElement | Y.XmlText).clone()));
    if (typeof oldTitle === 'string') target.getMap('meta').set('title', oldTitle);
  }, origin);
  old.destroy();
}
