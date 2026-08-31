/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, it, expect, vi, beforeEach } from 'vitest';
import Database from 'better-sqlite3';
import Fastify from 'fastify';
import { referenceDeparture } from '../../lib/services/transit/travelTimeService.js';

vi.mock('../../lib/services/transit/transitService.js', () => ({
  getNearbyStops: vi.fn(),
  getDepartures: vi.fn(),
}));
vi.mock('../../lib/services/logger.js', () => ({ default: { error: vi.fn(), warn: vi.fn(), info: vi.fn() } }));

const { refineTravelTimesForListing, travelTimeRowIsCurrent } = vi.hoisted(() => ({
  refineTravelTimesForListing: vi.fn(async () => true),
  travelTimeRowIsCurrent: vi.fn(() => true),
}));
const HOME = { label: 'Home', address: 'Home', coords: { lat: 52.52, lng: 13.405 } };
let transitJob;
let homeAddresses;

vi.mock('../../lib/services/listings/travelTimeSweeper.js', () => ({
  refineTravelTimesForListing,
  travelTimeRowIsCurrent,
}));
vi.mock('../../lib/services/storage/listingsStorage.js', () => ({
  getListingById: () => ({ id: 'listing-1', job_id: 'job-1', latitude: 52.517, longitude: 13.3888 }),
  getTravelTimesForListings: () => new Map(),
  toTravelTimeEntry: (row) => row,
  userCanAccessListing: () => true,
}));
vi.mock('../../lib/services/storage/jobStorage.js', () => ({ getJob: () => transitJob }));
vi.mock('../../lib/services/storage/settingsStorage.js', () => ({
  getSettings: async () => ({}),
  getUserSettings: () => ({ home_addresses: homeAddresses }),
  getAddresses: (settings) => settings?.home_addresses ?? [],
}));
vi.mock('../../lib/api/security.js', () => ({ isAdmin: () => false }));

import { getNearbyStops, getDepartures } from '../../lib/services/transit/transitService.js';
import transitPlugin from '../../lib/api/routes/transitRoute.js';

const STOP = { id: 'near', name: 'U Unter den Linden (Berlin)', lat: 52.516994, lng: 13.388876, distance: 12 };

/**
 * @returns {{promise: Promise<any>, resolve: (value: any) => void}}
 */
function deferred() {
  let resolve;
  const promise = new Promise((done) => {
    resolve = done;
  });
  return { promise, resolve };
}

/**
 * @returns {Promise<import('fastify').FastifyInstance>}
 */
async function buildApp() {
  const app = Fastify();
  app.addHook('onRequest', async (request) => {
    /** @type {any} */ (request).session = { currentUser: 'viewer-1' };
  });
  await app.register(transitPlugin, { prefix: '/api/transit' });
  return app;
}

beforeEach(() => {
  vi.clearAllMocks();
  transitJob = { id: 'job-1', userId: 'owner-1', commuteFilter: { addressLabels: ['Home'], limits: {} } };
  homeAddresses = [HOME];
});

describe('transit route', () => {
  describe('GET /stops/nearby', () => {
    it('returns the stops around a coordinate', async () => {
      getNearbyStops.mockResolvedValue([STOP]);
      const app = await buildApp();

      const response = await app.inject({ method: 'GET', url: '/api/transit/stops/nearby?lat=52.517&lng=13.3888' });

      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ stops: [STOP] });
      expect(getNearbyStops).toHaveBeenCalledWith(52.517, 13.3888, 3);
    });

    it('clamps the limit into a sane range', async () => {
      getNearbyStops.mockResolvedValue([]);
      const app = await buildApp();

      await app.inject({ method: 'GET', url: '/api/transit/stops/nearby?lat=52.5&lng=13.4&limit=99' });
      expect(getNearbyStops).toHaveBeenCalledWith(52.5, 13.4, 10);

      await app.inject({ method: 'GET', url: '/api/transit/stops/nearby?lat=52.5&lng=13.4&limit=nonsense' });
      expect(getNearbyStops).toHaveBeenLastCalledWith(52.5, 13.4, 3);
    });

    it.each([
      ['missing coordinates', '/api/transit/stops/nearby'],
      ['a missing longitude', '/api/transit/stops/nearby?lat=52.5'],
      ['an unparseable latitude', '/api/transit/stops/nearby?lat=north&lng=13.4'],
      ['an out-of-range latitude', '/api/transit/stops/nearby?lat=91&lng=13.4'],
      ['an out-of-range longitude', '/api/transit/stops/nearby?lat=52.5&lng=181'],
    ])('answers 400 for %s', async (_case, url) => {
      const app = await buildApp();

      const response = await app.inject({ method: 'GET', url });

      expect(response.statusCode).toBe(400);
      expect(getNearbyStops).not.toHaveBeenCalled();
    });

    it('answers 502 when the lookup throws', async () => {
      getNearbyStops.mockRejectedValue(new Error('upstream is down'));
      const app = await buildApp();

      const response = await app.inject({ method: 'GET', url: '/api/transit/stops/nearby?lat=52.5&lng=13.4' });

      expect(response.statusCode).toBe(502);
    });
  });

  describe('GET /travel-times', () => {
    it('passes the captured job selection context to the exact router', async () => {
      const app = await buildApp();

      const response = await app.inject({
        method: 'GET',
        url: '/api/transit/travel-times?listingId=listing-1',
      });

      expect(response.statusCode).toBe(200);
      expect(refineTravelTimesForListing).toHaveBeenCalledWith(
        expect.objectContaining({ id: 'listing-1', job_id: 'job-1' }),
        [HOME],
        expect.objectContaining({ jobId: 'job-1', userId: 'owner-1', now: expect.any(Number) }),
      );
      await app.close();
    });
  });

  describe('GET /departures', () => {
    it('passes a stop id straight through', async () => {
      getDepartures.mockResolvedValue({ stop: STOP, departures: [] });
      const app = await buildApp();

      const response = await app.inject({ method: 'GET', url: '/api/transit/departures?stopId=near&limit=4' });

      expect(response.statusCode).toBe(200);
      expect(getDepartures).toHaveBeenCalledWith({
        stopId: 'near',
        lat: null,
        lng: null,
        name: undefined,
        limit: 4,
      });
    });

    it('accepts coordinates plus a name instead of an id', async () => {
      getDepartures.mockResolvedValue({ stop: STOP, departures: [] });
      const app = await buildApp();

      await app.inject({
        method: 'GET',
        url: '/api/transit/departures?lat=52.517&lng=13.3888&name=U%20Unter%20den%20Linden',
      });

      expect(getDepartures).toHaveBeenCalledWith({
        stopId: undefined,
        lat: 52.517,
        lng: 13.3888,
        name: 'U Unter den Linden',
        limit: 8,
      });
    });

    it('answers 400 without an id and without coordinates', async () => {
      const app = await buildApp();

      const response = await app.inject({ method: 'GET', url: '/api/transit/departures?name=Somewhere' });

      expect(response.statusCode).toBe(400);
      expect(getDepartures).not.toHaveBeenCalled();
    });

    it('answers 502 when no board could be built', async () => {
      getDepartures.mockResolvedValue(null);
      const app = await buildApp();

      const response = await app.inject({ method: 'GET', url: '/api/transit/departures?stopId=near' });

      expect(response.statusCode).toBe(502);
      expect(response.json().error).toBe('No departures available');
    });
  });
});

describe('GET /travel-times persistence race', () => {
  it('returns no obsolete rows when the selected address moves during exact refinement', async () => {
    vi.resetModules();
    vi.doUnmock('../../lib/services/listings/travelTimeSweeper.js');
    vi.doUnmock('../../lib/services/storage/listingsStorage.js');

    const db = new Database(':memory:');
    db.exec(`
      CREATE TABLE jobs (
        id TEXT PRIMARY KEY,
        user_id TEXT NOT NULL,
        name TEXT,
        deal_type TEXT,
        shared_with_user TEXT NOT NULL DEFAULT '[]'
      );
      CREATE TABLE listings (
        id TEXT PRIMARY KEY,
        job_id TEXT NOT NULL,
        address TEXT,
        latitude REAL,
        longitude REAL,
        address_is_manual INTEGER NOT NULL DEFAULT 0,
        distances TEXT,
        status TEXT,
        connectivity TEXT,
        manually_deleted INTEGER NOT NULL DEFAULT 0,
        travel_times_at INTEGER,
        travel_times_failures INTEGER NOT NULL DEFAULT 0
      );
      CREATE TABLE watch_list (id TEXT PRIMARY KEY, listing_id TEXT, user_id TEXT);
      CREATE TABLE listing_travel_times (
        listing_id TEXT NOT NULL,
        label TEXT NOT NULL,
        origin_lat REAL NOT NULL,
        origin_lng REAL NOT NULL,
        transit_minutes INTEGER,
        transit_transfers INTEGER,
        transit_legs TEXT,
        car_minutes INTEGER,
        car_distance_meters INTEGER,
        car_geometry TEXT,
        bike_minutes INTEGER,
        bike_geometry TEXT,
        walk_minutes INTEGER,
        walk_geometry TEXT,
        via_stops TEXT,
        estimate_mode TEXT,
        is_estimate INTEGER NOT NULL,
        reference_time INTEGER NOT NULL,
        computed_at INTEGER NOT NULL,
        PRIMARY KEY (listing_id, label)
      );
    `);
    db.prepare(`INSERT INTO jobs (id, user_id, name, deal_type, shared_with_user) VALUES (?, ?, ?, ?, ?)`).run(
      'job-1',
      'owner-1',
      'Shared job',
      'rent',
      JSON.stringify(['viewer-1']),
    );
    db.prepare(
      `INSERT INTO listings (id, job_id, address, latitude, longitude, travel_times_at)
       VALUES (?, ?, ?, ?, ?, ?)`,
    ).run('listing-1', 'job-1', 'Old destination', 52.517, 13.3888, Date.now() - 1000);
    db.prepare(
      `INSERT INTO listing_travel_times (
         listing_id, label, origin_lat, origin_lng, transit_minutes, transit_transfers, via_stops,
         estimate_mode, is_estimate, reference_time, computed_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    ).run(
      'listing-1',
      'Home',
      HOME.coords.lat,
      HOME.coords.lng,
      25,
      1,
      JSON.stringify([{ name: 'Hbf', minutes: 18 }]),
      'transit',
      1,
      referenceDeparture(Date.now(), HOME.departure).getTime(),
      Date.now() - 1000,
    );

    vi.doMock('../../lib/services/storage/SqliteConnection.js', () => ({
      default: {
        query: (sql, params = {}) => db.prepare(sql).all(params),
        execute: (sql, params = {}) => db.prepare(sql).run(params),
        withTransaction: (callback) => db.transaction(() => callback(db))(),
      },
    }));
    vi.doMock('../../lib/services/similarity-check/similarityCache.js', () => ({ removeEntry: vi.fn() }));
    vi.doMock('../../lib/services/transit/transitousClient.js', () => ({ isTransitPaused: () => false }));

    const pausedRouting = deferred();
    const exactLookup = vi.fn(() => pausedRouting.promise);
    vi.doMock('../../lib/services/transit/travelTimeService.js', () => ({
      getStreetRoute: vi.fn(),
      getTravelTimes: exactLookup,
      referenceDeparture,
    }));

    transitJob = { id: 'job-1', userId: 'owner-1', commuteFilter: { addressLabels: ['Home'], limits: {} } };
    homeAddresses = [HOME];

    const plugin = (await import('../../lib/api/routes/transitRoute.js')).default;
    const app = Fastify();
    app.addHook('onRequest', async (request) => {
      /** @type {any} */ (request).session = { currentUser: 'viewer-1' };
    });
    await app.register(plugin, { prefix: '/api/transit' });

    try {
      const pending = app.inject({ method: 'GET', url: '/api/transit/travel-times?listingId=listing-1' });
      await vi.waitFor(() => expect(exactLookup).toHaveBeenCalledTimes(1));

      homeAddresses = [{ ...HOME, coords: { lat: 52.4, lng: 13.3 } }];
      db.prepare(`UPDATE listings SET travel_times_at = NULL WHERE id = ?`).run('listing-1');
      pausedRouting.resolve({ ok: true, times: { transit: { minutes: 31, transfers: 1 } } });

      const response = await pending;
      expect(response.statusCode).toBe(200);
      expect(response.json()).toEqual({ travelTimes: [] });
      expect(
        db.prepare(`SELECT transit_minutes FROM listing_travel_times WHERE listing_id = ?`).get('listing-1'),
      ).toEqual({
        transit_minutes: 25,
      });
    } finally {
      await app.close();
      db.close();
    }
  });
});
