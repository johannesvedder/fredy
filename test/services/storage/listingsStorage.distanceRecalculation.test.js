/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Database from 'better-sqlite3';
import { distancesToAddresses } from '../../../lib/services/listings/distanceCalculator.js';

let db;
let jobsById;

vi.mock('../../../lib/services/storage/SqliteConnection.js', () => ({
  default: {
    query: (sql, params = {}) => db.prepare(sql).all(params),
    execute: (sql, params = {}) => db.prepare(sql).run(params),
    withTransaction: (callback) => db.transaction(() => callback(db))(),
  },
}));
vi.mock('../../../lib/services/similarity-check/similarityCache.js', () => ({ removeEntry: vi.fn() }));
vi.mock('../../../lib/services/storage/jobStorage.js', () => ({ getJob: (jobId) => jobsById[jobId] }));

const listingsStorage = await import('../../../lib/services/storage/listingsStorage.js');
const { updateDistancesForAddressChange } = await import('../../../lib/services/geocoding/distanceService.js');

describe('job distance recalculation candidates', () => {
  beforeEach(() => {
    db = new Database(':memory:');
    jobsById = {
      'job-1': { id: 'job-1', userId: 'owner-1', commuteFilter: null },
      'foreign-job': { id: 'foreign-job', userId: 'owner-2', commuteFilter: null },
    };
    db.exec(`
      CREATE TABLE jobs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL
      );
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
        active_check_failures INTEGER DEFAULT 0,
        travel_times_at INTEGER,
        travel_times_failures INTEGER DEFAULT 0
      );
      INSERT INTO jobs (id, user_id) VALUES ('job-1', 'owner-1'), ('foreign-job', 'owner-2');
    `);
    const insert = db.prepare(`
      INSERT INTO listings
        (id, job_id, latitude, longitude, distances, is_active, manually_deleted, travel_times_at)
      VALUES (@id, @jobId, @latitude, @longitude, @distances, @isActive, @manuallyDeleted, @travelTimesAt)
    `);
    insert.run({
      id: 'hidden-listing',
      jobId: 'job-1',
      latitude: 52.5,
      longitude: 13.4,
      distances: JSON.stringify([{ label: 'Work', meters: 1000 }]),
      isActive: 1,
      manuallyDeleted: 0,
      travelTimesAt: 123,
    });
    insert.run({
      id: 'inactive-listing',
      jobId: 'job-1',
      latitude: 52.5,
      longitude: 13.4,
      distances: JSON.stringify([{ label: 'Work', meters: 1000 }]),
      isActive: 0,
      manuallyDeleted: 0,
      travelTimesAt: 123,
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

  it('updates every owned legacy listing before hidden or inactive rows return', () => {
    listingsStorage.deleteListingsById(['hidden-listing']);
    const insert = db.prepare(`
      INSERT INTO listings
        (id, job_id, latitude, longitude, distances, is_active, manually_deleted, travel_times_at)
      VALUES (?, ?, ?, ?, ?, 1, 0, 123)
    `);
    insert.run('foreign-listing', 'foreign-job', 52.5, 13.4, JSON.stringify([{ label: 'Work', meters: 1000 }]));
    insert.run('invalid-listing', 'job-1', -1, -1, JSON.stringify([{ label: 'Work', meters: 1000 }]));

    const expandedAddresses = [
      { label: 'Work', address: 'Work', coords: { lat: 52.4, lng: 13.3 } },
      { label: 'School', address: 'School', coords: { lat: 52.3, lng: 13.2 } },
    ];
    updateDistancesForAddressChange('owner-1', expandedAddresses);

    const beforeRestore = db
      .prepare(
        `SELECT id, is_active, manually_deleted, distances, travel_times_at
         FROM listings
         ORDER BY id`,
      )
      .all();
    const byId = Object.fromEntries(beforeRestore.map((row) => [row.id, row]));
    for (const id of ['hidden-listing', 'inactive-listing']) {
      expect(JSON.parse(byId[id].distances).map((distance) => distance.label)).toEqual(['Work', 'School']);
      expect(byId[id].travel_times_at).toBeNull();
    }
    expect([byId['hidden-listing'].manually_deleted, byId['inactive-listing'].is_active]).toEqual([1, 0]);
    expect(JSON.parse(byId['foreign-listing'].distances).map((distance) => distance.label)).toEqual(['Work']);
    expect(JSON.parse(byId['invalid-listing'].distances).map((distance) => distance.label)).toEqual(['Work']);
    expect([byId['foreign-listing'].travel_times_at, byId['invalid-listing'].travel_times_at]).toEqual([123, 123]);

    listingsStorage.restoreListingsById(['hidden-listing']);
    db.prepare(`UPDATE listings SET is_active = 1 WHERE id = 'inactive-listing'`).run();
    const restored = db
      .prepare(`SELECT id, distances FROM listings WHERE id IN ('hidden-listing', 'inactive-listing') ORDER BY id`)
      .all();
    expect(restored.map((row) => JSON.parse(row.distances).map((distance) => distance.label))).toEqual([
      ['Work', 'School'],
      ['Work', 'School'],
    ]);
  });
});
