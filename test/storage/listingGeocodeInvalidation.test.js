/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';

let db;

vi.mock('../../lib/services/storage/SqliteConnection.js', () => ({
  default: {
    query: (sql, params = {}) => db.prepare(sql).all(params),
    execute: (sql, params = {}) => db.prepare(sql).run(params),
    withTransaction: (callback) => db.transaction(() => callback(db))(),
  },
}));

const { updateListingGeocoordinates } = await import('../../lib/services/storage/listingsStorage.js');

describe('updating listing geocoordinates', () => {
  beforeEach(() => {
    db = new Database(':memory:');
    db.exec(`
      CREATE TABLE listings (
        id TEXT PRIMARY KEY,
        latitude REAL,
        longitude REAL,
        distances TEXT,
        travel_times_at INTEGER,
        travel_times_failures INTEGER DEFAULT 0
      );
      CREATE TABLE listing_travel_times (listing_id TEXT NOT NULL);
      INSERT INTO listings VALUES ('listing-1', 52.5, 13.4, '[]', 123, 4);
      INSERT INTO listing_travel_times VALUES ('listing-1');
    `);
  });

  afterEach(() => db.close());

  it('clears distances and journeys when a retry moves the listing', () => {
    updateListingGeocoordinates('listing-1', 51.6166565, 7.1857027);

    expect(
      db
        .prepare(
          `SELECT latitude, longitude, distances, travel_times_at, travel_times_failures
           FROM listings WHERE id = 'listing-1'`,
        )
        .get(),
    ).toEqual({
      latitude: 51.6166565,
      longitude: 7.1857027,
      distances: null,
      travel_times_at: null,
      travel_times_failures: 0,
    });
    expect(db.prepare(`SELECT * FROM listing_travel_times`).all()).toEqual([]);
  });
});
