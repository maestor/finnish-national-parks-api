-- Automatic link plans read this revision before reading the catalog. Any
-- change to a planning input invalidates the plan before it can be applied.
BEGIN;

CREATE TABLE IF NOT EXISTS catalog_link_revision (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  revision INTEGER NOT NULL CONSTRAINT catalog_link_revision_matches CHECK (revision >= 0)
);
INSERT OR IGNORE INTO catalog_link_revision (id, revision) VALUES (1, 0);

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_parks_insert AFTER INSERT ON parks
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_parks_update AFTER UPDATE OF id, slug, name, catalog_status, type_id, managed_by_lipas_import,
  trail_publication_role, removed, area_link_only, boundary_geojson,
  bbox_min_lon, bbox_min_lat, bbox_max_lon, bbox_max_lat ON parks
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_parks_delete AFTER DELETE ON parks
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_park_visits_insert AFTER INSERT ON park_visits
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_park_visits_update AFTER UPDATE OF park_id ON park_visits
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_park_visits_delete AFTER DELETE ON park_visits
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_park_area_links_insert AFTER INSERT ON park_area_links
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_park_area_links_update AFTER UPDATE OF area_id, main_park_id ON park_area_links
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_park_area_links_delete AFTER DELETE ON park_area_links
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_park_area_auto_link_exclusions_insert AFTER INSERT ON park_area_auto_link_exclusions
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_park_area_auto_link_exclusions_update AFTER UPDATE OF area_id ON park_area_auto_link_exclusions
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_park_area_auto_link_exclusions_delete AFTER DELETE ON park_area_auto_link_exclusions
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_trail_area_links_insert AFTER INSERT ON trail_area_links
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_trail_area_links_update AFTER UPDATE ON trail_area_links
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_trail_area_links_delete AFTER DELETE ON trail_area_links
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_osm_trail_sources_insert AFTER INSERT ON osm_trail_sources
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_osm_trail_sources_update AFTER UPDATE OF trail_id ON osm_trail_sources
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_osm_trail_sources_delete AFTER DELETE ON osm_trail_sources
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_curated_trail_sources_insert AFTER INSERT ON curated_trail_sources
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_curated_trail_sources_update AFTER UPDATE OF trail_id ON curated_trail_sources
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

CREATE TRIGGER IF NOT EXISTS catalog_link_revision_curated_trail_sources_delete AFTER DELETE ON curated_trail_sources
BEGIN UPDATE catalog_link_revision SET revision = revision + 1 WHERE id = 1; END;

COMMIT;
