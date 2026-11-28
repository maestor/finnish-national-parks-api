CREATE TABLE park_area_links (
  area_id INTEGER PRIMARY KEY NOT NULL REFERENCES parks(id),
  main_park_id INTEGER NOT NULL REFERENCES parks(id),
  CHECK (area_id <> main_park_id)
);
CREATE INDEX park_area_links_main_park_idx ON park_area_links(main_park_id, area_id);

CREATE TABLE visit_areas (
  visit_id INTEGER NOT NULL REFERENCES park_visits(id) ON DELETE CASCADE,
  area_id INTEGER NOT NULL REFERENCES park_area_links(area_id),
  PRIMARY KEY (visit_id, area_id)
);
CREATE INDEX visit_areas_area_idx ON visit_areas(area_id, visit_id);

CREATE TRIGGER park_area_links_require_eligible_parks BEFORE INSERT ON park_area_links
WHEN NOT EXISTS (
  SELECT 1 FROM parks p JOIN park_types t ON t.id = p.type_id
  WHERE p.id = NEW.main_park_id AND p.catalog_status = 'active'
    AND t.slug NOT IN ('walking-trail', 'nature-trail', 'hiking-trail')
)
OR NOT EXISTS (
  SELECT 1 FROM parks p JOIN park_types t ON t.id = p.type_id
  WHERE p.id = NEW.area_id AND p.catalog_status = 'active'
    AND t.slug NOT IN ('walking-trail', 'nature-trail', 'hiking-trail')
)
OR EXISTS (SELECT 1 FROM park_area_links WHERE area_id = NEW.main_park_id)
OR EXISTS (SELECT 1 FROM park_area_links WHERE main_park_id = NEW.area_id)
OR EXISTS (SELECT 1 FROM park_visits WHERE park_id = NEW.area_id)
BEGIN SELECT RAISE(ABORT, 'Park area membership requires eligible parks.'); END;

CREATE TRIGGER park_area_links_immutable_identity BEFORE UPDATE ON park_area_links
BEGIN SELECT RAISE(ABORT, 'Replace park area membership using delete and insert.'); END;

CREATE TRIGGER park_area_links_protect_assigned_area BEFORE DELETE ON park_area_links
WHEN EXISTS (SELECT 1 FROM visit_areas WHERE area_id = OLD.area_id)
BEGIN SELECT RAISE(ABORT, 'Remove visit area assignments before unlinking.'); END;

CREATE TRIGGER visit_areas_require_membership BEFORE INSERT ON visit_areas
WHEN NOT EXISTS (
  SELECT 1 FROM park_area_links l
  JOIN park_visits v ON v.park_id = l.main_park_id
  JOIN parks a ON a.id = l.area_id
  WHERE v.id = NEW.visit_id AND l.area_id = NEW.area_id AND a.catalog_status = 'active'
    AND a.type_id NOT IN (SELECT id FROM park_types WHERE slug IN ('walking-trail', 'nature-trail', 'hiking-trail'))
)
BEGIN SELECT RAISE(ABORT, 'Visit area must be an active subarea of the visit park.'); END;

CREATE TRIGGER visit_areas_immutable_identity BEFORE UPDATE ON visit_areas
BEGIN SELECT RAISE(ABORT, 'Replace visit area assignments using delete and insert.'); END;

CREATE TRIGGER park_visits_require_main_park_on_insert BEFORE INSERT ON park_visits
WHEN EXISTS (SELECT 1 FROM park_area_links WHERE area_id = NEW.park_id)
BEGIN SELECT RAISE(ABORT, 'Create the visit under the main park.'); END;

CREATE TRIGGER park_visits_require_main_park_on_move BEFORE UPDATE OF park_id ON park_visits
WHEN NEW.park_id <> OLD.park_id AND (
  EXISTS (SELECT 1 FROM park_area_links WHERE area_id = NEW.park_id)
  OR EXISTS (SELECT 1 FROM visit_areas WHERE visit_id = OLD.id)
)
BEGIN SELECT RAISE(ABORT, 'Move the visit to a main park after removing area assignments.'); END;
