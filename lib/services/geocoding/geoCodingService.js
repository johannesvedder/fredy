/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { getGeocoordinatesByAddress } from '../storage/listingsStorage.js';
import {
  extractPostcode,
  geocode as nominatimGeocode,
  isPaused as isNominatimPaused,
} from './client/nominatimClient.js';
import { DEFAULT_COUNTRIES } from '../providers/countries.js';
import { getProviderIdsForCountries } from '../providers/providerCountries.js';
import logger from '../logger.js';

/** Coordinates this process received from the postcode-validating Nominatim client. */
const validatedCoordinates = new Map();
/** Maximum retained entries; insertion order makes eviction deterministic. */
const MAX_VALIDATED_COORDINATES = 1000;

/**
 * An address with a trailing parenthesis removed, or null when there is nothing to remove.
 *
 * Kleinanzeigen writes how far a listing is from the searched point into the address, so what
 * reaches the geocoder is `40217 Unterbilk (0.6 km)`. Nominatim treats the distance as part of the
 * place name and answers "no such place", which is not an error: the listing is stored without
 * coordinates, so no area filter can judge it and no travel time is computed.
 *
 * Only the last parenthesis, only at the end, and only if something is left. Anything a portal puts
 * after the address is the portal talking about the listing rather than naming the place.
 *
 * @param {string} address
 * @returns {string|null}
 */
function withoutTrailingParenthesis(address) {
  const trimmed = address.replace(/\s*\([^()]*\)\s*$/, '').trim();
  return trimmed.length > 0 && trimmed !== address.trim() ? trimmed : null;
}

/**
 * Geocodes an address using Nominatim or cached results from the database.
 *
 * @param {string} address - The address to geocode.
 * @param {string[]} [countries] - ISO 3166-1 alpha-2 codes to search in. Defaults to Germany, which
 *   is what every provider that declares nothing resolves to.
 * @param {Object} [options]
 * @param {boolean} [options.skipCache=false] - Ignore listing-backed coordinates, used by a manual retry.
 * @returns {Promise<{lat: number, lng: number}|null>} The geocoordinates or null if error. {lat: -1, lng: -1} if not found.
 */
export async function geocodeAddress(address, countries = [...DEFAULT_COUNTRIES], { skipCache = false } = {}) {
  if (!address) {
    return null;
  }

  try {
    const postcode = extractPostcode(address, countries);
    const cacheKey = `${[...countries].sort().join(',')}|${address}`;
    if (!skipCache && validatedCoordinates.has(cacheKey)) {
      return validatedCoordinates.get(cacheKey);
    }
    // Listing-backed rows predate postcode validation and may contain the very bad coordinate this
    // path now fixes. They cannot prove which postcode their coordinate belongs to, so postcoded
    // addresses are revalidated instead of inheriting an old wrong answer. Other validated address
    // text still benefits from the existing persistent cache.
    if (!skipCache && postcode == null) {
      const cachedCoordinates = getGeocoordinatesByAddress(address, await getProviderIdsForCountries(countries));
      if (cachedCoordinates) {
        logger.debug(`Found cached geocoordinates for address: ${address}`);
        return cachedCoordinates;
      }
    }

    // Each retry goes through the throttled client. The list is fixed and de-duplicated, so a bad
    // portal address can cost at most three requests: as written, without a trailing aside, and the
    // postcode alone. An outage stops immediately rather than multiplying requests during backoff.
    const candidates = [address, withoutTrailingParenthesis(address), postcode].filter(
      (candidate, index, all) => candidate != null && all.indexOf(candidate) === index,
    );
    let coordinates = { lat: -1, lng: -1 };
    for (const candidate of candidates) {
      if (candidate !== address) {
        logger.debug(`No coordinates for '${address}'. Trying '${candidate}'.`);
      }
      coordinates = await nominatimGeocode(candidate, countries);
      if (coordinates == null) return null;
      if (coordinates.lat !== -1 && coordinates.lng !== -1) {
        if (postcode != null) {
          validatedCoordinates.set(cacheKey, coordinates);
          if (validatedCoordinates.size > MAX_VALIDATED_COORDINATES) {
            validatedCoordinates.delete(validatedCoordinates.keys().next().value);
          }
        }
        return coordinates;
      }
    }
    return coordinates;
  } catch (error) {
    logger.error('Error during geocoding:', error);
    return null;
  }
}

/**
 * Checks if we are currently in a rate limit pause.
 * @returns {boolean}
 */
export function isGeocodingPaused() {
  return isNominatimPaused();
}
