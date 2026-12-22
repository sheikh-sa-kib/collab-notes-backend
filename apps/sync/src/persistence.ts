import * as Y from 'yjs';
import { db } from './auth';

export function extractPlainText(ydoc: Y.Doc): { title: string; plainText: string } {
  const meta = ydoc.getMap('meta');
  const title = (meta.get('title') as string) || 'Untitled';

  const fragment = ydoc.getXmlFragment('default');
  const lines: string[] = [];

  for (let i = 0; i < fragment.length; i++) {
    const item = fragment.get(i);
    if (item instanceof Y.XmlElement) {
      lines.push(item.toString().replace(/<[^>]+>/g, ''));
    } else if (item instanceof Y.XmlText) {
      lines.push(item.toString());
    }
  }

  const plainText = lines.join('\n').trim();
  return { title, plainText };
}

export async function loadDocumentState(docId: string, ydoc: Y.Doc): Promise<{ loaded: boolean; throughSeq: number }> {
  // 1. Load base snapshot if exists
  const snapRes = await db.query(
    `SELECT state, through_seq FROM doc_snapshots WHERE document_id = $1`,
    [docId]
  );

  let throughSeq = 0;
  if (snapRes.rows.length > 0 && snapRes.rows[0].state) {
    throughSeq = Number(snapRes.rows[0].through_seq);
    Y.applyUpdate(ydoc, new Uint8Array(snapRes.rows[0].state), 'persistence');
  }

  // 2. Load and apply delta updates > through_seq in sequence order
  const updatesRes = await db.query(
    `SELECT update_data, seq FROM doc_updates
     WHERE document_id = $1 AND seq > $2
     ORDER BY seq ASC`,
    [docId, throughSeq]
  );

  for (const row of updatesRes.rows) {
    Y.applyUpdate(ydoc, new Uint8Array(row.update_data), 'persistence');
  }

  return { loaded: true, throughSeq };
}

export async function flushUpdates(docId: string, pending: Uint8Array[]): Promise<number | null> {
  if (pending.length === 0) return null;

  // Law 2 & Rules §2: merge bursts into one row instead of 100 rows per keystroke
  const mergedUpdate = Y.mergeUpdates(pending);
  const byteSize = mergedUpdate.byteLength;

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // T0.1 / Schema §3.6: Safe locked counter on documents
    const { rows: [doc] } = await client.query(
      `UPDATE documents
       SET update_count = update_count + 1,
           state_bytes = state_bytes + $2,
           updated_at = now()
       WHERE id = $1
       RETURNING update_count`,
      [docId, byteSize]
    );

    const seq = doc.update_count;

    await client.query(
      `INSERT INTO doc_updates (document_id, seq, update_data, byte_size)
       VALUES ($1, $2, $3, $4)`,
      [docId, seq, Buffer.from(mergedUpdate), byteSize]
    );

    await client.query('COMMIT');
    return seq;
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`[PERSISTENCE ERROR] Flush failed for doc ${docId}:`, err);
    throw err;
  } finally {
    client.release();
  }
}

export async function maybeCompact(
  docId: string,
  ydoc: Y.Doc,
  updateThreshold = 200,
  byteThreshold = 524288
): Promise<boolean> {
  const { rows } = await db.query(
    `SELECT count(*)::int as count, coalesce(sum(byte_size), 0)::int as bytes, coalesce(max(seq), 0)::bigint as max_seq
     FROM doc_updates
     WHERE document_id = $1`,
    [docId]
  );

  const updateCount = rows[0]?.count || 0;
  const totalBytes = rows[0]?.bytes || 0;
  const throughSeq = rows[0]?.max_seq || 0;

  if (updateCount < updateThreshold && totalBytes < byteThreshold) {
    return false;
  }

  console.log(`[COMPACTION] Compacting doc ${docId} (${updateCount} updates, ${totalBytes} bytes)...`);

  // Materialize full current state as a single snapshot update
  const snapshotState = Y.encodeStateAsUpdate(ydoc);
  const snapshotBytes = snapshotState.byteLength;
  const { title, plainText } = extractPlainText(ydoc);

  const client = await db.connect();
  try {
    await client.query('BEGIN');

    // Schema §4.5: Atomic compaction transaction
    await client.query(
      `INSERT INTO doc_snapshots (document_id, state, through_seq, byte_size, created_at)
       VALUES ($1, $2, $3, $4, now())
       ON CONFLICT (document_id) DO UPDATE SET
         state = excluded.state,
         through_seq = excluded.through_seq,
         byte_size = excluded.byte_size,
         created_at = now()`,
      [docId, Buffer.from(snapshotState), throughSeq, snapshotBytes]
    );

    // Every compaction is also a restore point (pruned to the newest 50 per document)
    await client.query(
      `INSERT INTO doc_versions (document_id, state, byte_size, label) VALUES ($1, $2, $3, 'Auto-saved')`,
      [docId, Buffer.from(snapshotState), snapshotBytes]
    );
    await client.query(
      `DELETE FROM doc_versions WHERE document_id = $1 AND id NOT IN
         (SELECT id FROM doc_versions WHERE document_id = $1 ORDER BY created_at DESC LIMIT 50)`,
      [docId]
    );

    await client.query(
      `DELETE FROM doc_updates WHERE document_id = $1 AND seq <= $2`,
      [docId, throughSeq]
    );

    await client.query(
      `UPDATE documents
       SET plain_text = $2,
           title = $3,
           search_vector = to_tsvector('english', coalesce($3, '') || ' ' || $2),
           state_bytes = $4,
           -- update_count is NOT reset: it allocates doc_updates.seq (flushUpdates). Resetting it
           -- restarted seq below through_seq, and loadDocumentState skips seq <= through_seq,
           -- so every edit after a compaction was lost on the next room load.
           updated_at = now()
       WHERE id = $1`,
      [docId, plainText, title, snapshotBytes]
    );

    await client.query(
      // Casts required: jsonb_build_object is variadic "any", so Postgres cannot infer
      // untyped parameters (42P18) and every compaction used to roll back here.
      `INSERT INTO doc_activity (document_id, kind, payload)
       VALUES ($1, 'compacted', jsonb_build_object(
         'before_bytes', $2::int,
         'after_bytes', $3::int,
         'updates_folded', $4::int
       ))`,
      [docId, totalBytes, snapshotBytes, updateCount]
    );

    await client.query('COMMIT');
    console.log(`[COMPACTION SUCCESS] Compacted doc ${docId}: ${totalBytes} -> ${snapshotBytes} bytes (${(((totalBytes - snapshotBytes) / (totalBytes || 1)) * 100).toFixed(1)}% reduction)`);
    return true;
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(`[COMPACTION ERROR] Compaction failed for doc ${docId}:`, err);
    throw err;
  } finally {
    client.release();
  }
}
