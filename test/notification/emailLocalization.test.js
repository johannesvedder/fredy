/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { describe, expect, it } from 'vitest';
import { localizedEmail } from '../../lib/notification/emailLocalization.js';

const listing = {
  title: 'A flat',
  link: 'https://example.com/listing',
  fredyUrl: 'https://fredy.example/#/listings/listing/1',
};

/**
 * @param {string} language
 * @param {'newListing'|'priceChange'} [event]
 * @param {Object[]} [listings]
 * @returns {{subject: string, html: string}}
 */
const render = (language, event = 'newListing', listings = [listing]) =>
  localizedEmail({ language, event, serviceName: 'immowelt', jobKey: 'home', listings });

describe('notification/emailLocalization', () => {
  it('renders a German new-listing email in the job owner language', () => {
    const { subject, html } = render('de');

    expect(subject).toBe('Fredy hat 1 neues Inserat für immowelt gefunden');
    expect(html).toContain('lang="de"');
    expect(html).toContain('>Preis<');
    expect(html).toContain('>Größe<');
    expect(html).toContain('>Inserat ansehen<');
    expect(html).toContain('>In Fredy öffnen<');
  });

  it('uses German plural wording for listings and price changes', () => {
    expect(render('de', 'newListing', [listing, listing]).subject).toContain('2 neue Inserate');
    expect(render('de', 'priceChange', [listing, listing]).subject).toContain('2 Preisänderungen');
  });

  it('uses English singular/plural wording and falls back to English', () => {
    expect(render('en', 'priceChange').subject).toBe('Fredy found 1 price change for immowelt');
    expect(render('en', 'priceChange', [listing, listing]).subject).toBe('Fredy found 2 price changes for immowelt');

    const fallback = render('fr');
    expect(fallback.subject).toBe('Fredy found 1 new listing for immowelt');
    expect(fallback.html).toContain('lang="en"');
    expect(fallback.html).toContain('>View Listing<');
  });
});
