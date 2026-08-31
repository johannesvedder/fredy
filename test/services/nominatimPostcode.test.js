/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const root = (await import('node:path')).resolve('.');
const clientPath = root + '/lib/services/geocoding/client/nominatimClient.js';

let responses;
let urls;

const answer = (status, body = []) => ({
  status,
  statusText: String(status),
  ok: status >= 200 && status < 300,
  json: async () => body,
});

async function loadClient() {
  vi.resetModules();
  urls = [];
  vi.doMock('p-throttle', () => ({ default: () => (fn) => fn }));
  vi.doMock('node-fetch', () => ({
    default: async (url) => {
      urls.push(url);
      return responses.shift();
    },
  }));
  const client = await import(clientPath);
  client.__resetRateLimit();
  return client;
}

describe('Nominatim postcode validation', () => {
  beforeEach(() => {
    responses = [];
  });

  it('rejects a first result whose postcode contradicts the query', async () => {
    responses.push(
      answer(200, [
        { lat: '52.5120808', lon: '13.3896554', address: { postcode: '10117' } },
        { lat: '51.2219385', lon: '6.7844229', address: {} },
      ]),
    );
    const client = await loadClient();

    await expect(client.geocode('45659 Stadtmitte', ['de'])).resolves.toEqual({ lat: -1, lng: -1 });
    expect(urls[0]).toContain('addressdetails=1');
  });

  it.each([
    ['Austrian', '1030 Wien', ['at'], '1010'],
    ['Swiss', '8001 Zürich', ['ch'], '3000'],
  ])('rejects a contradictory postcode in %s scope', async (_label, query, countries, wrong) => {
    responses.push(answer(200, [{ lat: '1', lon: '2', address: { postcode: wrong } }]));
    const client = await loadClient();

    await expect(client.geocode(query, countries)).resolves.toEqual({ lat: -1, lng: -1 });
  });

  it('does not treat four digits as a postcode outside Austrian or Swiss scope', async () => {
    responses.push(answer(200, [{ lat: '52.52', lon: '13.4', address: { postcode: '10117' } }]));
    const client = await loadClient();

    await expect(client.geocode('Haus 1030, Berlin', ['de'])).resolves.toEqual({ lat: 52.52, lng: 13.4 });
  });

  it('prefers a postcode after a comma over an earlier house number in mixed scope', async () => {
    responses.push(answer(200, [{ lat: '52.52', lon: '13.4', address: { postcode: '10117' } }]));
    const client = await loadClient();

    await expect(client.geocode('Musterstraße 1030, 10117 Berlin', ['de', 'at'])).resolves.toEqual({
      lat: 52.52,
      lng: 13.4,
    });
  });

  it('uses the postcode after a house number when there is no comma', async () => {
    responses.push(answer(200, [{ lat: '52.52', lon: '13.4', address: { postcode: '10117' } }]));
    const client = await loadClient();

    await expect(client.geocode('Musterstraße 1030 10117 Berlin', ['de', 'at'])).resolves.toEqual({
      lat: 52.52,
      lng: 13.4,
    });
  });

  it('does not treat a lone house number before a locality as a postcode', async () => {
    responses.push(answer(200, [{ lat: '48.2', lon: '16.37', address: { postcode: '1010' } }]));
    const client = await loadClient();

    await expect(client.geocode('Musterstraße 1030 Wien', ['at'])).resolves.toEqual({ lat: 48.2, lng: 16.37 });
  });

  it('uses a matching result even when Nominatim ranks a different postcode first', async () => {
    responses.push(
      answer(200, [
        { lat: '52.5120808', lon: '13.3896554', address: { postcode: '10117' } },
        { lat: '51.6166565', lon: '7.1857027', address: { postcode: '45659' } },
      ]),
    );
    const client = await loadClient();

    await expect(client.geocode('45659 Stadtmitte', ['de'])).resolves.toEqual({
      lat: 51.6166565,
      lng: 7.1857027,
    });
  });

  it('preserves rate-limit semantics instead of treating an outage as not found', async () => {
    responses.push(answer(429));
    const client = await loadClient();

    await expect(client.geocode('45659 Stadtmitte', ['de'])).resolves.toBeNull();
    expect(client.isPaused()).toBe(true);
    expect(urls).toHaveLength(1);
  });
});
