-- Up Migration
CREATE TABLE IF NOT EXISTS doc_snapshots (
  document_id uuid PRIMARY KEY REFERENCES documents(id) ON DELETE CASCADE,
  state       bytea NOT NULL,
  through_seq bigint NOT NULL,
  byte_size   integer NOT NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);

--- Down Migration ---
DROP TABLE IF EXISTS doc_snapshots CASCADE;
