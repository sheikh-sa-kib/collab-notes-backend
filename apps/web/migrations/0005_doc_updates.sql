-- Up Migration
CREATE TABLE IF NOT EXISTS doc_updates (
  document_id uuid   NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  seq         bigint NOT NULL,
  update_data bytea  NOT NULL,
  byte_size   integer NOT NULL,
  author_id   uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, seq)
);

-- Tune autovacuum for heavy churn table (inserts + compaction bulk deletes) per Schema §8
ALTER TABLE doc_updates SET (autovacuum_vacuum_scale_factor = 0.05);

--- Down Migration ---
DROP TABLE IF EXISTS doc_updates CASCADE;
