CREATE TABLE cms_pending_refreshes (
  entry_id uuid NOT NULL REFERENCES cms_entries(id) ON DELETE CASCADE,
  scope text NOT NULL,
  token uuid NOT NULL,
  PRIMARY KEY (entry_id, scope)
);
