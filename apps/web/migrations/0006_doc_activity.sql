-- Up Migration
CREATE TABLE IF NOT EXISTS doc_activity (
  id          bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  document_id uuid NOT NULL REFERENCES documents(id) ON DELETE CASCADE,
  actor_id    uuid REFERENCES users(id) ON DELETE SET NULL,
  kind        text NOT NULL CHECK (kind IN (
                'created','opened','member_added','member_role_changed','member_removed',
                'renamed','archived','restored','compacted','link_share_enabled',
                'link_share_disabled','access_revoked_live'
              )),
  payload     jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS doc_activity_doc_idx ON doc_activity (document_id, created_at DESC);

--- Down Migration ---
DROP TABLE IF EXISTS doc_activity CASCADE;
