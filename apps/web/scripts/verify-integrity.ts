import * as Y from 'yjs';
import { pool } from '../lib/db';

async function verifyIntegrity() {
  console.log('[INTEGRITY] Running Schema §10 integrity checks...');
  let failures = 0;

  // 1. Every document has exactly one owner member
  const check1 = await pool.query(`
    SELECT d.id FROM documents d
    LEFT JOIN document_members m ON m.document_id = d.id AND m.role = 'owner'
    WHERE d.deleted_at IS NULL
    GROUP BY d.id
    HAVING count(m.user_id) <> 1;
  `);
  if (check1.rows.length > 0) {
    console.error('FAIL Check 1: Documents without exactly one owner member:', check1.rows);
    failures++;
  } else {
    console.log('PASS Check 1: Every document has exactly one owner member.');
  }

  // 2. Owner column agrees with the owner membership row
  const check2 = await pool.query(`
    SELECT d.id FROM documents d
    JOIN document_members m ON m.document_id = d.id AND m.role = 'owner'
    WHERE m.user_id <> d.owner_id;
  `);
  if (check2.rows.length > 0) {
    console.error('FAIL Check 2: Owner column disagrees with owner membership row:', check2.rows);
    failures++;
  } else {
    console.log('PASS Check 2: Owner column agrees with owner membership row.');
  }

  // 3. No orphaned updates ahead of a snapshot that claims to include them
  const check3 = await pool.query(`
    SELECT du.document_id FROM doc_updates du
    JOIN doc_snapshots ds ON ds.document_id = du.document_id
    WHERE du.seq <= ds.through_seq;
  `);
  if (check3.rows.length > 0) {
    console.error('FAIL Check 3: Orphaned updates exist ahead of snapshot through_seq:', check3.rows);
    failures++;
  } else {
    console.log('PASS Check 3: No orphaned updates ahead of snapshots.');
  }

  // 4. state_bytes is within 10% of the real snapshot size
  const check4 = await pool.query(`
    SELECT d.id, d.state_bytes, octet_length(s.state) as real_bytes
    FROM documents d
    JOIN doc_snapshots s ON s.document_id = d.id
    WHERE abs(d.state_bytes - octet_length(s.state)) > greatest(1024, d.state_bytes * 0.1);
  `);
  if (check4.rows.length > 0) {
    console.error('FAIL Check 4: state_bytes drifts by >10% from real snapshot size:', check4.rows);
    failures++;
  } else {
    console.log('PASS Check 4: state_bytes is accurate within 10%.');
  }

  // 5. No document over the hard size limit (5MB)
  const check5 = await pool.query(`
    SELECT id, state_bytes FROM documents WHERE state_bytes > 5242880;
  `);
  if (check5.rows.length > 0) {
    console.error('FAIL Check 5: Documents exceed 5MB limit:', check5.rows);
    failures++;
  } else {
    console.log('PASS Check 5: No document exceeds 5MB limit.');
  }

  // 6. No awareness-shaped columns exist anywhere
  const check6 = await pool.query(`
    SELECT table_name, column_name FROM information_schema.columns
    WHERE table_schema = 'public' AND column_name ~* '(cursor|awareness|selection|typing)';
  `);
  if (check6.rows.length > 0) {
    console.error('FAIL Check 6: Forbidden awareness-shaped columns detected:', check6.rows);
    failures++;
  } else {
    console.log('PASS Check 6: No awareness-shaped columns exist in database.');
  }

  // 7. Every document loads: run in JS, not SQL — load each doc's CRDT and assert no throw
  const docs = await pool.query(`SELECT id, slug FROM documents;`);
  let docDecodeFails = 0;

  for (const doc of docs.rows) {
    try {
      const ydoc = new Y.Doc();
      const snapRes = await pool.query(`SELECT state, through_seq FROM doc_snapshots WHERE document_id = $1`, [doc.id]);
      if (snapRes.rows.length > 0 && snapRes.rows[0].state) {
        Y.applyUpdate(ydoc, new Uint8Array(snapRes.rows[0].state), 'persistence');
      }
      const throughSeq = snapRes.rows.length > 0 ? snapRes.rows[0].through_seq : 0;
      const updatesRes = await pool.query(
        `SELECT update_data FROM doc_updates WHERE document_id = $1 AND seq > $2 ORDER BY seq ASC`,
        [doc.id, throughSeq]
      );
      for (const updateRow of updatesRes.rows) {
        Y.applyUpdate(ydoc, new Uint8Array(updateRow.update_data), 'persistence');
      }
      // Ensure fragment and meta can be read
      const fragment = ydoc.getXmlFragment('default');
      const meta = ydoc.getMap('meta');
      if (!fragment || !meta) {
        throw new Error('Corrupted Y.Doc structure');
      }
    } catch (err) {
      console.error(`FAIL Check 7: Failed to decode Y.Doc for document ${doc.slug} (${doc.id}):`, err);
      docDecodeFails++;
    }
  }

  if (docDecodeFails > 0) {
    failures++;
  } else {
    console.log(`PASS Check 7: All ${docs.rows.length} documents decode successfully through Yjs in JavaScript.`);
  }

  await pool.end();

  if (failures > 0) {
    console.error(`[INTEGRITY ERROR] ${failures} checks failed!`);
    process.exit(1);
  } else {
    console.log('[INTEGRITY SUCCESS] All 7 integrity checks PASSED!');
  }
}

verifyIntegrity().catch(err => {
  console.error(err);
  process.exit(1);
});
