BEGIN;

ALTER TABLE park_visits ADD COLUMN additional_areas TEXT;
ALTER TABLE park_visits ADD COLUMN additional_trails TEXT NOT NULL DEFAULT '[]';

-- Preserve each former Kohde as a single name, including any punctuation.
UPDATE park_visits
SET additional_areas = json_array(trim(route, char(9, 10, 11, 12, 13, 32, 160)))
WHERE length(trim(route, char(9, 10, 11, 12, 13, 32, 160))) > 0;

COMMIT;
