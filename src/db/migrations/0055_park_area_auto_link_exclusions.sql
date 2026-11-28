CREATE TABLE park_area_auto_link_exclusions (
  area_id INTEGER PRIMARY KEY NOT NULL REFERENCES parks(id)
);
