/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import nodemailer from 'nodemailer';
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
  const { host, port, secure, username, password, receiver, from } = notificationConfig.find(
    (adapter) => adapter.id === config.id,
  ).fields;

  const to = receiver
    .trim()
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);

  const transporter = nodemailer.createTransport({
    host,
    port: Number(port),
    secure: secure === 'true',
    auth: {
      user: username,
      pass: password,
    },
  });

  const listings = mapListings(serviceName, jobKey, newListings, baseUrl);

  const { subject, html } = localizedEmail({
    language,
    event: 'newListing',
    serviceName,
    jobKey,
    listings,
  });

  return transporter.sendMail({ from, to: to.join(','), subject, html });
};

/**
 * @param {{serviceName: string, priceChanges: any[], notificationConfig: any[], jobKey: string, baseUrl: string, language?: string}} params
 * @returns {Promise<any>}
 */
export const sendPriceChange = async ({ serviceName, priceChanges, notificationConfig, jobKey, baseUrl, language }) => {
  const { host, port, secure, username, password, receiver, from } = notificationConfig.find(
    (adapter) => adapter.id === config.id,
  ).fields;

  const to = receiver
    .trim()
    .split(',')
    .map((r) => r.trim())
    .filter(Boolean);

  const transporter = nodemailer.createTransport({
    host,
    port: Number(port),
    secure: secure === 'true',
    auth: { user: username, pass: password },
  });

  const changes = mapListings(serviceName, jobKey, priceChanges.map(toPriceChangeListing), baseUrl);

  const { subject, html } = localizedEmail({
    language,
    event: 'priceChange',
    serviceName,
    jobKey,
    listings: changes,
  });

  return transporter.sendMail({ from, to: to.join(','), subject, html });
};

export const config = {
  id: 'smtp',
  name: 'SMTP',
  description: 'Send notifications via any SMTP server using Nodemailer.',
  readme: readAdapterReadme('smtp.md'),
  fields: {
    host: {
      type: 'text',
      label: 'SMTP Host',
      description: 'The hostname of the SMTP server (e.g., smtp.gmail.com).',
    },
    port: {
      type: 'text',
      label: 'SMTP Port',
      description: 'The port of the SMTP server (e.g., 587 for STARTTLS, 465 for SSL).',
    },
    secure: {
      type: 'text',
      label: 'Secure (SSL/TLS)',
      description: 'Set to "true" for port 465 (SSL). Leave empty or "false" for STARTTLS on port 587.',
    },
    username: {
      type: 'text',
      label: 'Username',
      description: 'The username for SMTP authentication.',
    },
    password: {
      type: 'text',
      label: 'Password',
      description: 'The password (or app password) for SMTP authentication.',
      // Never leaves the server for anyone who may not edit this channel.
      secret: true,
    },
    receiver: {
      type: 'text',
      label: 'Receiver Email(s)',
      description: 'Comma-separated email addresses Fredy will send notifications to.',
      // Shown as the channel's destination in the UI.
      target: true,
    },
    from: {
      type: 'email',
      label: 'Sender Email',
      description:
        'The email address Fredy sends from. Write it as "Fredy <you@example.com>" to get a display name in the inbox.',
    },
  },
};
