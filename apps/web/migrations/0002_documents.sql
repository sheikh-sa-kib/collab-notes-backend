-- Up Migration
CREATE TABLE IF NOT EXISTS documents (
  id             uuid PRIMARY KEY DEFAULT uuidv7(),
  owner_id       uuid NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  slug           text NOT NULL,
  title          text NOT NULL DEFAULT 'Untitled',        -- PROJECTION
  plain_text     text NOT NULL DEFAULT '',                -- PROJECTION
  search_vector  tsvector,                                -- PROJECTION
  state_bytes    integer NOT NULL DEFAULT 0,              -- size guardrail
  update_count   integer NOT NULL DEFAULT 0,              -- compaction trigger / sequence lock
  last_editor_id uuid REFERENCES users(id) ON DELETE SET NULL,
  archived_at    timestamptz,
  deleted_at     timestamptz,
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now()
);

CREATE UNIQUE INDEX IF NOT EXISTS documents_slug_key ON documents (slug);
CREATE INDEX IF NOT EXISTS documents_owner_idx ON documents (owner_id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS documents_updated_idx ON documents (updated_at DESC, id) WHERE deleted_at IS NULL;
CREATE INDEX IF NOT EXISTS documents_search_idx ON documents USING gin (search_vector);

--- Down Migration ---
DROP TABLE IF EXISTS documents CASCADE;
