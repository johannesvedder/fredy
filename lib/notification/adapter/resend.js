/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { Resend } from 'resend';
import { readAdapterReadme } from '../../services/markdown.js';
import { normalizeImageUrl } from '../../utils.js';
import { localizedEmail } from '../emailLocalization.js';
import { toPriceChangeListing } from '../priceChangeMessage.js';

const mapListings = (serviceName, jobKey, listings, baseUrl) =>
  listings.map((l) => {
    const image = normalizeImageUrl(l.image);
    return {
      title: l.title || '',
      link: l.link || '',
      address: l.address || '',
      size: l.size || '',
      price: l.price || '',
      commute: l.commute || '',
      image,
      hasImage: Boolean(image),
      fredyUrl: baseUrl && l.id ? `${baseUrl}/#/listings/listing/${l.id}` : null,
      serviceName,
      jobKey,
    };
  });

/**
 * @param {{serviceName: string, newListings: any[], notificationConfig: any[], jobKey: string, baseUrl: string, language?: string}} params
 * @returns {Promise<any>}
 */
export const send = async ({ serviceName, newListings, notificationConfig, jobKey, baseUrl, language }) => {
  const { apiKey, receiver, from } = notificationConfig.find((adapter) => adapter.id === config.id).fields;

  const to = receiver
    .trim()
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);

  const resend = new Resend(apiKey);

  const listings = mapListings(serviceName, jobKey, newListings, baseUrl);

  const { subject, html } = localizedEmail({
    language,
    event: 'newListing',
    serviceName,
    jobKey,
    listings,
  });

  const { error } = await resend.emails.send({
    from,
    to,
    subject,
    html,
  });

  if (!error) {
    return Promise.resolve();
  } else {
    return Promise.reject(error.message);
  }
};

/**
 * @param {{serviceName: string, priceChanges: any[], notificationConfig: any[], jobKey: string, baseUrl: string, language?: string}} params
 * @returns {Promise<any>}
 */
export const sendPriceChange = async ({ serviceName, priceChanges, notificationConfig, jobKey, baseUrl, language }) => {
  const { apiKey, receiver, from } = notificationConfig.find((adapter) => adapter.id === config.id).fields;

  const to = receiver
    .trim()
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);

  const resend = new Resend(apiKey);
  const changes = mapListings(serviceName, jobKey, priceChanges.map(toPriceChangeListing), baseUrl);

  const { subject, html } = localizedEmail({
    language,
    event: 'priceChange',
    serviceName,
    jobKey,
    listings: changes,
  });

  const { error } = await resend.emails.send({
    from,
    to,
    subject,
    html,
  });

  return error ? Promise.reject(error.message) : Promise.resolve();
};

export const config = {
  id: 'resend',
  name: 'Resend',
  description: 'Resend is being used to send new listings via mail.',
  readme: readAdapterReadme('resend.md'),
  fields: {
    apiKey: {
      type: 'text',
      label: 'Api Key',
      description: 'The Resend API key used to send emails.',
      // Never leaves the server for anyone who may not edit this channel.
      secret: true,
    },
    receiver: {
      type: 'email',
      label: 'Receiver Email',
      description: 'Comma-separated email addresses Fredy will send notifications to.',
      // Shown as the channel's destination in the UI.
      target: true,
    },
    from: {
      type: 'email',
      label: 'Sender Email',
      description:
        'The verified email address or domain you send from in Resend. Write it as "Fredy <you@yourdomain.com>" to get a display name in the inbox.',
    },
  },
};
