-- Up Migration
CREATE TABLE IF NOT EXISTS link_shares (
  id          uuid PRIMARY KEY DEFAULT uuidv7(),
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  token_hash  text NOT NULL,
  role        text NOT NULL CHECK (role IN ('editor','commenter','viewer')),
  created_by  uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  expires_at  timestamptz,
  revoked_at  timestamptz,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS link_shares_token_key ON link_shares (token_hash);
CREATE INDEX IF NOT EXISTS link_shares_doc_idx ON link_shares (document_id) WHERE revoked_at IS NULL;

--- Down Migration ---
DROP TABLE IF EXISTS link_shares CASCADE;
