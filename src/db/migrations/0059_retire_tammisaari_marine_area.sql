-- The marine conservation boundary is too broad for a visitor destination.
-- Keep the original row for history. Visit assignment guards must abort the
-- transaction if a membership needs manual review before it can be removed.
BEGIN;

INSERT OR IGNORE INTO park_area_auto_link_exclusions (area_id)
SELECT area_id FROM park_area_links
WHERE main_park_id = (SELECT id FROM parks WHERE lipas_id = 9002301);

UPDATE parks SET removed = 0, updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE id IN (
  SELECT area_id FROM park_area_links
  WHERE main_park_id = (SELECT id FROM parks WHERE lipas_id = 9002301)
) AND catalog_status = 'active';

DELETE FROM park_area_links
WHERE main_park_id = (SELECT id FROM parks WHERE lipas_id = 9002301);

-- Only republish trails losing their last effective membership. The next
-- special-park import measures overlaps again against the remaining areas.
WITH effective_links AS (
  SELECT trail_id, area_id FROM trail_area_links
  WHERE override = 'include' OR (automatic_match = 1 AND override IS NULL)
)
UPDATE parks SET trail_publication_role = 'independent', removed = 0,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE catalog_status = 'active' AND area_link_only = 0 AND id IN (
  SELECT trail_id FROM effective_links
  WHERE area_id = (SELECT id FROM parks WHERE lipas_id = 9002301)
  EXCEPT
  SELECT trail_id FROM effective_links
  WHERE area_id <> (SELECT id FROM parks WHERE lipas_id = 9002301)
);

DELETE FROM trail_area_links WHERE area_id = (SELECT id FROM parks WHERE lipas_id = 9002301);

UPDATE parks SET catalog_status = 'inactive', removed = 1,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE lipas_id = 9002301;

UPDATE public_data_versions SET version = version + 1,
  updated_at = strftime('%Y-%m-%dT%H:%M:%fZ','now')
WHERE key = 'public-visits' AND changes() > 0;

COMMIT;
