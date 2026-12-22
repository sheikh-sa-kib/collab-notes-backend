-- Up Migration
CREATE TABLE IF NOT EXISTS document_members (
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  user_id     uuid NOT NULL REFERENCES users(id)     ON DELETE CASCADE,
  role        text NOT NULL CHECK (role IN ('owner','editor','commenter','viewer')),
  invited_by  uuid REFERENCES users(id) ON DELETE SET NULL,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (document_id, user_id)
);

CREATE INDEX IF NOT EXISTS document_members_user_idx ON document_members (user_id);
-- Invariant: Exactly one owner per document
CREATE UNIQUE INDEX IF NOT EXISTS document_members_one_owner
  ON document_members (document_id) WHERE role = 'owner';

--- Down Migration ---
DROP TABLE IF EXISTS document_members CASCADE;
