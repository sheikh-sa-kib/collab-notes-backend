-- Up Migration
-- Restore points. Written automatically by every compaction (sync server) and on demand
-- ("Save version", and right before a restore so a restore is itself undoable).
CREATE TABLE IF NOT EXISTS doc_versions (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  state       bytea NOT NULL,
  byte_size   integer NOT NULL,
  label       text CHECK (char_length(label) <= 80),
  created_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS doc_versions_doc_time_idx ON doc_versions (document_id, created_at DESC);

--- Down Migration ---
DROP TABLE IF EXISTS doc_versions CASCADE;
