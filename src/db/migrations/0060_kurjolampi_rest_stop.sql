-- Reclassify the existing Kurjolampi membership without replacing it or its visits.
UPDATE park_area_links SET is_rest_stop = 1
WHERE area_id = (SELECT id FROM parks WHERE lipas_id = 9002612)
  AND main_park_id = (SELECT id FROM parks WHERE lipas_id = 606198)
  AND is_rest_stop = 0;
