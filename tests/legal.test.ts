import { describe, expect, it } from 'vitest';
import { legalBody, privacyNoticeVersion, PRIVACY_NOTICE_VERSION } from '@/lib/legal';
import { FALLBACK_IDENTITY } from '@/lib/data';
import { NOTICE_VERSION } from '@/lib/request-schema';

describe('S12 / E1: the privacy notice shown is the version recorded with consent', () => {
  it('built-in text: the consent stamp and the notice version are one value; the page shows a real date, never the placeholder (S14 R1)', () => {
    expect(NOTICE_VERSION).toBe(PRIVACY_NOTICE_VERSION);
    expect(privacyNoticeVersion(null)).toBe(PRIVACY_NOTICE_VERSION);
    expect(legalBody('privacy', null, FALLBACK_IDENTITY).updatedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });

  it('S14 R1 wording is in: no placeholder left on either page, and the notice version is a real date', () => {
    expect(PRIVACY_NOTICE_VERSION).toMatch(/^\d{4}-\d{2}-\d{2}$/);
    for (const doc of ['privacy', 'terms'] as const) {
      const all = JSON.stringify(legalBody(doc, null, FALLBACK_IDENTITY));
      expect(all).not.toMatch(/PENDING-OWNER-WORDING|wording pending/i);
    }
  });

  it('M-4: the built-in privacy page date IS the version recorded with consent', () => {
    expect(legalBody('privacy', null, FALLBACK_IDENTITY).updatedOn).toBe(PRIVACY_NOTICE_VERSION);
  });

  it('privacy keeps data-rights requests (30 days) distinct from complaints (24 hours / 7 days) (ChatGPT round 3)', () => {
    const all = JSON.stringify(legalBody('privacy', null, FALLBACK_IDENTITY));
    expect(all).toMatch(/We will reply to a request about your data within 30 days/);
    expect(all).toMatch(/acknowledge a complaint within 24 hours and resolve it within 7 days/);
  });

  it('published admin text: the page date and the recorded version are its "Last updated" date', () => {
    const block = { title: 'Privacy notice', updatedOn: '2027-02-01', sections: [{ heading: 'A', paragraphs: ['b'] }] };
    expect(privacyNoticeVersion(block)).toBe('2027-02-01');
    expect(legalBody('privacy', block, FALLBACK_IDENTITY).updatedOn).toBe(privacyNoticeVersion(block));
  });

  it('published text without a date (or incomplete text): both fall back to the built-in version', () => {
    for (const block of [{ title: 'P', sections: [{ heading: 'A', paragraphs: ['b'] }] }, { title: 'P', sections: [] }, 'nonsense']) {
      expect(legalBody('privacy', block, FALLBACK_IDENTITY).updatedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/);
      expect(privacyNoticeVersion(block)).toBe(PRIVACY_NOTICE_VERSION);
    }
  });
});

describe('terms: ESS sells the AC', () => {
  const terms = () => legalBody('terms', null, FALLBACK_IDENTITY);

  it('says who sells, bills, is paid, confirms the price and helps with the warranty', () => {
    const newAcs = terms().sections.find((s) => s.heading === 'New ACs')!.paragraphs.join(' ');
    expect(newAcs).toContain('Extreme Sales & Services sells the new AC, gives you the bill and is paid for it.');
    expect(newAcs).toContain('The price and whether the AC is available are confirmed when we reply.');
    expect(newAcs).toContain('The brand’s warranty applies to the AC, and we help you with a claim.');
    expect(newAcs).toContain('Nothing in these terms takes away any right you have under consumer protection law.');
  });

  it('has nothing about other sellers', () => {
    expect(terms().sections.map((s) => s.heading)).not.toContain('ACs sold by other sellers');
    expect(JSON.stringify(terms())).not.toMatch(/seller|vendor|marketplace/i);
    expect(terms().updatedOn).toBe('2026-12-31');
  });

  it('states the payment, delivery and cancelling rules the client confirmed on 27 Dec', () => {
    const all = JSON.stringify(terms());
    expect(all).toContain('You pay the full price before we order the AC.');
    expect(all).toContain('Delivery is free inside the municipal limits of these cities; outside them it costs ₹500.');
    expect(all).toContain('You can cancel any time before the AC is delivered. We return the full amount you paid within 2 to 3 days.');
    expect(all).toContain('tell us within 5 days of delivery and we replace it');
    expect(all).toContain('free of charge until 24 hours before it. If you cancel later than that, we charge ₹150.');
    expect(all).toContain('you cancel after 1 visit, we return ₹3,000');
  });

  it('gives no installation amount: staff set it for each price', () => {
    expect(JSON.stringify(terms())).not.toMatch(/1,500/);
  });

  it('keeps the complaint timelines', () => {
    expect(JSON.stringify(terms())).toMatch(/acknowledge every complaint within 24 hours and resolve it within 7 days of receiving it/);
  });
});

describe('privacy: ESS sells the AC', () => {
  const privacy = () => legalBody('privacy', null, FALLBACK_IDENTITY);
  const who = () => privacy().sections.find((s) => s.heading === 'Who can see it')!.paragraphs[0];

  it('says what the delivering supplier gets, without naming one', () => {
    expect(who()).toBe(
      'Our staff, and the technician who visits you. If you buy a new AC from us, the supplier that delivers it gets your name, mobile number and address, only for the delivery.',
    );
    expect(JSON.stringify(privacy())).not.toMatch(/shreeji|shriji|aircon india/i);
  });

  it('says nothing about other sellers', () => {
    expect(privacy().sections.map((s) => s.heading)).not.toContain('Sharing your enquiry with sellers');
    expect(JSON.stringify(privacy())).not.toMatch(/seller|vendor|marketplace/i);
  });
});

describe('legalBody', () => {
  it('uses the built-in text with the business details filled in when nothing is published', () => {
    for (const doc of ['privacy', 'terms'] as const) {
      for (const block of [undefined, null, {}, { title: 'X' }, { title: 'X', sections: [] }, 'nonsense']) {
        const body = legalBody(doc, block, FALLBACK_IDENTITY);
        const all = JSON.stringify(body);
        expect(body.sections.length).toBeGreaterThan(2);
        expect(all).not.toMatch(/\{[a-zA-Z]+\}/);
        expect(all).toContain('extremess0121@gmail.com');
      }
    }
  });

  it('says "our grievance officer" when no name is set, and the name when it is', () => {
    expect(JSON.stringify(legalBody('privacy', null, FALLBACK_IDENTITY))).toContain('our grievance officer');
    const named = { ...FALLBACK_IDENTITY, grievanceOfficer: { ...FALLBACK_IDENTITY.grievanceOfficer, name: 'Priya Shah' } };
    expect(JSON.stringify(legalBody('privacy', null, named))).toContain('Priya Shah');
  });

  it('never says "our grievance officer" twice, with or without a name (ChatGPT round 2, 14 Dec)', () => {
    const named = { ...FALLBACK_IDENTITY, grievanceOfficer: { ...FALLBACK_IDENTITY.grievanceOfficer, name: 'Deepak Bapu Panchal' } };
    for (const identity of [FALLBACK_IDENTITY, named]) {
      for (const doc of ['privacy', 'terms'] as const) {
        expect(JSON.stringify(legalBody(doc, null, identity))).not.toMatch(/our grievance officer our grievance officer/i);
      }
    }
    expect(JSON.stringify(legalBody('privacy', null, FALLBACK_IDENTITY))).toContain('contact our grievance officer at extremess0121@gmail.com');
    expect(JSON.stringify(legalBody('terms', null, FALLBACK_IDENTITY))).toContain('Contact our grievance officer at extremess0121@gmail.com');
    expect(JSON.stringify(legalBody('privacy', null, named))).toContain('contact our grievance officer Deepak Bapu Panchal at');
    expect(JSON.stringify(legalBody('terms', null, named))).toContain('Contact our grievance officer Deepak Bapu Panchal at');
  });

  it('puts the warranty from the business details into the terms', () => {
    expect(JSON.stringify(legalBody('terms', null, FALLBACK_IDENTITY))).toContain('45-day warranty on our work');
  });

  it('uses text published from the admin area when it is complete', () => {
    const block = { title: 'Privacy notice', updatedOn: '2027-01-01', sections: [{ heading: 'Hello', paragraphs: ['Contact {email}.'] }] };
    const body = legalBody('privacy', block, FALLBACK_IDENTITY);
    expect(body.updatedOn).toBe('2027-01-01');
    expect(body.sections[0].paragraphs[0]).toBe('Contact extremess0121@gmail.com.');
  });

  it('states only checked facts: accounts, choices and rights, where the data is, and the backups', () => {
    const privacy = legalBody('privacy', null, FALLBACK_IDENTITY);
    const headings = privacy.sections.map((x) => x.heading);
    expect(headings).toContain('Your website account');
    expect(headings).toContain('Your choices and rights');
    expect(privacy.updatedOn).toBe('2026-12-27'); // v6: ESS sells the AC; a delivery supplier (v5 was 26 Dec 2026)
    const all = JSON.stringify(privacy);
    for (const fact of [
      '6-digit code', '10 minutes', 'stops working after 5 wrong tries', 'keyed one-way fingerprint', 'locked for 24 hours',
      'ess_account', 'sent only over secure connections', 'lasts at most 30 days', '7 days without use', '30 days at most',
      'visits used and left', 'first name of the technician', 'switch off your website account',
      // v3 additions checked against the code (S12-PRIVACY-NOTICE-v3-DRAFT.md, section C)
      'UPI QR code', 'last 4 characters', 'deleted within about 2 days', 'deleted after 30 days', 'Mumbai, India',
      'Render runs our business system in Singapore', 'Vercel runs this website, mainly in the United States',
      'encrypted backup copies', 'normally deleted after 30 days', 'currently 6 years', 'within 30 days', 'withdraw your consent', 'parent or guardian',
    ]) {
      expect(all).toContain(fact);
    }
    expect(all).not.toMatch(/\[\[|kept only briefly/); // no open blanks, no old inaccurate claim
    expect(all).not.toMatch(/both in the United States/); // PYS moved to Singapore on 29 Nov 2026
    const terms = legalBody('terms', null, FALLBACK_IDENTITY);
    expect(terms.sections.map((x) => x.heading)).toContain('Your account');
    expect(JSON.stringify(terms)).toMatch(/Keep your sign-in codes private/);
  });
});

describe('S12 / E4: the business address the website falls back to', () => {
  it('is the main office (Govandi shop), the same address the live website shows (owner, 28 Nov 2026)', () => {
    expect(FALLBACK_IDENTITY.address).toBe('Shop No. 1, Extreme Sales & Services, near Ashok Nagar Bus Stop, Samrat Ashok Nagar, Govandi, Mumbai, Maharashtra 400043');
    expect(JSON.stringify(legalBody('privacy', null, FALLBACK_IDENTITY))).toContain('Shop No. 1, Extreme Sales & Services, near Ashok Nagar Bus Stop');
  });
});
