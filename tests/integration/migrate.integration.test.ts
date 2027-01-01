import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import { createClient } from '@libsql/client';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { getPendingMigrationNames, migrateDatabase } from '../../src/db/migrate.js';

describe('migrateDatabase', () => {
  let directory: string;
  let client: ReturnType<typeof createClient>;

  beforeEach(async () => {
    directory = await mkdtemp(join(tmpdir(), 'parks-migrate-'));
    client = createClient({
      url: `file:${join(directory, 'test.db')}`
    });
  });

  afterEach(async () => {
    await client.close();
    await rm(directory, { force: true, recursive: true });
  });

  it('applies each migration once even when called repeatedly', async () => {
    await migrateDatabase(client);
    await migrateDatabase(client);

    const migrations = await client.execute('SELECT name FROM schema_migrations ORDER BY name');
    const parkTypes = await client.execute('SELECT slug FROM park_types ORDER BY id');
    const parkColumns = await client.execute('PRAGMA table_info(parks)');
    const tripColumns = await client.execute('PRAGMA table_info(trips)');
    const tripStopColumns = await client.execute('PRAGMA table_info(trip_stops)');
    const visitImageColumns = await client.execute('PRAGMA table_info(visit_images)');
    const tripStopImageColumns = await client.execute('PRAGMA table_info(trip_stop_images)');
    const tripVisitColumns = await client.execute('PRAGMA table_info(park_visits)');
    const adminColumns = await client.execute('PRAGMA table_info(admins)');
    const adminInvitationTable = await client.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'admin_invitations'"
    );
    const tripPlannerBudgetTable = await client.execute(
      "SELECT name FROM sqlite_master WHERE type = 'table' AND name = 'trip_planner_budget_windows'"
    );
    const publicDataVersionColumns = await client.execute(
      'PRAGMA table_info(public_data_versions)'
    );
    const tripRouteColumns = await client.execute('PRAGMA table_info(trip_routes)');

    expect(migrations.rows.map((row) => String(row.name))).toEqual([
      '0000_init.sql',
      '0001_park_types.sql',
      '0002_admins.sql',
      '0003_visit_details.sql',
      '0004_visit_images.sql',
      '0005_removed_parks.sql',
      '0006_public_data_versions.sql',
      '0007_postal_code_and_nature_trails.sql',
      '0008_manual_catalog_parks.sql',
      '0009_park_logos.sql',
      '0010_park_maps.sql',
      '0011_refresh_park_type_slugs.sql',
      '0012_supported_catalog_types.sql',
      '0013_park_imported_editable_fields.sql',
      '0014_cultural_history_area_type.sql',
      '0015_rename_park_urls.sql',
      '0016_trips.sql',
      '0017_trip_stop_order.sql',
      '0018_trip_slug_and_starting_point.sql',
      '0019_trip_stops.sql',
      '0020_trip_stop_visited_on.sql',
      '0021_visit_exclude_from_route.sql',
      '0022_visit_location.sql',
      '0023_park_imported_marker_point.sql',
      '0024_trip_stop_images.sql',
      '0025_park_magnets.sql',
      '0026_year_review_shares.sql',
      '0027_date_range_review_shares.sql',
      '0028_trip_stop_display_name.sql',
      '0029_trip_featured_image.sql',
      '0030_admin_google_sub.sql',
      '0031_admin_invitations.sql',
      '0032_admin_super_admin.sql',
      '0033_trip_planner_budget_windows.sql',
      '0034_image_completion_identity.sql',
      '0035_image_derivative_upload_identity.sql',
      '0036_media_lifecycle.sql',
      '0037_media_upload_processing_claim.sql',
      '0038_trip_routes.sql',
      '0039_trip_route_waypoints.sql',
      '0040_trip_visit_publication_status.sql',
      '0041_trip_route_cache_fingerprints.sql',
      '0042_home_featured_visit.sql',
      '0043_park_featured_image.sql',
      '0044_park_description.sql',
      '0045_home_featured_park.sql',
      '0046_park_import_notifications.sql',
      '0047_trail_area_links.sql',
      '0048_trail_length.sql',
      '0049_osm_trails.sql',
      '0050_visit_trails.sql',
      '0051_trail_merges.sql',
      '0052_curated_trail_sources.sql',
      '0053_area_link_only_trails.sql',
      '0054_park_areas.sql',
      '0055_park_area_auto_link_exclusions.sql',
      '0056_catalog_link_revision.sql',
      '0057_visit_additional_locations.sql',
      '0058_linked_area_rest_stops.sql',
      '0059_retire_tammisaari_marine_area.sql',
      '0060_kurjolampi_rest_stop.sql',
      '0061_performance.sql'
    ]);
    expect(parkTypes.rows.map((row) => String(row.slug))).toEqual([
      'outdoor-recreation-area',
      'hiking-area',
      'wilderness-area',
      'national-park',
      'nature-reserve-area',
      'walking-trail',
      'nature-trail',
      'hiking-trail',
      'cultural-history-area'
    ]);
    expect(parkColumns.rows.some((row) => String(row.name) === 'removed')).toBe(true);
    expect(
      parkColumns.rows.some((row) => String(row.name) === 'length_km' && row.notnull === 0)
    ).toBe(true);
    expect(
      parkColumns.rows.some((row) => String(row.name) === 'imported_length_km' && row.notnull === 0)
    ).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'trail_publication_role')).toBe(
      true
    );
    const selectedSourceColumns = await client.execute('PRAGMA table_info(curated_trail_sources)');
    expect(selectedSourceColumns.rows.map((row) => String(row.name))).toEqual([
      'selection_key',
      'trail_id',
      'source_kind',
      'manifest_hash',
      'geometry_hash',
      'source_timestamp',
      'source_urls_json',
      'provenance_json'
    ]);
    const linkColumns = await client.execute('PRAGMA table_info(trail_area_links)');
    expect(linkColumns.rows.map((row) => String(row.name))).toEqual(
      expect.arrayContaining([
        'trail_id',
        'area_id',
        'override',
        'overlap_metres',
        'route_metres',
        'overlap_ratio',
        'geometry_fingerprint'
      ])
    );
    expect(parkColumns.rows.some((row) => String(row.name) === 'postal_code')).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'display_type_name')).toBe(true);
    expect(
      tripRouteColumns.rows
        .filter((row) => Number(row.pk) > 0)
        .sort((left, right) => Number(left.pk) - Number(right.pk))
        .map((row) => String(row.name))
    ).toEqual(['trip_id', 'fingerprint']);
    expect(parkColumns.rows.some((row) => String(row.name) === 'managed_by_lipas_import')).toBe(
      true
    );
    expect(parkColumns.rows.some((row) => String(row.name) === 'logo_key')).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'logo_updated_at')).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'map_key')).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'map_updated_at')).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'imported_name')).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'imported_slug')).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'imported_marker_lat')).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'imported_marker_lon')).toBe(true);
    expect(
      parkColumns.rows.some((row) => String(row.name) === 'description' && row.notnull === 0)
    ).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'has_magnet')).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'imported_has_magnet')).toBe(true);
    expect(parkColumns.rows.some((row) => String(row.name) === 'imported_location_label')).toBe(
      true
    );
    expect(parkColumns.rows.some((row) => String(row.name) === 'imported_display_type_name')).toBe(
      true
    );
    expect(tripColumns.rows.some((row) => String(row.name) === 'name')).toBe(true);
    expect(tripColumns.rows.some((row) => String(row.name) === 'slug')).toBe(true);
    expect(tripColumns.rows.some((row) => String(row.name) === 'description')).toBe(true);
    expect(tripColumns.rows.some((row) => String(row.name) === 'starting_point_label')).toBe(true);
    expect(tripColumns.rows.some((row) => String(row.name) === 'starting_point_lat')).toBe(true);
    expect(tripColumns.rows.some((row) => String(row.name) === 'starting_point_lon')).toBe(true);
    expect(tripStopColumns.rows.some((row) => String(row.name) === 'trip_id')).toBe(true);
    expect(tripStopColumns.rows.some((row) => String(row.name) === 'trip_stop_order')).toBe(true);
    expect(tripStopColumns.rows.some((row) => String(row.name) === 'visited_on')).toBe(true);
    expect(tripStopColumns.rows.some((row) => String(row.name) === 'label')).toBe(true);
    expect(tripStopColumns.rows.some((row) => String(row.name) === 'lat')).toBe(true);
    expect(tripStopColumns.rows.some((row) => String(row.name) === 'lon')).toBe(true);
    expect(tripStopColumns.rows.some((row) => String(row.name) === 'note')).toBe(true);
    expect(tripStopColumns.rows.some((row) => String(row.name) === 'display_name')).toBe(true);
    expect(visitImageColumns.rows.some((row) => String(row.name) === 'upload_key')).toBe(true);
    expect(tripStopImageColumns.rows.some((row) => String(row.name) === 'upload_key')).toBe(true);
    expect(tripVisitColumns.rows.some((row) => String(row.name) === 'trip_id')).toBe(true);
    expect(tripVisitColumns.rows.some((row) => String(row.name) === 'trip_stop_order')).toBe(true);
    expect(tripVisitColumns.rows.some((row) => String(row.name) === 'exclude_from_route')).toBe(
      true
    );
    expect(tripVisitColumns.rows.some((row) => String(row.name) === 'location_lat')).toBe(true);
    expect(tripVisitColumns.rows.some((row) => String(row.name) === 'location_lon')).toBe(true);
    expect(adminColumns.rows.some((row) => String(row.name) === 'google_sub')).toBe(true);
    expect(adminColumns.rows.some((row) => String(row.name) === 'super_admin')).toBe(true);
    expect(adminInvitationTable.rows).toHaveLength(1);
    expect(tripPlannerBudgetTable.rows).toHaveLength(1);
    expect(publicDataVersionColumns.rows.some((row) => String(row.name) === 'version')).toBe(true);
  });

  it('preserves existing trip and visit records as published and defaults new rows to drafts', async () => {
    await client.executeMultiple(`
      CREATE TABLE trips (id INTEGER PRIMARY KEY, name TEXT NOT NULL);
      CREATE TABLE park_visits (id INTEGER PRIMARY KEY, visited_on TEXT NOT NULL);
      INSERT INTO trips (id, name) VALUES (17, 'Vanha retki');
      INSERT INTO park_visits (id, visited_on) VALUES (29, '2025-06-01');
    `);
    const migrationSql = await readFile(
      new URL('../../src/db/migrations/0040_trip_visit_publication_status.sql', import.meta.url),
      'utf8'
    );
    await client.executeMultiple(migrationSql);
    await client.executeMultiple(`
      INSERT INTO trips (id, name) VALUES (18, 'Uusi retki');
      INSERT INTO park_visits (id, visited_on) VALUES (30, '2026-06-01');
    `);
    const tripStatuses = await client.execute('SELECT id, status FROM trips ORDER BY id');
    const visitStatuses = await client.execute('SELECT id, status FROM park_visits ORDER BY id');

    expect(tripStatuses.rows.map((row) => [Number(row.id), String(row.status)])).toEqual([
      [17, 'published'],
      [18, 'draft']
    ]);
    expect(visitStatuses.rows.map((row) => [Number(row.id), String(row.status)])).toEqual([
      [29, 'published'],
      [30, 'draft']
    ]);
  });

  it('backfills each legacy visit target as one additional area', async () => {
    await client.executeMultiple(`
      CREATE TABLE park_visits (id INTEGER PRIMARY KEY, route TEXT);
      INSERT INTO park_visits (id, route) VALUES
        (1, '  Rantaniitty, pohjoisosa / "Kylä"  '), (2, NULL), (3, char(9, 32, 10));
    `);
    const migrationSql = await readFile(
      new URL('../../src/db/migrations/0057_visit_additional_locations.sql', import.meta.url),
      'utf8'
    );
    await client.executeMultiple(migrationSql);
    const { rows } = await client.execute(
      'SELECT route, additional_areas, additional_trails FROM park_visits ORDER BY id'
    );

    expect(rows).toEqual([
      {
        route: '  Rantaniitty, pohjoisosa / "Kylä"  ',
        additional_areas: JSON.stringify(['Rantaniitty, pohjoisosa / "Kylä"']),
        additional_trails: '[]'
      },
      { route: null, additional_areas: null, additional_trails: '[]' },
      { route: '\t \n', additional_areas: null, additional_trails: '[]' }
    ]);
  });

  it('stores independent automatic and manual decisions with bounded measurements', async () => {
    await migrateDatabase(client);
    await client.execute(`INSERT INTO import_runs (id, source_url, active_count, imported_at, response_shape_version)
      VALUES (1, 'test', 4, '2026-11-10', 'test')`);
    for (const id of [1, 2, 3, 4]) {
      await client.execute({
        sql: `INSERT INTO parks (id, lipas_id, type_id, slug, name, location_label, boundary_geojson,
          bbox_min_lon, bbox_min_lat, bbox_max_lon, bbox_max_lat, marker_lon, marker_lat,
          catalog_status, last_import_run_id, created_at, updated_at)
          VALUES (?, ?, 111, ?, 'Test', '', '{}', 0, 0, 1, 1, 0, 0, 'active', 1, '2026-11-10', '2026-11-10')`,
        args: [id, id, `park-${id}`]
      });
    }
    const insert = (
      trailId: number,
      areaId: number,
      override: string | null,
      ratio: number | null
    ) =>
      client.execute({
        sql: `INSERT INTO trail_area_links
          (trail_id, area_id, automatic_match, override, overlap_ratio, created_at, updated_at)
          VALUES (?, ?, 1, ?, ?, '2026-11-10', '2026-11-10')`,
        args: [trailId, areaId, override, ratio]
      });
    await insert(1, 2, 'exclude', 0.5);
    await insert(1, 3, 'include', null);
    await expect(insert(1, 2, null, 0.5)).rejects.toThrow();
    await expect(insert(1, 1, null, 0.5)).rejects.toThrow();
    await expect(insert(1, 4, null, 1.1)).rejects.toThrow();
    await expect(insert(1, 4, 'invalid', 0.5)).rejects.toThrow();
    const links = await client.execute(
      'SELECT area_id, override FROM trail_area_links ORDER BY area_id'
    );
    expect(links.rows.map((row) => [row.area_id, row.override])).toEqual([
      [2, 'exclude'],
      [3, 'include']
    ]);
  });

  it('publishes the former marine subareas and only trails without another parent', async () => {
    await migrateDatabase(client);
    await client.executeMultiple(`
      DELETE FROM schema_migrations WHERE name = '0059_retire_tammisaari_marine_area.sql';
      INSERT INTO import_runs VALUES (1, 'fixture', 4, 'now', 'fixture');
      WITH fixtures(id, lipas_id, type_id, removed) AS (
        VALUES (1,9002301,112,0),(2,123,112,1),(3,124,4404,1),(4,125,4404,0)
      )
      INSERT INTO parks (id,lipas_id,type_id,slug,name,location_label,boundary_geojson,
        bbox_min_lon,bbox_min_lat,bbox_max_lon,bbox_max_lat,marker_lon,marker_lat,
        catalog_status,last_import_run_id,created_at,updated_at,removed,trail_publication_role)
      SELECT id,lipas_id,type_id,'custom-'||id,'park','place','{}',23,59,24,60,23,59,
        'active',1,'now','now',removed,IIF(type_id=4404,'area_member','independent') FROM fixtures;
      INSERT INTO park_area_links(area_id,main_park_id) VALUES (2,1);
      INSERT INTO trail_area_links(trail_id,area_id,automatic_match,created_at,updated_at)
        VALUES (3,1,1,'now','now'),(4,1,1,'now','now'),(4,2,1,'now','now');
    `);
    await migrateDatabase(client);
    expect(
      (
        await client.execute(
          'SELECT catalog_status,removed,trail_publication_role FROM parks ORDER BY id'
        )
      ).rows.map((row) => Array.from(row))
    ).toEqual([
      ['inactive', 1, 'independent'],
      ['active', 0, 'independent'],
      ['active', 0, 'independent'],
      ['active', 0, 'area_member']
    ]);
    expect((await client.execute('SELECT * FROM park_area_links')).rows).toHaveLength(0);
    expect(
      (await client.execute('SELECT area_id FROM park_area_auto_link_exclusions')).rows
    ).toEqual([{ area_id: 2 }]);
    expect((await client.execute('SELECT trail_id,area_id FROM trail_area_links')).rows).toEqual([
      { trail_id: 4, area_id: 2 }
    ]);
  });

  it('reports pending migrations without mutating a fresh database', async () => {
    const pendingBeforeApply = await getPendingMigrationNames(client);
    const schemaMigrationTableBeforeApply = await client.execute(`
      SELECT name
      FROM sqlite_master
      WHERE type = 'table' AND name = 'schema_migrations'
    `);

    await migrateDatabase(client);

    const pendingAfterApply = await getPendingMigrationNames(client);

    expect(pendingBeforeApply).toEqual([
      '0000_init.sql',
      '0001_park_types.sql',
      '0002_admins.sql',
      '0003_visit_details.sql',
      '0004_visit_images.sql',
      '0005_removed_parks.sql',
      '0006_public_data_versions.sql',
      '0007_postal_code_and_nature_trails.sql',
      '0008_manual_catalog_parks.sql',
      '0009_park_logos.sql',
      '0010_park_maps.sql',
      '0011_refresh_park_type_slugs.sql',
      '0012_supported_catalog_types.sql',
      '0013_park_imported_editable_fields.sql',
      '0014_cultural_history_area_type.sql',
      '0015_rename_park_urls.sql',
      '0016_trips.sql',
      '0017_trip_stop_order.sql',
      '0018_trip_slug_and_starting_point.sql',
      '0019_trip_stops.sql',
      '0020_trip_stop_visited_on.sql',
      '0021_visit_exclude_from_route.sql',
      '0022_visit_location.sql',
      '0023_park_imported_marker_point.sql',
      '0024_trip_stop_images.sql',
      '0025_park_magnets.sql',
      '0026_year_review_shares.sql',
      '0027_date_range_review_shares.sql',
      '0028_trip_stop_display_name.sql',
      '0029_trip_featured_image.sql',
      '0030_admin_google_sub.sql',
      '0031_admin_invitations.sql',
      '0032_admin_super_admin.sql',
      '0033_trip_planner_budget_windows.sql',
      '0034_image_completion_identity.sql',
      '0035_image_derivative_upload_identity.sql',
      '0036_media_lifecycle.sql',
      '0037_media_upload_processing_claim.sql',
      '0038_trip_routes.sql',
      '0039_trip_route_waypoints.sql',
      '0040_trip_visit_publication_status.sql',
      '0041_trip_route_cache_fingerprints.sql',
      '0042_home_featured_visit.sql',
      '0043_park_featured_image.sql',
      '0044_park_description.sql',
      '0045_home_featured_park.sql',
      '0046_park_import_notifications.sql',
      '0047_trail_area_links.sql',
      '0048_trail_length.sql',
      '0049_osm_trails.sql',
      '0050_visit_trails.sql',
      '0051_trail_merges.sql',
      '0052_curated_trail_sources.sql',
      '0053_area_link_only_trails.sql',
      '0054_park_areas.sql',
      '0055_park_area_auto_link_exclusions.sql',
      '0056_catalog_link_revision.sql',
      '0057_visit_additional_locations.sql',
      '0058_linked_area_rest_stops.sql',
      '0059_retire_tammisaari_marine_area.sql',
      '0060_kurjolampi_rest_stop.sql',
      '0061_performance.sql'
    ]);
    expect(schemaMigrationTableBeforeApply.rows).toEqual([]);
    expect(pendingAfterApply).toEqual([]);
  });

  it('renames the cultural history type and retags existing manual rows', async () => {
    await client.executeMultiple(`
      CREATE TABLE park_types (
        id INTEGER PRIMARY KEY,
        code INTEGER NOT NULL,
        name TEXT NOT NULL,
        slug TEXT NOT NULL
      );

      CREATE TABLE parks (
        id INTEGER PRIMARY KEY,
        managed_by_lipas_import INTEGER NOT NULL,
        type_id INTEGER NOT NULL,
        display_type_name TEXT,
        imported_display_type_name TEXT
      );
    `);

    await client.executeMultiple(`
      INSERT INTO park_types (id, code, name, slug)
      VALUES (9001, 9001, 'Tehdaskylä', 'factory-village');

      INSERT INTO parks (id, managed_by_lipas_import, type_id, display_type_name, imported_display_type_name)
      VALUES
        (1, 0, 103, 'Historia-alue', 'Historia-alue'),
        (2, 0, 9001, NULL, NULL),
        (3, 0, 9001, 'Maailmanperintökohde', 'Maailmanperintökohde'),
        (4, 0, 103, NULL, 'Historia-alue'),
        (5, 0, 103, 'Maailmanperintökohde', 'Maailmanperintökohde');
    `);

    const migrationSql = await readFile(
      new URL('../../src/db/migrations/0014_cultural_history_area_type.sql', import.meta.url),
      'utf8'
    );

    await client.executeMultiple(migrationSql);

    const parkTypes = await client.execute('SELECT id, name, slug FROM park_types WHERE id = 9001');
    const parks = await client.execute(
      'SELECT id, type_id, display_type_name, imported_display_type_name FROM parks ORDER BY id'
    );

    expect(parkTypes.rows).toEqual([
      {
        id: 9001,
        name: 'Historia-alue',
        slug: 'cultural-history-area'
      }
    ]);
    expect(parks.rows).toEqual([
      {
        display_type_name: null,
        id: 1,
        imported_display_type_name: null,
        type_id: 9001
      },
      {
        display_type_name: 'Tehdaskylä',
        id: 2,
        imported_display_type_name: 'Tehdaskylä',
        type_id: 9001
      },
      {
        display_type_name: 'Maailmanperintökohde',
        id: 3,
        imported_display_type_name: 'Maailmanperintökohde',
        type_id: 9001
      },
      {
        display_type_name: null,
        id: 4,
        imported_display_type_name: null,
        type_id: 9001
      },
      {
        display_type_name: 'Maailmanperintökohde',
        id: 5,
        imported_display_type_name: 'Maailmanperintökohde',
        type_id: 9001
      }
    ]);
  });

  it('backfills trip slugs and starting point columns for existing trips', async () => {
    await client.executeMultiple(`
      CREATE TABLE trips (
        id INTEGER PRIMARY KEY AUTOINCREMENT,
        name TEXT NOT NULL,
        description TEXT,
        created_at TEXT NOT NULL,
        updated_at TEXT NOT NULL
      );

      INSERT INTO trips (id, name, description, created_at, updated_at)
      VALUES
        (1, 'Kesäreissu 2026', 'Lapin kansallispuistoja.', '2026-06-01T00:00:00.000Z', '2026-06-01T00:00:00.000Z'),
        (2, 'Kesäreissu 2026', NULL, '2026-06-02T00:00:00.000Z', '2026-06-02T00:00:00.000Z'),
        (3, 'Öinen retki / yö', NULL, '2026-06-03T00:00:00.000Z', '2026-06-03T00:00:00.000Z');
    `);

    const migrationSql = await readFile(
      new URL('../../src/db/migrations/0018_trip_slug_and_starting_point.sql', import.meta.url),
      'utf8'
    );

    await client.executeMultiple(migrationSql);

    const trips = await client.execute(`
      SELECT
        id,
        slug,
        starting_point_label,
        starting_point_lat,
        starting_point_lon
      FROM trips
      ORDER BY id
    `);

    expect(trips.rows).toEqual([
      {
        id: 1,
        slug: 'kesareissu-2026',
        starting_point_label: null,
        starting_point_lat: null,
        starting_point_lon: null
      },
      {
        id: 2,
        slug: 'kesareissu-2026-2',
        starting_point_label: null,
        starting_point_lat: null,
        starting_point_lon: null
      },
      {
        id: 3,
        slug: 'oinen-retki-yo',
        starting_point_label: null,
        starting_point_lat: null,
        starting_point_lon: null
      }
    ]);
  });
});
