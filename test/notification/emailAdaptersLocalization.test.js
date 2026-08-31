/*
 * Copyright (c) 2026 by Christian Kellner.
 * Licensed under Apache-2.0 with Commons Clause and Attribution/Naming Clause
 */

import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  smtp: vi.fn(),
  resend: vi.fn(),
  mailjet: vi.fn(),
}));

vi.mock('nodemailer', () => ({ default: { createTransport: () => ({ sendMail: mocks.smtp }) } }));
vi.mock('resend', () => ({
  Resend: class {
    emails = { send: mocks.resend };
  },
}));
vi.mock('node-mailjet', () => ({
  default: {
    Client: class {
      static apiConnect() {
        return new this();
      }

      post() {
        return { request: mocks.mailjet };
      }
    },
  },
}));

const smtp = await import('../../lib/notification/adapter/smtp.js');
const resend = await import('../../lib/notification/adapter/resend.js');
const mailjet = await import('../../lib/notification/adapter/mailJet.js');

const listing = { id: 'l1', title: 'Wohnung', link: 'https://example.com/l1' };
const priceChange = {
  ...listing,
  oldPrice: '1200 €',
  newPrice: '1100 €',
  changePercent: '-8.3 %',
  changeHeadline: 'Preis gesenkt',
};

const configs = {
  smtp: [
    {
      id: 'smtp',
      fields: {
        host: 'smtp.example',
        port: '587',
        secure: 'false',
        username: 'u',
        password: 'p',
        receiver: 'to@example.com',
        from: 'from@example.com',
      },
    },
  ],
  resend: [{ id: 'resend', fields: { apiKey: 'key', receiver: 'to@example.com', from: 'from@example.com' } }],
  mailjet: [
    {
      id: 'mailjet',
      fields: {
        apiPublicKey: 'public',
        apiPrivateKey: 'private',
        receiver: 'to@example.com',
        from: 'from@example.com',
      },
    },
  ],
};

const sentMessage = {
  smtp: () => mocks.smtp.mock.calls.at(-1)[0],
  resend: () => mocks.resend.mock.calls.at(-1)[0],
  mailjet: () => mocks.mailjet.mock.calls.at(-1)[0].Messages[0],
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.smtp.mockResolvedValue({});
  mocks.resend.mockResolvedValue({ error: null });
  mocks.mailjet.mockResolvedValue({});
});

describe('HTML email adapters', () => {
  it.each([
    ['smtp', smtp],
    ['resend', resend],
    ['mailjet', mailjet],
  ])('localizes new-listing and price-change mail through %s', async (id, adapter) => {
    const common = {
      serviceName: 'immowelt',
      notificationConfig: configs[id],
      jobKey: 'home',
      baseUrl: 'https://fredy.example',
      language: 'de',
    };

    await adapter.send({ ...common, newListings: [listing] });
    const newListingMessage = sentMessage[id]();
    const newListingSubject = newListingMessage.subject ?? newListingMessage.Subject;
    const newListingHtml = newListingMessage.html ?? newListingMessage.HTMLPart;
    expect(newListingSubject).toBe('Fredy hat 1 neues Inserat für immowelt gefunden');
    expect(newListingHtml).toContain('>Inserat ansehen<');

    await adapter.sendPriceChange({ ...common, priceChanges: [priceChange] });
    const priceChangeMessage = sentMessage[id]();
    const priceChangeSubject = priceChangeMessage.subject ?? priceChangeMessage.Subject;
    const priceChangeHtml = priceChangeMessage.html ?? priceChangeMessage.HTMLPart;
    expect(priceChangeSubject).toBe('Fredy hat 1 Preisänderung für immowelt gefunden');
    expect(priceChangeHtml).toContain('Preis gesenkt');
  });
});
