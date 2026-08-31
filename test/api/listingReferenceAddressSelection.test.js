/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import Fastify from 'fastify';

const listing = {
  id: 'listing-1',
  job_id: 'job-1',
  price: 1000,
  dealType: 'rent',
  distances: [
    { label: 'Work', meters: 1000 },
    { label: 'School', meters: 2000 },
    { label: 'Broken', meters: 3000 },
  ],
  travelTimes: [
    { label: 'Work', transit: { minutes: 10 } },
    { label: 'School', transit: { minutes: 20 } },
    { label: 'Broken', transit: { minutes: 30 } },
  ],
};

let jobs;
let mapListings;
let settingsByUser;
const getListingsForMap = vi.fn(() => ({ listings: mapListings.map((entry) => ({ ...entry })) }));
const getUserSettings = vi.fn((userId) => settingsByUser[userId]);

vi.mock('../../lib/services/storage/listingsStorage.js', () => ({
  getListingById: () => ({ ...listing }),
  getListingsForMap,
}));
vi.mock('../../lib/services/storage/jobStorage.js', () => ({
  getJob: (jobId) => jobs[jobId] ?? null,
  getJobs: () => Object.values(jobs),
}));
vi.mock('../../lib/services/storage/settingsStorage.js', () => ({
  getUserSettings,
  getSettings: async () => ({ demoMode: false }),
}));
vi.mock('../../lib/api/security.js', () => ({ isAdmin: (request) => request.currentUser?.isAdmin === true }));

const listingsPlugin = (await import('../../lib/api/routes/listingsRouter.js')).default;

async function buildApp(currentUser = { id: 'viewer-1', isAdmin: false }) {
  const app = Fastify();
  app.addHook('onRequest', async (request) => {
    /** @type {any} */ (request).session = { currentUser: currentUser.id };
    /** @type {any} */ (request).currentUser = currentUser;
  });
  await app.register(listingsPlugin);
  await app.ready();
  return app;
}

describe('listing reference-address selection', () => {
  let app;

  beforeEach(async () => {
    jobs = {
      'job-1': {
        id: 'job-1',
        userId: 'owner-1',
        shared_with_user: ['viewer-1'],
        commuteFilter: { addressLabels: ['Work', 'Broken'], limits: {} },
      },
    };
    settingsByUser = {
      'owner-1': {
        home_addresses: [
          { label: 'Work', address: 'Work Street 1', coords: { lat: 52.4, lng: 13.3 } },
          { label: 'School', address: 'School Street 2', coords: { lat: 52.3, lng: 13.2 } },
          { label: 'Broken', address: 'Broken', coords: { lat: -1, lng: -1 } },
        ],
      },
    };
    mapListings = [{ ...listing }];
    getListingsForMap.mockClear();
    getUserSettings.mockClear();
    app = await buildApp();
  });

  afterEach(() => app.close());

  it('returns only the owning job selected, geocoded addresses on listing detail', async () => {
    const response = await app.inject({ method: 'GET', url: '/listing-1' });
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body.referenceAddresses.map((address) => address.label)).toEqual(['Work']);
    expect(body.distances.map((distance) => distance.label)).toEqual(['Work']);
    expect(body.travelTimes.map((travelTime) => travelTime.label)).toEqual(['Work']);
  });

  it('returns the same selected addresses and journeys for a job-specific listings map', async () => {
    const response = await app.inject({ method: 'GET', url: '/map?jobId=job-1' });
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body.referenceAddresses.map((address) => address.label)).toEqual(['Work']);
    expect(body.listings[0].travelTimes.map((travelTime) => travelTime.label)).toEqual(['Work']);
  });

  it('answers the same for unknown and foreign jobs before reading listings or owner settings', async () => {
    jobs['job-1'].shared_with_user = [];

    const foreignResponse = await app.inject({ method: 'GET', url: '/map?jobId=job-1' });
    const unknownResponse = await app.inject({ method: 'GET', url: '/map?jobId=unknown-job' });

    expect([foreignResponse.statusCode, unknownResponse.statusCode]).toEqual([404, 404]);
    expect(foreignResponse.body).toBe(unknownResponse.body);
    expect(getListingsForMap).not.toHaveBeenCalled();
    expect(getUserSettings).not.toHaveBeenCalled();
    for (const response of [foreignResponse, unknownResponse]) {
      expect(response.body).not.toContain('Work');
      expect(response.body).not.toContain('Work Street 1');
      expect(response.body).not.toContain('52.4');
      expect(response.body).not.toContain('13.3');
    }
  });

  it('returns selected addresses from an accessible job with no map listings', async () => {
    mapListings = [];

    const response = await app.inject({ method: 'GET', url: '/map' });
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body.listings).toEqual([]);
    expect(body.referenceAddresses.map((address) => address.label)).toEqual(['Work']);
  });

  it('unions every accessible job address while filtering each mixed-job listing by its own selection', async () => {
    jobs['job-2'] = {
      id: 'job-2',
      userId: 'owner-2',
      shared_with_user: ['viewer-1'],
      commuteFilter: { addressLabels: ['School'], limits: {} },
    };
    jobs['job-3'] = {
      id: 'job-3',
      userId: 'owner-3',
      shared_with_user: [],
      commuteFilter: { addressLabels: ['Secret'], limits: {} },
    };
    settingsByUser['owner-2'] = {
      home_addresses: [{ label: 'School', address: 'School Street 2', coords: { lat: 52.3, lng: 13.2 } }],
    };
    settingsByUser['owner-3'] = {
      home_addresses: [{ label: 'Secret', address: 'Secret Street 3', coords: { lat: 51.1, lng: 12.2 } }],
    };
    mapListings = [{ ...listing }, { ...listing, id: 'listing-2', job_id: 'job-2' }];

    const response = await app.inject({ method: 'GET', url: '/map' });
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body.referenceAddresses.map((address) => address.label)).toEqual(['Work', 'School']);
    expect(body.listings.map((entry) => entry.distances.map((distance) => distance.label))).toEqual([
      ['Work'],
      ['School'],
    ]);
    expect(getUserSettings).not.toHaveBeenCalledWith('owner-3');
  });
});
