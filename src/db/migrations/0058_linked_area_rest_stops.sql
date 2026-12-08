ALTER TABLE park_area_links
ADD COLUMN is_rest_stop INTEGER NOT NULL DEFAULT 0 CHECK (is_rest_stop IN (0, 1));

DROP TRIGGER park_area_links_immutable_identity;
CREATE TRIGGER park_area_links_immutable_identity BEFORE UPDATE OF area_id, main_park_id ON park_area_links
BEGIN SELECT RAISE(ABORT, 'Replace park area membership using delete and insert.'); END;

CREATE TRIGGER catalog_link_revision_park_area_links_rest_stop_update
AFTER UPDATE OF is_rest_stop ON park_area_links
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;
