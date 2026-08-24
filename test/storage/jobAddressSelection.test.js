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

const { applyTravelTimeSelectionForJob } = await import('../../lib/services/storage/listingsStorage.js');

describe('applying a job reference-address selection', () => {
  beforeEach(() => {
    db = new Database(':memory:');
    db.exec(`
      CREATE TABLE listings (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        travel_times_at INTEGER,
        travel_times_failures INTEGER DEFAULT 0
      );
      CREATE TABLE listing_travel_times (
        listing_id TEXT NOT NULL,
        label TEXT NOT NULL
      );
      INSERT INTO listings VALUES ('a', 'job-1', 123, 4), ('b', 'job-2', 456, 2);
      INSERT INTO listing_travel_times VALUES
        ('a', 'Work'), ('a', 'School'), ('b', 'School');
    `);
  });

  afterEach(() => db.close());

  it('prunes disabled rows and marks only that job dirty', () => {
    applyTravelTimeSelectionForJob('job-1', ['Work']);

    expect(db.prepare(`SELECT label FROM listing_travel_times WHERE listing_id = 'a'`).all()).toEqual([
      { label: 'Work' },
    ]);
    expect(db.prepare(`SELECT label FROM listing_travel_times WHERE listing_id = 'b'`).all()).toEqual([
      { label: 'School' },
    ]);
    expect(db.prepare(`SELECT travel_times_at, travel_times_failures FROM listings WHERE id = 'a'`).get()).toEqual({
      travel_times_at: null,
      travel_times_failures: 0,
    });
    expect(db.prepare(`SELECT travel_times_at, travel_times_failures FROM listings WHERE id = 'b'`).get()).toEqual({
      travel_times_at: 456,
      travel_times_failures: 2,
    });
  });

  it('removes every stored journey for an explicit empty selection', () => {
    applyTravelTimeSelectionForJob('job-1', []);

    expect(db.prepare(`SELECT label FROM listing_travel_times WHERE listing_id = 'a'`).all()).toEqual([]);
  });
});
