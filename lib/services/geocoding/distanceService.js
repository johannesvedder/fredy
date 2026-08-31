/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { distancesToAddresses } from '../listings/distanceCalculator.js';
import {
  getListingsToCalculateDistance,
  getListingsForJobToRecalculateDistance,
  getListingsForUserToCalculateDistance,
  markTravelTimesDirty,
  updateListingDistances,
} from '../storage/listingsStorage.js';
import { getUserSettings, getAddresses } from '../storage/settingsStorage.js';
import { getJob } from '../storage/jobStorage.js';
import { addressesForJob } from '../../utils/commuteBudget.js';

/**
 * Calculates and updates distances for listings of a specific job.
 * Only processes listings where distances is null.
 *
 * @param {string} jobId
 * @param {string} userId
 * @param {import('../../utils/commuteBudget.js').CommuteFilter|null} [commuteFilter]
 * @returns {void}
 */
export function calculateDistanceForJob(jobId, userId, commuteFilter = null) {
  const addresses = addressesForJob(getAddresses(getUserSettings(userId)), commuteFilter);
  if (addresses.length === 0) {
    return;
  }

  const listings = getListingsToCalculateDistance(jobId);
  for (const listing of listings) {
    updateListingDistances(listing.id, distancesToAddresses(listing.latitude, listing.longitude, addresses));
  }
}

/**
 * Recomputes the stored distances of every valid geocoded listing owned by a user after the
 * user's address list changed, including hidden and inactive rows. Uses the already stored listing
 * coordinates, so no geocoding happens; only the (cheap) straight-line distances are recomputed.
 *
 * @param {string} userId
 * @param {import('../../types/listing.js').Address[]} addresses - The user's current address list.
 * @returns {void}
 */
export function updateDistancesForAddressChange(userId, addresses) {
  const listings = getListingsForUserToCalculateDistance(userId);
  const addressesByJob = new Map();
  for (const listing of listings) {
    if (!addressesByJob.has(listing.job_id)) {
      addressesByJob.set(listing.job_id, addressesForJob(addresses, getJob(listing.job_id)?.commuteFilter));
    }
    updateListingDistances(
      listing.id,
      distancesToAddresses(listing.latitude, listing.longitude, addressesByJob.get(listing.job_id)),
    );
  }

  // Travel times cannot be recomputed here - they need the network - so the listings are only put
  // back in front of the sweeper. Marking rather than deleting is what keeps this cheap: the sweeper
  // compares each stored journey against the addresses as they are now, so adding a third address
  // costs requests for that address alone, and renaming one costs nothing at all.
  markTravelTimesDirty(listings.map((listing) => listing.id));
}

/**
 * Recompute the stored distances of a single listing whose coordinates just changed.
 *
 * The reference addresses are the job owner's, not the caller's: a job can be shared, and the
 * distances belong to whoever's search this is - the same choice the scraping pipeline makes.
 *
 * With no addresses configured the distances are left as they are (NULL after a manual address
 * change), so a later sweep can still fill them in once the user has some.
 *
 * @param {string} listingId
 * @param {number} latitude
 * @param {number} longitude
 * @param {string} ownerUserId - The user the job belongs to.
 * @param {import('../../utils/commuteBudget.js').CommuteFilter|null} [commuteFilter]
 * @returns {void}
 */
export function updateDistancesForListing(listingId, latitude, longitude, ownerUserId, commuteFilter = null) {
  const addresses = addressesForJob(getAddresses(getUserSettings(ownerUserId)), commuteFilter);
  if (addresses.length === 0) {
    return;
  }

  updateListingDistances(listingId, distancesToAddresses(latitude, longitude, addresses));
}

/**
 * Replace the stored distances after a job changes which reference addresses it uses.
 *
 * @param {string} jobId
 * @param {string} ownerUserId
 * @param {import('../../utils/commuteBudget.js').CommuteFilter|null} commuteFilter
 * @returns {void}
 */
export function updateDistancesForJobAddressSelection(jobId, ownerUserId, commuteFilter) {
  const addresses = addressesForJob(getAddresses(getUserSettings(ownerUserId)), commuteFilter);
  for (const listing of getListingsForJobToRecalculateDistance(jobId)) {
    updateListingDistances(listing.id, distancesToAddresses(listing.latitude, listing.longitude, addresses));
  }
}
