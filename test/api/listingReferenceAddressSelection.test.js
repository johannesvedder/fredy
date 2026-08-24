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

vi.mock('../../lib/services/storage/listingsStorage.js', () => ({
  getListingById: () => ({ ...listing }),
  getListingsForMap: () => ({ listings: [{ ...listing }] }),
}));
vi.mock('../../lib/services/storage/jobStorage.js', () => ({
  getJob: () => ({
    id: 'job-1',
    userId: 'owner-1',
    commuteFilter: { addressLabels: ['Work', 'Broken'], limits: {} },
  }),
}));
vi.mock('../../lib/services/storage/settingsStorage.js', () => ({
  getUserSettings: () => ({
    home_addresses: [
      { label: 'Work', address: 'Work', coords: { lat: 52.4, lng: 13.3 } },
      { label: 'School', address: 'School', coords: { lat: 52.3, lng: 13.2 } },
      { label: 'Broken', address: 'Broken', coords: { lat: -1, lng: -1 } },
    ],
  }),
  getSettings: async () => ({ demoMode: false }),
}));
vi.mock('../../lib/api/security.js', () => ({ isAdmin: () => false }));

const listingsPlugin = (await import('../../lib/api/routes/listingsRouter.js')).default;

async function buildApp() {
  const app = Fastify();
  app.addHook('onRequest', async (request) => {
    /** @type {any} */ (request).session = { currentUser: 'viewer-1' };
  });
  await app.register(listingsPlugin);
  await app.ready();
  return app;
}

describe('listing reference-address selection', () => {
  let app;

  beforeEach(async () => {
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

  it('returns the same selected addresses and journeys for the listings map', async () => {
    const response = await app.inject({ method: 'GET', url: '/map?jobId=job-1' });
    const body = response.json();

    expect(response.statusCode).toBe(200);
    expect(body.referenceAddresses.map((address) => address.label)).toEqual(['Work']);
    expect(body.listings[0].travelTimes.map((travelTime) => travelTime.label)).toEqual(['Work']);
  });
});
