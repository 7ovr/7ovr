ALTER TABLE cms_entries ADD COLUMN deleted_at timestamptz;
ALTER TABLE cms_entries ADD CHECK (deleted_at IS NULL OR kind = 'posts');
ALTER TABLE cms_media ADD COLUMN filename text;
ALTER TABLE cms_media ADD COLUMN created_at timestamptz NOT NULL DEFAULT now();
