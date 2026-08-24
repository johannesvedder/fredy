/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { distancesToAddresses } from '../../../lib/services/listings/distanceCalculator.js';

let db;

vi.mock('../../../lib/services/storage/SqliteConnection.js', () => ({
  default: {
    query: (sql, params = {}) => db.prepare(sql).all(params),
    execute: (sql, params = {}) => db.prepare(sql).run(params),
    withTransaction: (callback) => db.transaction(() => callback(db))(),
  },
}));
vi.mock('../../../lib/services/similarity-check/similarityCache.js', () => ({ removeEntry: vi.fn() }));

const listingsStorage = await import('../../../lib/services/storage/listingsStorage.js');

describe('job distance recalculation candidates', () => {
  beforeEach(() => {
    db = new Database(':memory:');
    db.exec(`
      CREATE TABLE listings (
        id TEXT PRIMARY KEY,
        job_id TEXT,
        provider TEXT,
        title TEXT,
        address TEXT,
        price REAL,
        size REAL,
        rooms REAL,
        latitude REAL,
        longitude REAL,
        distances TEXT,
        is_active INTEGER DEFAULT 1,
        manually_deleted INTEGER DEFAULT 0,
        inactive_since INTEGER,
        active_check_failures INTEGER DEFAULT 0
      );
    `);
    const insert = db.prepare(`
      INSERT INTO listings (id, job_id, latitude, longitude, distances, is_active, manually_deleted)
      VALUES (@id, @jobId, 52.5, 13.4, @distances, @isActive, 0)
    `);
    insert.run({
      id: 'hidden-listing',
      jobId: 'job-1',
      distances: JSON.stringify([{ label: 'Work', meters: 1000 }]),
      isActive: 1,
    });
    insert.run({
      id: 'inactive-listing',
      jobId: 'job-1',
      distances: JSON.stringify([{ label: 'Work', meters: 1000 }]),
      isActive: 0,
    });
  });

  afterEach(() => db.close());

  it('recalculates hidden and inactive listings before a hidden listing is restored', () => {
    listingsStorage.deleteListingsById(['hidden-listing']);

    const expandedAddresses = [
      { label: 'Work', address: 'Work', coords: { lat: 52.4, lng: 13.3 } },
      { label: 'School', address: 'School', coords: { lat: 52.3, lng: 13.2 } },
    ];
    const candidates = listingsStorage.getListingsForJobToRecalculateDistance('job-1');
    for (const candidate of candidates) {
      listingsStorage.updateListingDistances(
        candidate.id,
        distancesToAddresses(candidate.latitude, candidate.longitude, expandedAddresses),
      );
    }

    listingsStorage.restoreListingsById(['hidden-listing']);

    const rows = db.prepare('SELECT id, is_active, manually_deleted, distances FROM listings ORDER BY id').all();
    expect(candidates.map((candidate) => candidate.id).sort()).toEqual(['hidden-listing', 'inactive-listing']);
    expect(
      rows.map((row) => [row.id, row.is_active, row.manually_deleted, JSON.parse(row.distances).map((d) => d.label)]),
    ).toEqual([
      ['hidden-listing', 1, 0, ['Work', 'School']],
      ['inactive-listing', 0, 0, ['Work', 'School']],
    ]);
  });
});
