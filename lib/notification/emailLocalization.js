/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import fs from 'fs';
import Handlebars from 'handlebars';
import path from 'path';
import { getDirName } from '../utils.js';

const __dirname = getDirName();
const template = fs.readFileSync(path.resolve(__dirname + '/notification/emailTemplate/template.hbs'), 'utf8');
const emailTemplate = Handlebars.compile(template);

const COPY = {
  en: {
    job: 'Job',
    service: 'Service',
    price: 'Price',
    size: 'Size',
    address: 'Address',
    commute: 'Commute',
    unknown: 'unknown',
    viewListing: 'View Listing',
    openInFredy: 'Open in Fredy',
    poweredBy: 'Powered by Fredy',
  },
  de: {
    job: 'Job',
    service: 'Dienst',
    price: 'Preis',
    size: 'Größe',
    address: 'Adresse',
    commute: 'Fahrzeit',
    unknown: 'unbekannt',
    viewListing: 'Inserat ansehen',
    openInFredy: 'In Fredy öffnen',
    poweredBy: 'Bereitgestellt von Fredy',
  },
};

/**
 * Resolve a saved UI language to one supported by notification e-mails.
 *
 * @param {string} [language]
 * @returns {'de'|'en'}
 */
export const emailLanguage = (language) => (String(language).toLowerCase().split(/[-_]/)[0] === 'de' ? 'de' : 'en');

const itemName = (language, event, count) => {
  if (language === 'de') {
    if (event === 'priceChange') return count === 1 ? 'Preisänderung' : 'Preisänderungen';
    return count === 1 ? 'neues Inserat' : 'neue Inserate';
  }
  if (event === 'priceChange') return count === 1 ? 'price change' : 'price changes';
  return count === 1 ? 'new listing' : 'new listings';
};

/**
 * Build the localized subject and template data shared by the built-in HTML e-mail adapters.
 *
 * @param {Object} params
 * @param {string} [params.language]
 * @param {'newListing'|'priceChange'} params.event
 * @param {string} params.serviceName
 * @param {string} params.jobKey
 * @param {Object[]} params.listings
 * @returns {{subject: string, html: string}}
 */
export const localizedEmail = ({ language, event, serviceName, jobKey, listings }) => {
  const resolvedLanguage = emailLanguage(language);
  const count = listings.length;
  const item = itemName(resolvedLanguage, event, count);
  const subject =
    resolvedLanguage === 'de'
      ? `Fredy hat ${count} ${item} für ${serviceName} gefunden`
      : `Fredy found ${count} ${item} for ${serviceName}`;

  return {
    subject,
    html: emailTemplate({
      language: resolvedLanguage,
      title: subject,
      heading: subject,
      jobKey,
      serviceName,
      labels: COPY[resolvedLanguage],
      listings,
    }),
  };
};
