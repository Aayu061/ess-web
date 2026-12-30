import type { BusinessIdentity } from '@/lib/pys/types';
import { PRIVACY_NOTICE_VERSION } from '@/lib/notice-version';
import { SHOP_OPEN } from '@/lib/shop-mode';

/**
 * Privacy notice and terms. The text published in ESS admin (content blocks legal.privacy /
 * legal.terms) is used when it is complete; until then the built-in wording below is shown.
 * Placeholders like {email} are filled from the business details. Only confirmed facts appear.
 */

export type LegalDoc = 'privacy' | 'terms';

export interface LegalBody {
  title: string;
  updatedOn: string;
  sections: Array<{ heading: string; paragraphs: string[] }>;
}

/** Date of the built-in terms, shown as "Last updated". Set it to the day a changed text goes live. */
const DEFAULT_UPDATED = '2026-12-30';
/**
 * The date the built-in privacy text was last approved, shown as "Last updated". M-4 (S14 R1): it IS the notice version
 * recorded with each request's consent, so the page a customer reads and the version stamped on their consent agree.
 */
const DEFAULT_PRIVACY_UPDATED = PRIVACY_NOTICE_VERSION;

export { PRIVACY_NOTICE_VERSION };

/**
 * The version of the privacy notice a visitor is shown right now: the "Last updated" date of the text published
 * in ESS admin when one is complete, else the built-in version. Recorded with each request's consent.
 */
export function privacyNoticeVersion(publishedBlock: unknown): string {
  return isLegalBody(publishedBlock) && typeof publishedBlock.updatedOn === 'string' && publishedBlock.updatedOn
    ? publishedBlock.updatedOn
    : PRIVACY_NOTICE_VERSION;
}

/** The {placeholders} legal text may use; each is filled from the business details. */
export const LEGAL_PLACEHOLDERS = ['legalName', 'email', 'phone', 'address', 'warrantyDays', 'grievanceName', 'grievanceOfficer', 'grievanceEmail', 'grievancePhone'] as const;

/** "New ACs" while the AC marketplace is open: each AC is sold by the seller named on its page. */
const MARKETPLACE_AC_TERMS: LegalBody['sections'] = [
  {
    heading: 'New ACs',
    paragraphs: [
      'Each AC is sold by the seller named on its page, with the warranty and return policy shown there. Prices and stock are confirmed when we call you.',
      'For an AC enquiry the seller sends you a price. If the seller changes that price, we email you the updated price, and only the latest price applies.',
    ],
  },
  {
    heading: 'ACs sold by other sellers',
    paragraphs: [
      'Some ACs on this website are sold by other sellers. For those ACs, {legalName} lists the AC and passes your enquiry to the seller; we are not the seller. The sale, the price, delivery, installation, the warranty and returns are between you and the seller named on the AC page.',
      'Before we list a seller\'s ACs we check its business details, including its GST registration, and the seller must sign an agreement with us. The seller is responsible for the AC details and price it gives us. Each AC page shows the seller\'s name, business address, GSTIN, contact details, grievance officer and return policy.',
      'You do not pay through this website. If you decide to buy, you pay the seller directly, and the seller gives you the bill.',
      'If you have a problem with an AC bought from another seller, contact the seller first. If it is not sorted out, contact our grievance officer and we will help you. Nothing in these terms takes away any right you have under consumer protection law, against the seller or against us.',
    ],
  },
];

/**
 * "New ACs" while the marketplace is closed (src/lib/shop-mode.ts) and ESS itself sells the AC. Payment, delivery,
 * cancelling and damage follow the client's answers confirmed on 27 Dec 2026. The installation price is not fixed, so no
 * amount is given.
 */
const ESS_AC_TERMS: LegalBody['sections'] = [
  {
    heading: 'New ACs',
    paragraphs: [
      '{legalName} sells the new AC, gives you the bill and is paid for it. We also install it.',
      'Asking for a price is not an order and not a payment. The price and whether the AC is available are confirmed when we reply.',
      'The brand’s warranty applies to the AC, and we help you with a claim.',
      'Nothing in these terms takes away any right you have under consumer protection law.',
    ],
  },
  {
    heading: 'Buying a new AC: payment, delivery and installation',
    paragraphs: [
      'You pay the full price before we order the AC.',
      'Delivery usually takes 2 to 3 days after you pay. We deliver in Mumbai, Navi Mumbai and Thane. Delivery is free inside the municipal limits of these cities; outside them it costs ₹500.',
      'We tell you the price of installation, and of any extra work, before you order. Some brands include a 3 metre pipe kit; we tell you this with the price.',
    ],
  },
  {
    heading: 'Cancelling or returning a new AC',
    paragraphs: [
      'You can cancel any time before the AC is delivered. We return the full amount you paid within 2 to 3 days.',
      'If the AC arrives damaged or does not work, tell us within 5 days of delivery and we replace it.',
      'After delivery, we do not take an AC back only because you changed your mind.',
    ],
  },
];

/**
 * Privacy, "Who can see it": who else gets details about a new AC. While the marketplace is closed ESS sells it and a
 * supplier only delivers it (never named here). DRAFT for the owner.
 */
const WHO_ELSE_SEES_AN_AC_ENQUIRY = SHOP_OPEN
  ? 'If you ask about an AC sold by another seller, that seller receives the details needed to answer you.'
  : 'If you buy a new AC from us, the supplier that delivers it gets your name, mobile number and address, only for the delivery.';

/** Privacy section for the open marketplace, where an enquiry goes to the AC's seller. */
const SELLER_SHARING: LegalBody['sections'] = [
  {
    heading: 'Sharing your enquiry with sellers',
    paragraphs: [
      'Some ACs on this website are sold by other sellers, not by us. Each AC page names its seller. When your enquiry includes an AC sold by another seller, we check the enquiry first. Then, so that the seller can give you a price and sell you the AC, we share with that seller: your name, mobile number, area, city and PIN code, your message, and only the ACs that seller sells from your enquiry (product, quantity and any note on each, such as installation needed).',
      'We do not share your email, street address, landmark or tracking code with sellers. Your message goes to every seller in your enquiry, so please do not write anything in it that you do not want them to see.',
      'We share these details only with your consent, which you give by ticking the box on the enquiry form; the form names each seller before you send. We work only with sellers who have signed an agreement with us that limits how they may use your details. A seller may use them only to answer your enquiry and, if you buy from them, to sell, deliver, install and support your AC. We remain responsible for how we collect, use and share your details. The seller is responsible for its own use of them after that, and both of us must handle them as the law requires. You can contact the seller directly, or ask us and we will help you reach them.',
      'You can withdraw this consent at any time by contacting our grievance officer (see "Your choices and rights"). We will then stop passing your enquiry to sellers, and tell each seller who already has your enquiry and ask them to stop using your details and to delete them unless the law requires them to keep them. Withdrawing does not undo what was shared before.',
    ],
  },
];

/** The built-in wording, shown until a complete text is published in ESS admin. */
export const LEGAL_DEFAULTS: Readonly<Record<LegalDoc, LegalBody>> = {
  privacy: {
    title: 'Privacy notice',
    updatedOn: DEFAULT_PRIVACY_UPDATED,
    sections: [
      {
        heading: 'Who we are',
        paragraphs: ['{legalName}, {address}, handles the details you share on this website and the records we keep when you are our customer. You can reach us at {email} or {phone}.'],
      },
      {
        heading: 'What we collect',
        paragraphs: [
          'When you send a request or a message, we collect your name, mobile number and (if you give it) email; the address for a visit; details about your AC such as type, size and brand; your preferred date and time; and any note you write.',
          'To stop misuse of our forms, of request tracking and of sign-in, our website turns your internet (IP) address into a one-way fingerprint before sending it to our systems. We do not store the internet address itself. The fingerprint is kept as described under "How long we keep it".',
          'When you are our customer, we also keep the details of your ACs, AMC contracts, visits, service reports, bills and payments so that we can look after your ACs and answer your questions.',
        ],
      },
      {
        heading: 'Your website account',
        paragraphs: [
          'Website accounts are only for our active AMC and regular customers, and only when our staff switch one on for you. To sign in, you enter the email address we have on record for you and we email you a 6-digit code.',
          'Each code can be used once and works for 10 minutes. A code also stops working after 5 wrong tries. We keep codes only as a keyed one-way fingerprint, never the code itself. After 10 wrong codes in 24 hours, sign-in to that account is locked for 24 hours. We also limit how many codes can be asked for, and how many wrong codes can be tried, from one connection, using the fingerprint of your internet address described above.',
          'When you sign in, we record the time. Your account shows only your own records: your contact details, your ACs (with their serial numbers), your AMC contracts with the visits used and left, your service requests with the visit times and the first name of the technician, the service reports of finished visits, and your bills and payments.',
          'Service report photos are shown through private links that stop working after 10 minutes. Payment references are shown only by their last 4 characters. For a bill with an amount due, the account shows a UPI payment link for that amount and our business UPI QR code, with the amount and bill number to enter. You pay in your own UPI app; we do not receive or store your UPI PIN or bank details through the website.',
          'From your account you can ask us to renew an AMC or to change your details. Our staff check these requests and make the change; nothing is changed or charged automatically.',
        ],
      },
      {
        heading: 'Why we use it',
        paragraphs: [
          'To handle your request: to call or message you, plan and carry out the visit, prepare quotes and invoices, send you updates about that request, and keep the service and billing records the law requires.',
          'If you tick the box for reminders and offers, we may also send service reminders and offers by WhatsApp or email. You can withdraw this at any time (see "Your choices and rights").',
          'We do not sell your details.',
        ],
      },
      {
        heading: 'Who can see it',
        paragraphs: [
          `Our staff, and the technician who visits you. ${WHO_ELSE_SEES_AN_AC_ENQUIRY}`,
          'Our service providers process data only for us and under our instructions. Supabase stores our database and files in Mumbai, India. Render runs our business system in Singapore. Vercel runs this website, mainly in the United States. Your details pass through these services when the website and our staff use them. Google sends our emails and stores encrypted backup copies of our records.',
        ],
      },
      ...(SHOP_OPEN ? SELLER_SHARING : []),
      {
        heading: 'How long we keep it',
        paragraphs: [
          'As long as needed to provide the service, and invoices and billing records for the period GST and accounting law require (currently 6 years).',
          'Sign-in codes stop working after 10 minutes, and their fingerprints are deleted after 7 days. A website sign-in ends after 7 days without use, after 30 days at most, when you sign out, when your account is switched off, or when the email address we have on record for you changes. The record of an ended sign-in is deleted after 30 days.',
          'Internet-address fingerprints used to limit sign-in attempts are deleted within about 2 days. The fingerprint kept with a request you send is deleted after 30 days; the request itself is kept as described above.',
          'We make encrypted backup copies of our records every day, so that nothing is lost if a system fails. Backup copies are normally deleted after 30 days, so details we have erased can stay in a backup until then.',
        ],
      },
      {
        heading: 'Stored on your device',
        paragraphs: [
          'Your request list (what you added before sending) and your day/night choice are saved in your own browser so they are still there when you come back. They stay on your device, and you can clear them in your browser settings.',
          'If you sign in to your website account, one essential cookie (ess_account) keeps you signed in. It is needed for the account to work, cannot be read by scripts on the page, is sent only over secure connections, is not used for tracking, lasts at most 30 days, and is removed when you sign out.',
          'We do not use advertising or tracking cookies.',
        ],
      },
      {
        heading: 'How we protect it',
        paragraphs: [
          'Your details are sent over encrypted connections, and access inside our systems is limited by role. Sign-in codes and sign-in sessions are stored only as one-way fingerprints. No method is completely secure, but we work to protect your data, and we will tell you and the authorities about a personal data breach as the law requires.',
        ],
      },
      {
        heading: 'Your choices and rights',
        paragraphs: [
          'You can ask us at any time to: tell you what personal data we hold about you; correct it or bring it up to date; erase it, unless the law requires us to keep it (for example invoices); stop sending you reminders and offers; or switch off your website account.',
          'You can also withdraw your consent to us using your details. This does not affect what we did before. We may still keep records the law requires, and we may not be able to carry out a service without the details it needs.',
          'To make any of these requests, or to raise a complaint, contact {grievanceOfficer} at {grievanceEmail} or {grievancePhone}. Tell us your name and the mobile number or email we have for you, and what you would like us to do. We may ask you to confirm who you are before acting. We will reply to a request about your data within 30 days. We acknowledge a complaint within 24 hours and resolve it within 7 days.',
          'We give you these choices now. Where the Digital Personal Data Protection Act, 2023 and the Digital Personal Data Protection Rules, 2025 give you rights, you also have those rights from the date the relevant provisions apply, including the right to name another person to act for you if you die or cannot act yourself, and the right to complain to the Data Protection Board of India once you have first raised the matter with us.',
        ],
      },
      {
        heading: 'Children',
        paragraphs: ['Our services are for adults. If you are under 18, please ask a parent or guardian to contact us for you.'],
      },
      {
        heading: 'Changes to this notice',
        paragraphs: ['If we change how we use your data, we will update this notice and the date at the top. For important changes, we will tell you by email or when you next use our website.'],
      },
    ],
  },
  terms: {
    title: 'Terms',
    updatedOn: DEFAULT_UPDATED,
    sections: [
      {
        heading: 'About these terms',
        paragraphs: ['These terms apply to requests made on this website to {legalName}, {address}.'],
      },
      {
        heading: 'Prices',
        paragraphs: [
          'Prices on this website include GST and come from our current price list. Repairs are priced after a diagnosis visit, and we tell you the price before any extra work.',
          'Sending a request is not a payment and does not confirm a booking: we call you to confirm the visit, the date and the price.',
        ],
      },
      {
        heading: 'Visits',
        paragraphs: [
          'Your preferred date and time help us plan; the visit is fixed when we confirm it with you. Please make sure someone is at home and the AC can be reached safely.',
          'You can cancel a visit free of charge until 24 hours before it. If you cancel later than that, we charge ₹150.',
        ],
      },
      {
        heading: 'Our warranty',
        paragraphs: ['We give a {warrantyDays}-day warranty on our work, counted from the day the work is done. Contact us if the same problem comes back within that time.'],
      },
      {
        heading: 'Your account',
        paragraphs: [
          'Website accounts are for our active AMC and regular customers and are switched on by us. Keep your sign-in codes private and do not share them with anyone, including people who say they are from us. Anyone who can read your email can receive your codes, so keep your email safe.',
          'Please keep the email address we have on record for you up to date; codes are sent only to that address. Your account shows the information we hold about your ACs, AMC and service requests. If something looks wrong, tell us so we can correct it.',
          'We may switch an account off at any time, for example if the AMC or regular service ends, if we think someone else has used it, or if you ask us to. Tell us straight away if you think someone else has used your account.',
        ],
      },
      {
        heading: 'AMC plans',
        paragraphs: [
          'An AMC covers the visits and items listed for the plan you choose, per AC, for one year. Anything not listed is quoted separately before the work is done.',
          'If you cancel an AMC during the year, we return the price before GST for the visits you have not used. The GST is not returned. For example, if a plan with 4 visits costs ₹4,000 plus GST and you cancel after 1 visit, we return ₹3,000.',
        ],
      },
      ...(SHOP_OPEN ? MARKETPLACE_AC_TERMS : ESS_AC_TERMS),
      {
        heading: 'Complaints',
        paragraphs: [
          'Contact {grievanceOfficer} at {grievanceEmail} or {grievancePhone}. We acknowledge every complaint within 24 hours and resolve it within 7 days of receiving it.',
          'These terms are governed by Indian law, and the courts in Mumbai have jurisdiction. This does not affect your rights under the Consumer Protection Act, 2019, including your right to go to a consumer commission.',
        ],
      },
    ],
  },
};

/** Whether a published block is complete enough to replace the built-in wording. */
export function isLegalBody(v: unknown): v is LegalBody {
  if (!v || typeof v !== 'object') return false;
  const b = v as Partial<LegalBody>;
  return (
    typeof b.title === 'string' &&
    b.title.trim() !== '' &&
    Array.isArray(b.sections) &&
    b.sections.length > 0 &&
    b.sections.every((s) => s && typeof s.heading === 'string' && Array.isArray(s.paragraphs) && s.paragraphs.every((p) => typeof p === 'string'))
  );
}

export function legalBody(doc: LegalDoc, block: unknown, identity: BusinessIdentity): LegalBody {
  const source = isLegalBody(block) ? block : LEGAL_DEFAULTS[doc];
  const g = identity.grievanceOfficer;
  const values: Record<(typeof LEGAL_PLACEHOLDERS)[number], string> = {
    legalName: identity.legalName,
    email: identity.email,
    phone: identity.phone,
    address: identity.address,
    warrantyDays: String(identity.warrantyDays),
    grievanceName: g.name ?? 'our grievance officer',
    // "our grievance officer" plus the name when one is set; never the phrase twice.
    grievanceOfficer: g.name ? `our grievance officer ${g.name}` : 'our grievance officer',
    grievanceEmail: g.email ?? identity.email,
    grievancePhone: g.phone ?? identity.phone,
  };
  const fill = (t: string) => t.replace(/\{([a-zA-Z]+)\}/g, (m, k: string) => (values as Record<string, string>)[k] ?? m);
  return {
    title: source.title,
    // Same rule as privacyNoticeVersion(): the page date is always the version recorded with consent.
    updatedOn: typeof source.updatedOn === 'string' && source.updatedOn ? source.updatedOn : LEGAL_DEFAULTS[doc].updatedOn,
    sections: source.sections.map((s) => ({ heading: fill(s.heading), paragraphs: s.paragraphs.map(fill) })),
  };
}
