/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

let updates;
let listings;
let jobs;

vi.mock('../../lib/services/storage/listingsStorage.js', () => ({
  getListingsToCalculateDistance: () => [],
  getListingsForJobToRecalculateDistance: () => [{ id: 'listing-1', latitude: 52.5, longitude: 13.4 }],
  getListingsForUserToCalculateDistance: () => listings,
  markTravelTimesDirty: () => {},
  updateListingDistances: (id, distances) => updates.push({ id, distances }),
}));
vi.mock('../../lib/services/storage/jobStorage.js', () => ({
  getJob: (jobId) => jobs[jobId],
}));
vi.mock('../../lib/services/storage/settingsStorage.js', () => ({
  getUserSettings: () => ({
    home_addresses: [
      { label: 'Work', address: 'Work', coords: { lat: 52.4, lng: 13.3 } },
      { label: 'School', address: 'School', coords: { lat: 52.3, lng: 13.2 } },
    ],
  }),
  getAddresses: (settings) => settings?.home_addresses ?? [],
}));

const { updateDistancesForAddressChange, updateDistancesForJobAddressSelection } =
  await import('../../lib/services/geocoding/distanceService.js');

describe('job reference-address distance selection', () => {
  beforeEach(() => {
    updates = [];
    listings = [];
    jobs = {};
  });

  it('stores distances only for enabled addresses', () => {
    updateDistancesForJobAddressSelection('job-1', 'owner-1', {
      action: 'notify',
      addressLabels: ['Work'],
      limits: {},
    });

    expect(updates).toHaveLength(1);
    expect(updates[0].distances.map((distance) => distance.label)).toEqual(['Work']);
  });

  it('stores an empty distance list for an explicit empty selection', () => {
    updateDistancesForJobAddressSelection('job-1', 'owner-1', {
      action: 'notify',
      addressLabels: [],
      limits: {},
    });

    expect(updates[0].distances).toEqual([]);
  });

  it('keeps each job selection when saved addresses change', () => {
    listings = [
      { id: 'work-listing', job_id: 'work-job', latitude: 52.5, longitude: 13.4 },
      { id: 'school-listing', job_id: 'school-job', latitude: 52.5, longitude: 13.4 },
    ];
    jobs = {
      'work-job': { commuteFilter: { addressLabels: ['Work'], limits: {} } },
      'school-job': { commuteFilter: { addressLabels: ['School'], limits: {} } },
    };
    const addresses = [
      { label: 'Work', address: 'Work', coords: { lat: 52.4, lng: 13.3 } },
      { label: 'School', address: 'School', coords: { lat: 52.3, lng: 13.2 } },
    ];

    updateDistancesForAddressChange('owner-1', addresses);

    expect(updates.map(({ id, distances }) => [id, distances.map((distance) => distance.label)])).toEqual([
      ['work-listing', ['Work']],
      ['school-listing', ['School']],
    ]);
  });
});
