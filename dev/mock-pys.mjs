// Local stand-in for the signed PYS API (/api/v1/ess) so the site can be built and checked on a
// developer PC without the real ESS key. Data comes from dev/fixtures (copied from live PYS).
// It checks signatures with the dev key below, so the site's real signing code is exercised.
//
//   node dev/mock-pys.mjs            (listens on http://localhost:4010)
//   .env.local: PYS_API_URL=http://localhost:4010
//               PYS_INTEGRATION_KEY_ID=essweb_localdev
//               PYS_INTEGRATION_SECRET=local-dev-secret-not-for-production
// Admin area (/ess/admin/*): /admin/login "Sign in as test admin / staff" sends the token
// dev-admin-token (ESS Admin) or dev-staff-token (ESS Staff); sample requests, AC enquiries,
// products and their listing drafts, sellers, website text, services shown, pincodes and users are kept in memory and start again
// each time this runs (hiding a product in the admin area also takes it out of the shop here,
// publishing website text changes what the public pages show, hiding or moving a service changes
// /services, and a pincode prefix added or removed changes the pincode check).
import http from 'node:http';
import { createHash, createHmac, randomBytes, randomUUID } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { portalRoute } from './mock-portal.mjs';

const KEY_ID = 'essweb_localdev';
const SECRET = 'local-dev-secret-not-for-production';
const PORT = Number(process.env.MOCK_PYS_PORT || 4010);
const fixture = (name) => JSON.parse(readFileSync(new URL(`./fixtures/${name}.json`, import.meta.url), 'utf8'));
const catalog = fixture('catalog');
const products = fixture('products');
const track = fixture('track');
const trackEnquiry = fixture('track-enquiry');

const content = {
  'business.identity': {
    version: 1,
    publishedAt: '2026-11-19T00:00:00Z',
    body: {
      legalName: 'Extreme Sales & Services',
      tradeName: 'Extreme Sales & Services',
      proprietorName: null,
      gstin: '27ANTPP9778J1ZO',
      address: 'Shop No. 1, Extreme Sales & Services, near Ashok Nagar Bus Stop, Samrat Ashok Nagar, Govandi, Mumbai, Maharashtra 400043',
      phone: '+91 7977805245',
      whatsapp: '+91 7977805245',
      email: 'extremess0121@gmail.com',
      hours: 'Mon–Sat, 9:00 am – 6:30 pm',
      warrantyDays: 45,
      grievanceOfficer: { name: null, email: 'extremess0121@gmail.com', phone: '+91 7977805245' },
    },
  },
  'home.hero': {
    version: 1,
    publishedAt: '2026-11-19T00:00:00Z',
    body: {
      headline: 'What does your AC need?',
      subline: 'Servicing, repairs, AMC plans and new ACs across Mumbai, Thane and Navi Mumbai.',
    },
  },
  'home.offers': { version: 1, publishedAt: '2026-11-19T00:00:00Z', body: { items: [] } },
  faq: { version: 1, publishedAt: '2026-11-19T00:00:00Z', body: { items: [] } },
};

// ---------------------------------------------------------------- website text (one store, in memory)
// Kept like PYS's site_content_blocks (draft + published + version), seeded from the blocks above,
// so the admin "Website text" screen and the public pages read the same text: publishing in the
// admin area changes what GET /content (the public site) answers. legal.* is not seeded, like PYS:
// the site shows its built-in wording until a legal text is saved and published.
const clone = (v) => (v === null || v === undefined ? null : JSON.parse(JSON.stringify(v)));
const sentByClientId = new Map();
const contentBlocks = new Map(
  Object.entries(content).map(([key, s]) => [
    key,
    { key, draft: clone(s.body), published: clone(s.body), publishedVersion: s.version, publishedAt: s.publishedAt, draftUpdatedAt: s.publishedAt, history: [{ version: s.version, publishedAt: s.publishedAt }] },
  ]),
);
/** The public read (essSite.service getContent): published text only. */
// S14 R1: like PYS getContent, the code-defined block marketplace.handover (what sellers are told) is always served.
const HANDOVER_BLOCK = { version: 1, body: { includeEmail: false, fields: ['name', 'phone', 'area', 'city', 'pincode', 'message', 'intakeNumber', 'lines'] }, publishedAt: null };
const publicContent = (keys) => ({
  ...(keys.includes('marketplace.handover') ? { 'marketplace.handover': HANDOVER_BLOCK } : {}),
  ...publicContentFromStore(keys.filter((k) => k !== 'marketplace.handover')),
});
const publicContentFromStore = (keys) =>
  Object.fromEntries(
    keys
      .map((k) => [k, contentBlocks.get(k)])
      .filter(([, b]) => b && b.published !== null)
      .map(([k, b]) => [k, { version: b.publishedVersion, body: clone(b.published), publishedAt: b.publishedAt }]),
  );

const ok = (res, data, status = 200) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: true, data }));
};
const fail = (res, status, code, message, details) => {
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify({ success: false, error: { code, message, details } }));
};

function verify(req, body) {
  const h = (n) => String(req.headers[n] ?? '');
  if (h('x-pys-key-id') !== KEY_ID) return false;
  const canonical = [h('x-pys-timestamp'), h('x-pys-nonce'), req.method, req.url, createHash('sha256').update(body).digest('hex')].join('\n');
  return createHmac('sha256', SECRET).update(canonical).digest('hex') === h('x-pys-signature');
}

// ---------------------------------------------------------------- sign-in limit ({/ess/seller,/ess/admin}/sign-in/*)  S14 R2.5
// Like PYS signInLimits.service: tries are counted before the password check, in one place for both areas, with the same
// limits; a good sign-in clears the account's counters but not the visitor's. In memory, so a restart clears them.
const SIGN_IN_LIMITS = [
  { max: 8, minutes: 15, key: (visitor, email) => `${visitor}:${email}` },
  { max: 40, minutes: 15, key: (visitor) => `visitor:${visitor}` },
  { max: 100, minutes: 60, key: (_visitor, email) => `email:${email}` },
];
const signInTries = new Map();

function signInRoute(req, res, path, rawBody) {
  if (req.method !== 'POST' || (path !== '/sign-in/attempt' && path !== '/sign-in/success')) return false;
  const body = readJson(rawBody);
  if (!body) return fail(res, 400, 'BAD_REQUEST', 'Invalid JSON body'), true;
  const visitor = /^[0-9a-f]{64}$/.test(body.clientIpHash) ? body.clientIpHash : 'unknown';
  if (path === '/sign-in/success') {
    const token = String(req.headers['x-pys-actor-token'] ?? '').trim();
    const email = (SELLER_ACTORS[token] ?? ACTORS[token])?.email;
    if (!email) return fail(res, 401, 'UNAUTHORIZED', 'Your session has expired. Please sign in again.'), true;
    signInTries.delete(SIGN_IN_LIMITS[0].key(visitor, email));
    signInTries.delete(SIGN_IN_LIMITS[2].key(visitor, email));
    return ok(res, { ok: true }), true;
  }
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(email) || email.length > 254) {
    return fail(res, 422, 'VALIDATION_ERROR', 'Request validation failed', [{ field: 'email', message: 'Invalid email address' }]), true;
  }
  for (const { max, minutes, key } of SIGN_IN_LIMITS) {
    const k = key(visitor, email);
    let row = signInTries.get(k);
    if (!row || row.startedAt + minutes * 60_000 <= Date.now()) signInTries.set(k, (row = { startedAt: Date.now(), hits: 0 }));
    row.hits += 1;
    if (row.hits > max) {
      const retryAfterMinutes = Math.max(1, Math.ceil((row.startedAt - Date.now()) / 60_000 + minutes));
      return fail(res, 429, 'SIGN_IN_LIMITED', `Too many sign-in tries. Please try again in ${retryAfterMinutes === 1 ? '1 minute' : `${retryAfterMinutes} minutes`}.`, { retryAfterMinutes }), true;
    }
  }
  return ok(res, { allowed: true }), true;
}

// ---------------------------------------------------------------- ESS admin area (/ess/admin/*)
// In memory, same response shapes as PYS (server/src/services/essAdmin.service.ts and
// intake.service.ts). The site's dev sign-in sends one of these fixed tokens; anything else is 401.
const ACTORS = {
  'dev-admin-token': { profileId: 'dev-admin', email: 'test-admin@example.com', name: 'Test Admin', roles: ['ESS_ADMIN'], isPysAdmin: false },
  'dev-staff-token': { profileId: 'dev-staff', email: 'test-staff@example.com', name: 'Test Staff', roles: ['ESS_STAFF'], isPysAdmin: false },
};

// ---------------------------------------------------------------- products (one list, in memory)
// Kept in the admin shape (essAdminService mapAdminProduct), seeded from the public fixture, so the
// admin Products screen and the public shop read the same ACs: a product hidden in the admin area
// leaves GET /products (the shop), like PYS's is_published filter.
const toAdminProduct = (p) => ({
  id: p.id,
  name: p.name,
  category: p.category,
  brand: p.brand ?? null,
  modelNumber: p.modelNumber ?? null,
  tonnage: p.tonnage ?? null,
  starRating: p.starRating ?? null,
  price: p.price ?? null,
  mrp: p.mrp ?? null,
  stock: p.inStock ? 10 : 0,
  inStock: Boolean(p.inStock),
  isCustomQuote: Boolean(p.isCustomQuote),
  description: p.description ?? null,
  coolingCapacity: p.specs?.coolingCapacity ?? null,
  powerConsumption: p.specs?.powerConsumption ?? null,
  refrigerant: p.specs?.refrigerant ?? null,
  noiseLevel: p.specs?.noiseLevel ?? null,
  dimensions: p.specs?.dimensions ?? null,
  warranty: p.warranty ?? null,
  keyFeatures: p.keyFeatures ?? [],
  imageUrl: p.imageUrl ?? null,
  spaceType: p.spaceType ?? null,
  idealFor: p.idealFor ?? null,
  countryOfOrigin: p.countryOfOrigin ?? null,
  manufacturerName: p.manufacturerName ?? null,
  manufacturerAddress: p.manufacturerAddress ?? null,
  consumerCare: p.consumerCare ?? null,
  isPublished: p.isPublished !== false,
  displayOrder: p.displayOrder ?? 100,
  seller: p.seller ?? null,
  updatedAt: '2026-11-19T00:00:00Z',
});
/** The shop's shape (essSite.service mapProduct). */
const toPublicProduct = (p) => ({
  id: p.id,
  name: p.name,
  category: p.category,
  brand: p.brand,
  modelNumber: p.modelNumber,
  tonnage: p.tonnage,
  starRating: p.starRating,
  price: p.price > 0 ? p.price : null, // like PYS: 0 means price on request
  mrp: p.mrp,
  inStock: p.inStock,
  isCustomQuote: p.isCustomQuote,
  description: p.description,
  specs: { coolingCapacity: p.coolingCapacity, powerConsumption: p.powerConsumption, refrigerant: p.refrigerant, noiseLevel: p.noiseLevel, dimensions: p.dimensions },
  warranty: p.warranty,
  keyFeatures: p.keyFeatures,
  imageUrl: p.imageUrl,
  spaceType: p.spaceType,
  idealFor: p.idealFor,
  countryOfOrigin: p.countryOfOrigin,
  manufacturerName: p.manufacturerName,
  manufacturerAddress: p.manufacturerAddress,
  consumerCare: p.consumerCare,
  displayOrder: p.displayOrder,
  seller: p.seller,
});
const productList = (Array.isArray(products) ? products : products.products).map(toAdminProduct);
const productById = (id) => productList.find((p) => p.id === id);
const FIRST_PARTY_SELLER = productList.find((p) => p.seller?.isFirstParty)?.seller ?? null;
// Launch check X-03 (S14 Task 13): MOCK_BULK_PRODUCTS=200 adds that many published products spread over ESS and nine
// made-up outside sellers, the way PYS lists them with the marketplace switch on, so the shop list can be timed with
// 200 products / 10 sellers. Off unless set.
const BULK_PRODUCTS = Number(process.env.MOCK_BULK_PRODUCTS || 0);
if (BULK_PRODUCTS > 0 && productList.length > 0) {
  const outside = Array.from({ length: 9 }, (_, k) => ({
    code: `SLR-BULK${k + 1}`,
    name: `Bulk Dealer ${k + 1}`,
    legalName: `Bulk Dealer ${k + 1} Private Limited`,
    gstin: `27AAAAB${String(1000 + k)}C1Z${k + 1}`,
    address: `Shop ${k + 1}, Test Market, Mumbai, Maharashtra`,
    phone: `+91 90000000${String(k + 10)}`,
    email: null,
    grievanceOfficer: { name: `Officer ${k + 1}`, email: null, phone: `+91 90000000${String(k + 10)}` },
    returnPolicy: 'Returns within 7 days if unopened.',
    isFirstParty: false,
  }));
  // A long trade name (375 px check) and no return policy (default returns wording) on the second one (its first AC, bulk-002, is the out-of-stock one).
  Object.assign(outside[1], { name: 'Shree Ganesh Refrigeration and Air Conditioning Traders', returnPolicy: null });
  const templates = productList.filter((p) => p.isPublished);
  for (let i = 0; i < BULK_PRODUCTS; i += 1) {
    const base = templates[i % templates.length];
    productList.push({
      ...base,
      id: `bulk-${String(i + 1).padStart(3, '0')}`,
      name: `${base.name} (bulk ${i + 1})`,
      displayOrder: 1000 + i,
      seller: i % 10 === 0 ? FIRST_PARTY_SELLER : outside[i % 9],
      // One outside AC out of stock, to see the stock wording on an outside seller's page.
      ...(i === 1 ? { stock: 0, inStock: false } : {}),
    });
  }
}
/** Like PYS listProducts: by display order, then name. */
const sortedProducts = () => [...productList].sort((a, b) => a.displayOrder - b.displayOrder || a.name.localeCompare(b.name));
const shopProducts = () => sortedProducts().filter((p) => p.isPublished).map(toPublicProduct);
const ago = (hours) => new Date(Date.now() - hours * 3600_000).toISOString();

/** A website request as PYS lists it (IntakeDto). `quote` on a line is kept here only, like the DB column. */
function intake(n, { kind, status, contact, address = {}, message = null, items = [], hoursAgo }) {
  return {
    id: `intake-${n}`,
    intakeNumber: `WEB-2026-DEV${String(n).padStart(3, '0')}`,
    trackingCode: `ESS-DEV${n}-${'ABCDEFGH'[n % 8]}${'JKLMNPQR'[n % 8]}`,
    kind,
    status,
    sourceChannel: 'EXTREME_SALES_SERVICES',
    externalReferenceId: `web-dev-${n}`,
    contact,
    address: { line: null, area: null, landmark: null, city: 'Mumbai', pincode: null, ...address },
    ac: { type: null, brand: null, tonnage: null, inverter: null, ageYears: null, units: null },
    request: { serviceCode: null, serviceName: null, amcPlanCode: null, message, preferredDate: null, preferredSlot: null },
    consent: { privacy: true, marketing: false },
    spamScore: 0,
    matchedCustomer: null,
    review: { reviewedBy: status === 'PENDING_REVIEW' ? null : 'dev-admin', reviewedAt: status === 'PENDING_REVIEW' ? null : ago(hoursAgo - 1), rejectionReason: null },
    serviceRequest: null,
    items: items.map((it, i) => ({
      id: `line-${n}-${i + 1}`,
      lineNo: i + 1,
      type: it.type,
      serviceCode: it.serviceCode ?? null,
      amcPlanCode: null,
      productId: it.productId ?? null,
      name: it.name,
      quantity: it.quantity ?? 1,
      ac: { type: null, tonnage: null, brand: null },
      notes: it.notes ?? null,
      price: it.price ?? null,
      status: it.status,
      seller: it.type === 'PRODUCT' ? { code: 'ESS', name: 'Extreme Sales & Services' } : null,
      quote: it.quote ?? null,
    })),
    createdAt: ago(hoursAgo),
  };
}

const productLine = (id, extra) => {
  const p = productById(id);
  const price = p?.price > 0 ? { total: p.price, label: `${p.name} (listed price incl. GST)` } : null;
  return { type: 'PRODUCT', productId: id, name: p?.name ?? id, price, ...extra };
};

const intakes = [
  intake(1, {
    kind: 'PRODUCT_ENQUIRY',
    status: 'APPROVED',
    contact: { name: 'Priya Shah', phone: '9876543210', email: 'priya.shah@example.com' },
    address: { area: 'Chembur', pincode: '400071' },
    message: 'Please call after 5 pm.',
    items: [productLine('TLRbwbHUxbXgBIJ9eCZM', { status: 'QUOTE_PENDING', notes: 'Installation needed' })],
    hoursAgo: 3,
  }),
  intake(2, {
    kind: 'PRODUCT_ENQUIRY',
    status: 'APPROVED',
    contact: { name: 'Rahul Mehta', phone: '9820012345', email: null },
    address: { area: 'Andheri East', pincode: '400069' },
    items: [
      productLine('prod-1794761315308', {
        status: 'QUOTED',
        quantity: 2,
        quote: { total: 48500, note: 'Includes standard installation.', at: ago(20) },
      }),
      productLine('oI1UpVLd2kug7WqY1ecF', { status: 'QUOTE_PENDING' }),
    ],
    hoursAgo: 30,
  }),
  intake(3, {
    kind: 'BASKET',
    status: 'PENDING_REVIEW',
    contact: { name: 'Sneha Iyer', phone: '9930011122', email: 'sneha.iyer@example.com' },
    address: { area: 'Thane West', city: 'Thane', pincode: '400601' },
    items: [{ type: 'SERVICE', serviceCode: 'SVC-DRY', name: 'Dry service', status: 'PENDING', price: { total: 590, label: 'Dry service' } }],
    hoursAgo: 2,
  }),
  intake(4, {
    kind: 'CONTACT',
    status: 'PENDING_REVIEW',
    contact: { name: 'Amit Kulkarni', phone: '9819900011', email: null },
    message: 'My AC is dripping water inside. Can someone check it this week?',
    hoursAgo: 5,
  }),
  intake(5, {
    kind: 'SELLER_INTEREST',
    status: 'PENDING_REVIEW',
    contact: { name: 'Coolwave Traders', phone: '9867012345', email: 'sales@coolwave.example.com' },
    message: 'We are an authorised dealer and would like to list our ACs.',
    hoursAgo: 50,
  }),
  intake(6, {
    kind: 'PRODUCT_ENQUIRY',
    status: 'PENDING_REVIEW',
    contact: { name: 'Neha Desai', phone: '9876501234', email: null },
    items: [productLine('TLRbwbHUxbXgBIJ9eCZM', { status: 'PENDING' })],
    hoursAgo: 1,
  }),
  // Older, already handled requests (3 to 26 days old), so the Requests screen has a second page.
  // None is waiting or recent, so the overview numbers above stay the same.
  ...Array.from({ length: 24 }, (_, i) => {
    const n = 7 + i;
    const kinds = ['SERVICE_BOOKING', 'AMC_REQUEST', 'CONTACT', 'BASKET'];
    const statuses = ['APPROVED', 'REJECTED', 'DUPLICATE', 'SPAM', 'WITHDRAWN', 'IMPORTED_ARCHIVE'];
    return intake(n, {
      kind: kinds[i % kinds.length],
      status: statuses[i % statuses.length],
      contact: { name: `Old customer ${n}`, phone: `98111${String(n).padStart(5, '0')}`, email: null },
      hoursAgo: 72 + i * 24,
    });
  }),
];

const leadDto = (it) => ({
  ...it,
  items: it.items.map((line) => {
    const copy = { ...line };
    delete copy.quote;
    return copy;
  }),
});

const LEAD_STATUSES = ['PENDING_REVIEW', 'APPROVED', 'REJECTED', 'DUPLICATE', 'SPAM'];
const LEAD_KINDS = ['SERVICE_BOOKING', 'AMC_REQUEST', 'PRODUCT_ENQUIRY', 'CONTACT', 'BASKET', 'SELLER_INTEREST'];

/** GET /leads, like intakeService.list + leadsQuerySchema (422 on a bad value). */
function listLeads(q) {
  const blank = (v) => (v === null || v.trim() === '' ? undefined : v.trim());
  const status = blank(q.get('status'));
  const kind = blank(q.get('kind'));
  const search = blank(q.get('search'));
  const page = blank(q.get('page')) === undefined ? 1 : Number(q.get('page'));
  const pageSize = blank(q.get('pageSize')) === undefined ? 25 : Number(q.get('pageSize'));
  const details = [];
  if (status && !LEAD_STATUSES.includes(status)) details.push({ field: 'status', message: 'Invalid option', code: 'invalid_value' });
  if (kind && !LEAD_KINDS.includes(kind)) details.push({ field: 'kind', message: 'Invalid option', code: 'invalid_value' });
  if (search && search.length > 100) details.push({ field: 'search', message: 'Too long', code: 'too_big' });
  if (!Number.isInteger(page) || page < 1 || page > 10_000) details.push({ field: 'page', message: 'Invalid page', code: 'invalid_type' });
  if (!Number.isInteger(pageSize) || pageSize < 1 || pageSize > 100) details.push({ field: 'pageSize', message: 'Invalid page size', code: 'invalid_type' });
  if (details.length) return { details };

  const term = search?.toLowerCase();
  const digits = search?.replace(/\D/g, '') ?? '';
  const rows = intakes
    .filter((it) => (status ? it.status === status : q.get('hideRejected') !== '1' || it.status !== 'REJECTED'))
    .filter((it) => !kind || it.kind === kind)
    .filter(
      (it) =>
        !term ||
        [it.contact.name, it.contact.email ?? '', it.intakeNumber, it.trackingCode].some((v) => v.toLowerCase().includes(term)) ||
        (digits.length >= 4 && it.contact.phone.includes(digits.slice(-10))),
    )
    // PYS: oldest first while waiting for approval, otherwise newest first.
    .sort((a, b) => (status === 'PENDING_REVIEW' ? 1 : -1) * a.createdAt.localeCompare(b.createdAt));
  const from = (page - 1) * pageSize;
  return { data: { items: rows.slice(from, from + pageSize).map(leadDto), total: rows.length, page, pageSize } };
}

// ---- PR 7 enquiry model (marketplace): sellers on lines, hand-over, chase notes, due times.
// Mirrors PYS essAdmin.service (list/quote/close/handover/handover-text/note) and marketplace/handover.ts.
const ESS_SELLER_ID = 'e5500000-0000-4000-8000-000000000001';
const COOLCO_ID = '7c1d3e52-6a40-4b8e-a2f1-3d9b5c0e8a21'; // ACTIVE outside seller
const FROSTY_ID = '9e4f2a67-1b35-4c79-8d02-5a6e7f1c3b44'; // SUSPENDED outside seller
const ESS_DUE_PENDING = { handoverDueAt: null, priceDueAt: '2026-12-14T13:00:00+05:30', escalateAt: null, flag: 'ON_TIME' };
const sellerStub = (id) => {
  const r = sellerRows.find((x) => x.id === id);
  return { id: r.id, code: r.code, name: r.tradeName || r.legalName, isFirstParty: r.isFirstParty, status: r.status };
};

/**
 * Enquiries that belong to outside sellers (kept apart from `intakes`, so the Requests screen and its
 * counts do not change). Same shape as an intake line plus: sellerId, sellerNotifiedAt, due, closeReason,
 * closeNote, quotedVia. `legacy` leaves the `seller` key out, like a PYS from before PR 7.
 */
const mpIntakes = [];
function mpIntake(n, hoursAgo, contact, address, message, lines) {
  const it = intake(n, { kind: 'PRODUCT_ENQUIRY', status: 'APPROVED', contact, address, message, hoursAgo, items: lines.map((l) => productLine(l.productId, { status: l.status, quantity: l.quantity ?? 1, notes: l.notes ?? null, quote: l.quote ?? null })) });
  it.items.forEach((line, i) => {
    const l = lines[i];
    line.id = l.id;
    Object.assign(line, { sellerId: l.sellerId, legacy: Boolean(l.legacy), sellerNotifiedAt: l.sellerNotifiedAt ?? null, notifiedVia: l.notifiedVia ?? null, due: l.due ?? null, closeReason: l.closeReason ?? null, closeNote: l.closeNote ?? null, quotedVia: l.quotedVia ?? null });
  });
  mpIntakes.push(it);
}
const P1 = 'TLRbwbHUxbXgBIJ9eCZM';
const P2 = 'prod-1794761315308';
const P3 = 'oI1UpVLd2kug7WqY1ecF';
const due = (handoverDueAt, priceDueAt, escalateAt, flag) => ({ handoverDueAt, priceDueAt, escalateAt, flag });
mpIntake(41, 60, { name: 'Kavita Rao', phone: '9833011122', email: 'kavita.rao@example.com' }, { area: 'Powai', pincode: '400076' }, 'Evening calls only, please.', [
  { id: 'mp-line-1', sellerId: COOLCO_ID, status: 'QUOTE_PENDING', productId: P1, quantity: 1, notes: 'Wall mounting needed', due: due('2026-12-12T13:00:00+05:30', '2026-12-15T13:00:00+05:30', '2026-12-16T13:00:00+05:30', 'OVERDUE') },
  { id: 'mp-line-1b', sellerId: COOLCO_ID, status: 'QUOTE_PENDING', productId: P2, quantity: 2, due: due('2026-12-12T13:00:00+05:30', '2026-12-15T13:00:00+05:30', '2026-12-16T13:00:00+05:30', 'OVERDUE') },
]);
mpIntake(42, 90, { name: 'Imran Qureshi', phone: '9867701234', email: null }, { area: 'Kurla West', pincode: '400070' }, null, [
  { id: 'mp-line-2', sellerId: COOLCO_ID, status: 'QUOTE_PENDING', productId: P3, sellerNotifiedAt: '2026-12-10T11:30:00+05:30', due: due(null, '2026-12-11T13:00:00+05:30', '2026-12-12T13:00:00+05:30', 'ESCALATE') },
]);
mpIntake(43, 48, { name: 'Deepa Nair', phone: '9920045678', email: 'deepa.nair@example.com' }, { area: 'Vashi', city: 'Navi Mumbai', pincode: '400703' }, 'Need it before the weekend.', [
  { id: 'mp-line-3', sellerId: COOLCO_ID, status: 'QUOTED', productId: P1, sellerNotifiedAt: '2026-12-11T10:00:00+05:30', quotedVia: 'SELLER', quote: { total: 41500, note: 'Free installation.', at: ago(20) }, due: due(null, null, null, 'ON_TIME') },
]);
mpIntake(44, 100, { name: 'Sanjay Pillai', phone: '9892098765', email: null }, { area: 'Dadar', pincode: '400014' }, null, [
  { id: 'mp-line-4', sellerId: FROSTY_ID, status: 'QUOTE_PENDING', productId: P2, sellerNotifiedAt: '2026-12-09T12:00:00+05:30', due: due(null, '2026-12-10T13:00:00+05:30', '2026-12-11T13:00:00+05:30', 'ESCALATE') },
]);
mpIntake(45, 70, { name: 'Farah Khan', phone: '9004411223', email: 'farah.khan@example.com' }, { area: 'Bandra West', pincode: '400050' }, null, [
  { id: 'mp-line-5', sellerId: FROSTY_ID, status: 'QUOTED', productId: P3, sellerNotifiedAt: '2026-12-08T15:00:00+05:30', quotedVia: 'STAFF', quote: { total: 36900, note: null, at: ago(55) }, due: due(null, null, null, 'ON_TIME') },
]);
mpIntake(46, 30, { name: 'Vikram Joshi', phone: '9702200334', email: null }, { area: 'Ghatkopar', pincode: '400077' }, null, [
  { id: 'mp-line-6', sellerId: COOLCO_ID, status: 'QUOTE_PENDING', productId: P1, sellerNotifiedAt: '2026-12-12T16:00:00+05:30', notifiedVia: 'AUTO', closeNote: 'Seller said they will call back on Monday.', due: due(null, '2026-12-15T13:00:00+05:30', '2026-12-16T13:00:00+05:30', 'ON_TIME') },
]);
mpIntake(47, 120, { name: 'Meera Kapoor', phone: '9769012345', email: null }, { area: 'Mulund', city: 'Mumbai', pincode: '400080' }, null, [
  { id: 'mp-line-7', sellerId: COOLCO_ID, status: 'CANCELLED', productId: P2, sellerNotifiedAt: '2026-12-05T10:00:00+05:30', closeReason: 'CUSTOMER_NOT_INTERESTED', closeNote: 'Bought elsewhere.', due: due(null, null, null, null) },
]);
mpIntake(48, 40, { name: 'Old PYS Customer', phone: '9811100999', email: null }, { area: 'Sion', pincode: '400022' }, null, [
  { id: 'mp-line-8', sellerId: ESS_SELLER_ID, legacy: true, status: 'QUOTE_PENDING', productId: P3 },
]);
// Launch check F6-12: one approved enquiry with an ESS line and an outside seller's line, nothing handed over yet.
mpIntake(49, 2, { name: 'Rohit Mixed', phone: '9820012345', email: null }, { area: 'Chembur', pincode: '400071' }, 'Two ACs, one from each seller.', [
  { id: 'mp-line-9a', sellerId: ESS_SELLER_ID, status: 'QUOTE_PENDING', productId: P2 },
  { id: 'mp-line-9b', sellerId: COOLCO_ID, status: 'QUOTE_PENDING', productId: P1, due: due('2026-12-15T13:00:00+05:30', '2026-12-17T13:00:00+05:30', '2026-12-18T13:00:00+05:30', 'ON_TIME') },
]);

mpIntake(50, 3, { name: 'Lakshmi Venkataraman', phone: '9819911223', email: null }, { line: 'Flat 1204, Building No. 7, Shreeji-Krupa-Co-operative-Housing-Society-Limited, Off Lal Bahadur Shastri Marg, near the old octroi naka, Kurla West', pincode: '400070' }, null, [
  { id: 'mp-line-10', sellerId: COOLCO_ID, status: 'QUOTE_PENDING', productId: P1, quantity: 2, sellerNotifiedAt: '2026-12-13T09:00:00+05:30', notifiedVia: 'AUTO', due: due(null, '2026-12-18T13:00:00+05:30', '2026-12-19T13:00:00+05:30', 'ON_TIME') },
]);

// A sold line whose customer details ESS removed from the seller's view (S14 R2.4).
mpIntake(51, 200, { name: 'Removed Customer', phone: '9800000051', email: null }, { area: 'Thane', pincode: '400601' }, null, [
  { id: 'mp-line-11', sellerId: COOLCO_ID, status: 'FULFILLED', productId: P1, sellerNotifiedAt: '2026-12-01T10:00:00+05:30', quotedVia: 'SELLER', quote: { total: 39000, note: 'Installed.', at: ago(190) }, due: due(null, null, null, null) },
]);
mpIntakes.at(-1).items[0].customerRemovedAt = ago(100);

const allEnquiryLines = () => [...intakes, ...mpIntakes].filter((it) => it.status === 'APPROVED').flatMap((it) => it.items.filter((l) => l.type === 'PRODUCT').map((l) => ({ it, line: l })));
const lineSellerId = (line) => line.sellerId ?? ESS_SELLER_ID;
const isOpen = (line) => line.status === 'QUOTE_PENDING' || line.status === 'QUOTED';
const lineDue = (line) => line.due ?? (line.status === 'QUOTE_PENDING' ? ESS_DUE_PENDING : { handoverDueAt: null, priceDueAt: null, escalateAt: null, flag: line.status === 'QUOTED' ? 'ON_TIME' : null });

function enquiryView(it, line) {
  const out = {
    lineId: line.id,
    intakeNumber: it.intakeNumber,
    trackingCode: it.trackingCode,
    receivedAt: it.createdAt,
    productId: line.productId,
    productName: line.name,
    quantity: line.quantity,
    notes: line.notes,
    status: line.status,
    listedPrice: line.price?.total ?? null,
    quote: line.quote,
    quotedVia: line.quote ? (line.quotedVia ?? 'STAFF') : null,
    sellerNotifiedAt: line.sellerNotifiedAt ?? null,
    waitingSince: line.status === 'QUOTE_PENDING' ? it.review.reviewedAt : line.status === 'QUOTED' ? (line.quote?.at ?? null) : null,
    closeReason: line.closeReason ?? null,
    closeNote: line.closeNote ?? null,
    customer: {
      name: it.contact.name,
      phone: it.contact.phone,
      email: it.contact.email,
      area: it.address.area,
      city: it.address.city,
      pincode: it.address.pincode,
      message: it.request.message,
    },
  };
  if (line.legacy) return out; // old PYS: no seller, due or flag keys at all
  const sellerNotifiedVia = line.sellerNotifiedAt ? (line.notifiedVia ?? 'STAFF') : null;
  return { ...out, seller: sellerStub(lineSellerId(line)), sellerNotifiedVia, due: lineDue(line), customerRemovedAt: line.customerRemovedAt ?? null };
}

/** GET /enquiries: AC lines of approved requests, newest first; `sellerId` only narrows the list. */
function listEnquiries(sellerId) {
  return allEnquiryLines()
    .filter(({ line }) => !sellerId || lineSellerId(line) === sellerId)
    .map(({ it, line }) => enquiryView(it, line))
    .sort((a, b) => b.receivedAt.localeCompare(a.receivedAt));
}

/** GET /overview `enquiries`: open waiting lines by due flag (staff scope). */
const enquiryCounts = () => {
  const waiting = allEnquiryLines().filter(({ line }) => line.status === 'QUOTE_PENDING' && !line.legacy);
  return { overdue: waiting.filter(({ line }) => lineDue(line).flag === 'OVERDUE').length, escalate: waiting.filter(({ line }) => lineDue(line).flag === 'ESCALATE').length };
};

const ENQUIRY_CLOSE_REASONS = ['SELLER_NO_RESPONSE', 'CUSTOMER_NOT_INTERESTED', 'OTHER'];
const clean1 = (v) => String(v ?? '').replace(/\s+/g, ' ').trim();

/** The copy text of marketplace/handover.ts buildHandoverText (email off; no street address, no tracking code). */
function handoverText(it, ownLines, sellerName) {
  const out = [`Enquiry ${clean1(it.intakeNumber)} for ${clean1(sellerName)}`, `Name: ${clean1(it.contact.name)}`, `Mobile: ${clean1(it.contact.phone)}`];
  if (clean1(it.address.area)) out.push(`Area: ${clean1(it.address.area)}`);
  if (clean1(it.address.city)) out.push(`City: ${clean1(it.address.city)}`);
  if (clean1(it.address.pincode)) out.push(`PIN code: ${clean1(it.address.pincode)}`);
  if (clean1(it.request.message)) out.push(`Message: ${clean1(it.request.message)}`);
  out.push('Requested ACs:');
  ownLines.forEach((l, i) => out.push(`${i + 1}. ${clean1(l.name)} x ${l.quantity}${clean1(l.notes) ? ` (${clean1(l.notes)})` : ''}`));
  return out.join('\n');
}

/** expectedQuotedAt as PYS takes it: null, or an ISO time with its zone. */
const isPriceTime = (at) => at === null || (typeof at === 'string' && /^\d{4}-\d{2}-\d{2}T.*(Z|[+-]\d{2}:\d{2})$/.test(at) && !Number.isNaN(Date.parse(at)));
const samePriceTime = (expected, actual) => (expected === null || actual === null ? expected === actual : Date.parse(expected) === Date.parse(actual));

/** Saves a price and remembers when (PYS queues one WEB_ENQUIRY_QUOTED event per saved price). */
function savePrice(line, total, note, via) {
  line.priceEvents = priceEvents(line);
  line.status = 'QUOTED';
  line.quote = { total, note, at: new Date().toISOString() };
  line.quotedVia = via;
  line.priceEvents.push(Date.now());
}
/** A seeded price counts as one saved price. */
const priceEvents = (line) => line.priceEvents ?? (line.quote ? [Date.parse(line.quote.at)] : []);

/**
 * GET /enquiries/:lineId/handover-text and POST /enquiries/:lineId/(quote|close|handover|note), like
 * essAdminService with enquiryLineParamSchema, enquiryQuoteSchema, enquiryCloseSchema, enquiryNoteSchema
 * (422 details as PYS's validate middleware sends them). Errors: 404 unknown line, 409 closed /
 * suspended seller / needs hand-over, 422 validation. Sold → FULFILLED, not taken → CANCELLED.
 */
function enquiryWrite(path, method, rawBody) {
  const m = /^\/enquiries\/([^/]+)\/(quote|close|handover|note|handover-text)$/.exec(path);
  if (!m) return null;
  const action = m[2];
  if ((action === 'handover-text') !== (method === 'GET') || (method !== 'GET' && method !== 'POST')) return null;
  const lineId = decodeURIComponent(m[1]).trim();
  let body = {};
  if (method === 'POST') {
    try {
      body = JSON.parse(rawBody || '{}');
    } catch {
      return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
    }
  }
  const details = [];
  const isObj = body && typeof body === 'object' && !Array.isArray(body);
  if (!isObj) details.push({ field: '', message: 'Invalid input: expected object', code: 'invalid_type' });
  const allowed = { quote: ['total', 'note', 'expectedQuotedAt'], close: ['result', 'reason', 'note'], handover: [], note: ['note'], 'handover-text': [] }[action];
  const extra = isObj ? Object.keys(body).filter((k) => !allowed.includes(k)) : [];
  if (extra.length) details.push({ field: '', message: `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, code: 'unrecognized_keys' });
  const textField = (field, { required = false } = {}) => {
    const n = typeof body[field] === 'string' && body[field].trim() === '' && !required ? null : body[field];
    if (n === undefined || n === null) {
      if (required) details.push({ field, message: 'Invalid input: expected string, received undefined', code: 'invalid_type' });
      return null;
    }
    if (typeof n !== 'string') details.push({ field, message: 'Invalid input: expected string', code: 'invalid_type' });
    else if (n.trim().length < (required ? 1 : 0)) details.push({ field, message: 'Write a note', code: 'too_small' });
    else if (n.trim().length > 500) details.push({ field, message: 'Too big: expected string to have <=500 characters', code: 'too_big' });
    else return n.trim();
    return null;
  };
  let note = null;
  if (isObj && action === 'quote') {
    const t = body.total;
    if (typeof t !== 'number' || !Number.isFinite(t)) details.push({ field: 'total', message: 'Invalid input: expected number', code: 'invalid_type' });
    else if (t < 0) details.push({ field: 'total', message: 'Too small: expected number to be >=0', code: 'too_small' });
    else if (t > 10_000_000) details.push({ field: 'total', message: 'Too big: expected number to be <=10000000', code: 'too_big' });
    else if (!(t > 0)) details.push({ field: 'total', message: 'Enter the price', code: 'custom' });
    note = textField('note');
    if (body.expectedQuotedAt !== undefined && !isPriceTime(body.expectedQuotedAt)) details.push({ field: 'expectedQuotedAt', message: 'Invalid ISO datetime', code: 'invalid_format' });
  }
  if (isObj && action === 'note') note = textField('note', { required: true });
  if (isObj && action === 'close') {
    if (!['SOLD', 'NOT_TAKEN'].includes(body.result)) details.push({ field: 'result', message: 'Invalid option: expected one of "SOLD"|"NOT_TAKEN"', code: 'invalid_value' });
    if (body.reason !== undefined && !ENQUIRY_CLOSE_REASONS.includes(body.reason)) details.push({ field: 'reason', message: 'Invalid option: expected one of "SELLER_NO_RESPONSE"|"CUSTOMER_NOT_INTERESTED"|"OTHER"', code: 'invalid_value' });
    else if (body.result === 'NOT_TAKEN' && !body.reason) details.push({ field: 'reason', message: 'Choose why it was not taken', code: 'custom' });
    else if (body.result === 'SOLD' && body.reason) details.push({ field: 'reason', message: 'A reason is only for "not taken"', code: 'custom' });
    note = textField('note');
  }
  if (lineId.length < 1 || lineId.length > 100) details.unshift({ field: 'lineId', message: 'Invalid lineId', code: 'too_big' });
  if (details.length) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details };

  const hit = allEnquiryLines().find(({ line }) => line.id === lineId);
  if (!hit) return { status: 404, code: 'NOT_FOUND', message: 'Enquiry not found' };
  const { it, line } = hit;
  const seller = sellerRows.find((r) => r.id === lineSellerId(line));
  const outside = !seller.isFirstParty;
  const conflict = (message) => ({ status: 409, code: 'CONFLICT', message });
  if (!isOpen(line)) return conflict('This enquiry is not approved yet or is already closed.');

  if (action === 'handover' || action === 'handover-text') {
    if (!outside) return conflict('ESS lines need no hand-over');
    if (seller.status !== 'ACTIVE') return conflict('This seller is not active');
    const own = it.items.filter((l) => l.type === 'PRODUCT' && lineSellerId(l) === seller.id && isOpen(l));
    if (action === 'handover-text') return { data: { text: handoverText(it, own, seller.tradeName || seller.legalName), sellerNotifiedAt: line.sellerNotifiedAt ?? null, lineIds: own.map((l) => l.id) } };
    if (line.sellerNotifiedAt) return { data: { lineId, alreadySent: true, sellerNotifiedAt: line.sellerNotifiedAt, lineIds: [lineId] } };
    const now = new Date().toISOString();
    const marked = own.filter((l) => l.id === lineId || !l.sellerNotifiedAt);
    marked.forEach((l) => (l.sellerNotifiedAt = now));
    return { data: { lineId, alreadySent: false, sellerNotifiedAt: now, lineIds: marked.map((l) => l.id) } };
  }
  if (action === 'note') {
    line.closeNote = note;
    return { data: { lineId } };
  }
  if (action === 'quote') {
    if (outside && seller.status !== 'ACTIVE') return conflict('This seller is not active');
    if (outside && !line.sellerNotifiedAt) return conflict('Send the details to the seller first.');
    const updated = line.status === 'QUOTED';
    if (updated && line.quote.total === body.total && (line.quote.note ?? null) === note) return { data: { lineId: line.id, status: 'QUOTED', updated, emailed: false } };
    // Optional for staff (S14 R2.3): without it the price is saved whatever the page showed.
    if (body.expectedQuotedAt !== undefined && !samePriceTime(body.expectedQuotedAt, line.quote?.at ?? null)) return conflict('This enquiry changed, reload it.');
    savePrice(line, body.total, note, 'STAFF');
    return { data: { lineId: line.id, status: 'QUOTED', updated, emailed: true } };
  }
  if (outside && seller.status !== 'ACTIVE' && body.result === 'SOLD' && line.status !== 'QUOTED') return conflict('This seller is not active');
  line.status = body.result === 'SOLD' ? 'FULFILLED' : 'CANCELLED';
  line.closeReason = body.result === 'NOT_TAKEN' ? body.reason : null;
  if (note !== null) line.closeNote = note;
  line.due = due(null, null, null, null);
  return { data: { lineId: line.id, status: line.status } };
}

/**
 * Field checks of a listing draft (what productPatchSchema / listingDraftSchema check: types, lengths,
 * price above MRP is 422 on "price"; 422 details as PYS's validate middleware sends them). PYS's
 * POST /products and PATCH /products/:id no longer exist: every change goes through listings below.
 */
const PRODUCT_TEXT = {
  brand: 60, modelNumber: 80, tonnage: 20, starRating: 20, description: 4000, coolingCapacity: 60, powerConsumption: 60,
  refrigerant: 40, noiseLevel: 40, dimensions: 120, warranty: 200, spaceType: 60, idealFor: 120, countryOfOrigin: 80,
  manufacturerName: 200, manufacturerAddress: 500, consumerCare: 300,
};
const PRODUCT_KEYS = ['id', 'name', 'category', ...Object.keys(PRODUCT_TEXT), 'price', 'mrp', 'stock', 'isCustomQuote', 'keyFeatures', 'imageUrl', 'isPublished', 'displayOrder'];
const slugify = (name) =>
  name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'ac';

function checkProduct(body, { patch }) {
  const details = [];
  const issue = (field, message, code) => details.push({ field, message, code });
  const out = {};
  if (!body || typeof body !== 'object' || Array.isArray(body)) {
    issue('', 'Invalid input: expected object', 'invalid_type');
    return { details };
  }
  const allowed = patch ? PRODUCT_KEYS.filter((k) => k !== 'id') : PRODUCT_KEYS;
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) issue('', `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys');
  const blank = (v) => typeof v === 'string' && v.trim() === '';
  const has = (k) => body[k] !== undefined;

  if (!patch && has('id') && !blank(body.id)) {
    if (typeof body.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,80}$/.test(body.id.trim())) issue('id', 'Use lowercase letters, digits and -', 'invalid_format');
    else out.id = body.id.trim();
  }
  if (has('name') || !patch) {
    const n = body.name;
    if (typeof n !== 'string') issue('name', 'Invalid input: expected string, received undefined', 'invalid_type');
    else if (n.trim().length < 2) issue('name', 'Too small: expected string to have >=2 characters', 'too_small');
    else if (n.trim().length > 200) issue('name', 'Too big: expected string to have <=200 characters', 'too_big');
    else out.name = n.trim();
  }
  if (has('category')) {
    if (typeof body.category !== 'string' || !/^[a-z_]{2,40}$/.test(body.category.trim())) issue('category', 'Invalid string: must match pattern /^[a-z_]{2,40}$/', 'invalid_format');
    else out.category = body.category.trim();
  } else if (!patch) out.category = 'new_ac';
  for (const [k, max] of Object.entries(PRODUCT_TEXT)) {
    if (!has(k)) continue;
    const v = blank(body[k]) ? null : body[k];
    if (v !== null && typeof v !== 'string') issue(k, 'Invalid input: expected string', 'invalid_type');
    else if (v !== null && v.trim().length > max) issue(k, `Too big: expected string to have <=${max} characters`, 'too_big');
    else out[k] = v === null ? null : v.trim();
  }
  for (const k of ['price', 'mrp']) {
    if (!has(k)) continue;
    const v = body[k];
    if (v === null) out[k] = null;
    else if (typeof v !== 'number' || !Number.isFinite(v)) issue(k, 'Invalid input: expected number', 'invalid_type');
    else if (v < 0) issue(k, 'Too small: expected number to be >=0', 'too_small');
    else if (v > 10_000_000) issue(k, 'Too big: expected number to be <=10000000', 'too_big');
    else out[k] = v;
  }
  for (const k of ['stock', 'displayOrder']) {
    if (!has(k)) continue;
    const v = body[k];
    if (!Number.isInteger(v) || v < 0 || v > 100_000) issue(k, 'Invalid input: expected int between 0 and 100000', 'invalid_type');
    else out[k] = v;
  }
  for (const k of ['isCustomQuote', 'isPublished']) {
    if (!has(k)) continue;
    if (typeof body[k] !== 'boolean') issue(k, 'Invalid input: expected boolean', 'invalid_type');
    else out[k] = body[k];
  }
  if (has('keyFeatures')) {
    const f = body.keyFeatures;
    if (!Array.isArray(f)) issue('keyFeatures', 'Invalid input: expected array', 'invalid_type');
    else if (f.length > 20) issue('keyFeatures', 'Too big: expected array to have <=20 items', 'too_big');
    else {
      f.forEach((x, i) => {
        if (typeof x !== 'string' || x.trim().length < 1 || x.trim().length > 200) issue(`keyFeatures.${i}`, 'Invalid feature', 'invalid_type');
      });
      out.keyFeatures = f.map((x) => String(x).trim());
    }
  }
  if (has('imageUrl') && !blank(body.imageUrl)) {
    const v = body.imageUrl;
    // zod's url(): anything new URL() can read (so a site path like /images/... is refused).
    if (v !== null && (typeof v !== 'string' || !URL.canParse(v.trim()) || v.trim().length > 1000)) issue('imageUrl', 'Invalid URL', 'invalid_format');
    else out.imageUrl = v === null ? null : v.trim();
  }
  if (out.price != null && out.mrp != null && out.price > out.mrp) issue('price', 'Selling price cannot be above the MRP', 'custom');
  return details.length ? { details } : { input: out };
}

// ---------------------------------------------------------------- listings (revisions, in memory)
// A stand-in for listings.service + adminListings routes (S14 F3): drafts, submit, withdraw, approve,
// reject, history, and the immediate changes (stock, take down / put back, display order). Roles: ESS
// Staff and ESS Admin draft and send; only ESS Admin approves, rejects and sets the display order.
// A product has at most one open (DRAFT or SUBMITTED) revision. Approve and reject need the
// `expectedUpdatedAt` the reviewer loaded (409 "This listing changed, review it again" otherwise).
const LISTING_FIELDS = [
  'name', 'category', 'brand', 'modelNumber', 'tonnage', 'starRating', 'price', 'mrp', 'isCustomQuote', 'description', 'coolingCapacity',
  'powerConsumption', 'refrigerant', 'noiseLevel', 'dimensions', 'keyFeatures', 'imageUrl', 'warranty', 'countryOfOrigin', 'spaceType', 'idealFor',
  'manufacturerName', 'manufacturerAddress', 'consumerCare',
];
const LISTING_CATEGORIES = ['new_ac', 'residential', 'commercial', 'industrial'];
const PHOTO_BUCKET_PATH = '/storage/v1/object/public/ess-product-photos/';
// Photos "uploaded earlier" from the admin; deleting one takes it off this list.
const uploadedPhotos = ['2026-12-14/0b5f3c1e-7a2d-4c8e-9f10-2a3b4c5d6e7f.png'];
const revisions = [];
let revisionStamp = 0;
// Like a database timestamp: microseconds and an offset, so the screens must send it back verbatim.
const stampNow = () => `${new Date().toISOString().slice(0, 19)}.${String(++revisionStamp).padStart(6, '0')}+00:00`;
const openRevision = (productId) => revisions.find((r) => r.productId === productId && (r.status === 'DRAFT' || r.status === 'SUBMITTED'));
const personName = (id) => [...Object.values(ACTORS), ...Object.values(SELLER_ACTORS)].find((a) => a.profileId === id)?.name ?? null;
const liveOf = (p) => ({ ...Object.fromEntries(LISTING_FIELDS.map((f) => [f, p[f] ?? null])), stock: p.stock, isPublished: p.isPublished !== false });
const pickKeys = (live, keys) => Object.fromEntries(keys.map((k) => [k, live[k] ?? null]));

/** `forSeller`: like PYS views() in seller scope, a staff-written draft and every reviewer are "ESS team". */
function revisionView(r, forSeller = false) {
  const authorKind = r.authorKind ?? 'STAFF';
  const p = productById(r.productId);
  const live = p ? liveOf(p) : null;
  const open = r.status === 'DRAFT' || r.status === 'SUBMITTED';
  let before = null;
  if (r.status === 'APPROVED') before = r.before ?? null;
  else if (open && r.kind === 'CHANGE' && live) before = pickKeys(live, Object.keys(r.payload));
  return {
    id: r.id, productId: r.productId, sellerId: r.sellerId, sellerName: sellerRows.find((x) => x.id === r.sellerId)?.tradeName ?? sellerRows.find((x) => x.id === r.sellerId)?.legalName ?? null,
    kind: r.kind, status: r.status, authorKind, payload: r.payload, before, live, createdBy: r.createdBy,
    createdByName: forSeller && authorKind === 'STAFF' ? 'ESS team' : personName(r.createdBy),
    submittedAt: r.submittedAt ?? null, submittedBy: r.submittedBy ?? null, reviewedAt: r.reviewedAt ?? null, reviewedBy: r.reviewedBy ?? null,
    reviewedByName: r.reviewedBy ? (forSeller ? 'ESS team' : personName(r.reviewedBy)) : null, reviewReason: r.reviewReason ?? null, closedByEss: r.status === 'WITHDRAWN' && Boolean(r.reviewedAt), createdAt: r.createdAt, updatedAt: r.updatedAt, baseUpdatedAt: r.baseUpdatedAt ?? null,
  };
}

/** listingDraftSchema: strict (only the 24 approval fields), price never null, text kept as typed. */
function checkPayload(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return { details: [{ field: 'payload', message: 'Invalid input: expected object', code: 'invalid_type' }] };
  const extra = Object.keys(raw).filter((k) => !LISTING_FIELDS.includes(k));
  if (extra.length) return { details: [{ field: 'payload', message: `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, code: 'unrecognized_keys' }] };
  if (raw.price === null) return { details: [{ field: 'payload.price', message: 'Invalid input: expected number, received null', code: 'invalid_type' }] };
  const checked = checkProduct(raw, { patch: true });
  if (checked.details) return { details: checked.details.map((d) => ({ ...d, field: `payload.${d.field}`.replace(/\.$/, '') })) };
  return { payload: checked.input };
}

const isText = (v) => typeof v === 'string' && v.trim() !== '';
/** submitIssues: what is still missing before a draft may go for review (judged on the result for a change). */
function submitIssues(c) {
  const out = [];
  for (const [f, m] of [['name', 'Enter the product name'], ['brand', 'Enter the brand'], ['modelNumber', 'Enter the model number'], ['warranty', 'Enter the warranty'], ['countryOfOrigin', 'Enter the country of origin'],
    ['starRating', 'Enter the star rating'], ['manufacturerName', 'Enter the manufacturer or importer'],
    ['manufacturerAddress', 'Enter the manufacturer or importer address'], ['consumerCare', 'Enter the consumer care phone or email']]) {
    if (!isText(c[f])) out.push({ field: f, message: m });
  }
  if (c.isCustomQuote !== true && !(typeof c.price === 'number' && c.price > 0)) out.push({ field: 'price', message: 'Enter a price above 0, or mark the listing as price on request' });
  // Like PYS: no MRP (or 0) is "Enter the MRP"; any other value outside 1 to 1,00,00,000 gets the range sentence.
  if (c.mrp === undefined || c.mrp === null || c.mrp === 0) out.push({ field: 'mrp', message: 'Enter the MRP' });
  else if (typeof c.mrp !== 'number' || !Number.isFinite(c.mrp) || c.mrp < 1 || c.mrp > 10_000_000) out.push({ field: 'mrp', message: 'MRP must be a number from 1 to 1,00,00,000' });
  else if (typeof c.price === 'number' && c.price > c.mrp) out.push({ field: 'price', message: 'Selling price cannot be above the MRP' });
  if (!LISTING_CATEGORIES.includes(c.category)) out.push({ field: 'category', message: 'Choose a category: new AC, residential, commercial or industrial' });
  if (!(isText(c.imageUrl) && c.imageUrl.includes(PHOTO_BUCKET_PATH))) out.push({ field: 'imageUrl', message: 'Use a photo uploaded to the ESS product photos' });
  return out;
}

function listingsRoute(path, method, rawBody, actor, url) {
  const admin = actor.roles.includes('ESS_ADMIN');
  const staff = admin || actor.roles.includes('ESS_STAFF');
  const m = /^\/(listings|products)(?:\/([^/]+))?(?:\/([a-z-]+))?$/.exec(path);
  if (!m) return null;
  const [, area, rawId, sub] = m;
  const isListings = area === 'listings';
  const known =
    (isListings && ((!rawId && (method === 'GET' || method === 'POST')) || (rawId && !sub && (method === 'GET' || method === 'PATCH')) || (rawId && ['submit', 'withdraw', 'approve', 'reject', 'close'].includes(sub) && method === 'POST'))) ||
    (!isListings && rawId && ((sub === 'revisions' && method === 'POST') || (sub === 'history' && method === 'GET') || (sub === 'stock' && method === 'PUT') || (['take-down', 'put-back'].includes(sub) && method === 'POST') || (sub === 'display-order' && method === 'PUT')));
  if (!known) return null;
  if (!staff) return { status: 403, code: 'FORBIDDEN', message: 'No access.' };
  const needsAdmin = (isListings && ['approve', 'reject', 'close'].includes(sub)) || sub === 'display-order';
  if (needsAdmin && !admin) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can do this.' };
  const bad = (field, message, code = 'custom') => ({ status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: [{ field, message, code }] });
  const conflict = (message) => ({ status: 409, code: 'CONFLICT', message });
  const gone = (what) => ({ status: 404, code: 'NOT_FOUND', message: `${what} not found` });

  if (isListings && !rawId && method === 'GET') {
    const status = url.searchParams.get('status');
    if (status && !['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN'].includes(status)) return bad('status', 'Invalid option', 'invalid_value');
    return { data: { revisions: revisions.filter((r) => !status || r.status === status).slice().reverse().map(revisionView) } };
  }
  const productId = !isListings && rawId ? decodeURIComponent(rawId).trim() : null;
  if (productId !== null) {
    if (productId.length < 1 || productId.length > 100) return bad('id', 'Invalid id', 'too_big');
    const p = productById(productId);
    if (sub === 'history') return { data: { revisions: revisions.filter((r) => r.productId === productId).slice().reverse().map(revisionView) } };
    if (!p) return gone('Product');
    let body = {};
    if (method !== 'POST' || sub === 'revisions') {
      try { body = JSON.parse(rawBody || '{}'); } catch { return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' }; }
    }
    const touch = (fields) => { Object.assign(p, fields, { updatedAt: stampNow() }); const o = openRevision(productId); if (o && o.kind === 'CHANGE') o.baseUpdatedAt = p.updatedAt; };
    const done = () => ({ data: { productId, stock: p.stock, inStock: p.stock > 0, isPublished: p.isPublished !== false, displayOrder: p.displayOrder, takenDownBy: p.takenDownBy ?? null, updatedAt: p.updatedAt } });
    if (sub === 'revisions') {
      const unknown = Object.keys(body).filter((k) => k !== 'payload');
      if (unknown.length) return bad('', `Unrecognized key(s) in object: ${unknown.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys');
      const c = checkPayload(body.payload);
      if (c.details) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: c.details };
      if (Object.keys(c.payload).length === 0) return bad('payload', 'Change at least one field', 'required');
      const held = openRevision(productId);
      if (held) return conflict(held.authorKind === 'SELLER' ? 'This draft belongs to the seller. Approve or reject it.' : 'This product already has an open draft');
      const now = stampNow();
      const r = { id: randomUUID(), productId, sellerId: p.sellerId ?? p.seller?.id ?? sellerRows[0].id, kind: 'CHANGE', status: 'DRAFT', authorKind: 'STAFF', payload: c.payload, createdBy: actor.profileId, createdAt: now, updatedAt: now, baseUpdatedAt: p.updatedAt };
      revisions.push(r);
      return { status: 201, data: revisionView(r) };
    }
    if (sub === 'stock') {
      if (!Number.isInteger(body.stock) || body.stock < 0 || body.stock > 100_000 || Object.keys(body).length !== 1) return bad('stock', 'Stock is a whole number from 0 to 100000', 'invalid_type');
      touch({ stock: body.stock, inStock: body.stock > 0 });
      return done();
    }
    if (sub === 'display-order') {
      if (!Number.isInteger(body.displayOrder) || body.displayOrder < 0 || body.displayOrder > 100_000 || Object.keys(body).length !== 1) return bad('displayOrder', 'Display order is a whole number from 0 to 100000', 'invalid_type');
      touch({ displayOrder: body.displayOrder });
      return done();
    }
    touch(sub === 'put-back' ? { isPublished: true, takenDownBy: null } : { isPublished: false, takenDownBy: 'STAFF' });
    return done();
  }

  // /listings/:id ...
  if (method === 'POST' && !rawId) {
    let body;
    try { body = JSON.parse(rawBody || '{}'); } catch { return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' }; }
    const unknown = Object.keys(body).filter((k) => !['sellerId', 'payload'].includes(k));
    if (unknown.length) return bad('', `Unrecognized key(s) in object: ${unknown.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys');
    if (typeof body.sellerId !== 'string' || !UUID_RE.test(body.sellerId)) return bad('sellerId', 'Not a valid seller id', 'invalid_format');
    const c = checkPayload(body.payload);
    if (c.details) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: c.details };
    if (!isText(c.payload.name)) return bad('payload.name', 'Enter the product name', 'required');
    const seller = sellerRows.find((x) => x.id === body.sellerId);
    if (!seller) return gone('Seller');
    if (seller.status !== 'ACTIVE' && seller.status !== 'PENDING_REVIEW') return conflict('This seller is not active');
    const now = stampNow();
    const r = { id: randomUUID(), productId: `${slugify(c.payload.name)}-${Math.random().toString(16).slice(2, 8).padEnd(6, '0')}`, sellerId: seller.id, kind: 'NEW', status: 'DRAFT', authorKind: 'STAFF', payload: c.payload, createdBy: actor.profileId, createdAt: now, updatedAt: now, baseUpdatedAt: null };
    revisions.push(r);
    return { status: 201, data: revisionView(r) };
  }
  const id = decodeURIComponent(rawId);
  if (!UUID_RE.test(id)) return bad('id', 'Not a valid listing id', 'invalid_format');
  const r = revisions.find((x) => x.id === id);
  if (!r) return gone('Listing');
  if (method === 'GET') return { data: revisionView(r) };
  let body = {};
  if (method === 'PATCH' || ['approve', 'reject', 'close'].includes(sub)) {
    try { body = JSON.parse(rawBody || '{}'); } catch { return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' }; }
  }
  const stampOk = typeof body.expectedUpdatedAt === 'string' && /^\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(\.\d{1,9})?(Z|[+-]\d{2}(:?\d{2})?)?$/.test(body.expectedUpdatedAt);
  const save = (fields) => { Object.assign(r, fields, { updatedAt: stampNow() }); return { data: revisionView(r) }; };
  if (r.authorKind === 'SELLER' && (method === 'PATCH' || sub === 'submit' || sub === 'withdraw')) return conflict('This draft belongs to the seller. Approve or reject it.');

  if (method === 'PATCH') {
    const unknown = Object.keys(body).filter((k) => !['payload', 'expectedUpdatedAt'].includes(k));
    if (unknown.length) return bad('', `Unrecognized key(s) in object: ${unknown.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys');
    if (!stampOk) return bad('expectedUpdatedAt', 'Use the timestamp the listing was loaded with', 'invalid_format');
    const c = checkPayload(body.payload);
    if (c.details) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: c.details };
    if (r.status !== 'DRAFT') return conflict('Only a draft can be edited. Withdraw this listing to change it.');
    if (r.kind === 'NEW' && !isText(c.payload.name)) return bad('payload.name', 'Enter the product name', 'required');
    if (r.kind === 'CHANGE' && Object.keys(c.payload).length === 0) return bad('payload', 'Change at least one field', 'required');
    if (r.updatedAt !== body.expectedUpdatedAt) return conflict('This listing changed. Reload it and try again.');
    return save({ payload: c.payload });
  }
  if (sub === 'submit') {
    if (r.status !== 'DRAFT') return conflict('Only a draft can be sent for review');
    const p = productById(r.productId);
    const candidate = r.kind === 'CHANGE' && p ? { ...liveOf(p), ...r.payload } : r.payload;
    const relevant = r.kind === 'CHANGE' ? new Set([...Object.keys(r.payload), ...(['price', 'mrp', 'isCustomQuote'].some((k) => k in r.payload) ? ['price', 'mrp', 'isCustomQuote'] : [])]) : null;
    const issues = submitIssues(candidate).filter((i) => !relevant || relevant.has(i.field));
    if (issues.length) return { status: 422, code: 'VALIDATION_ERROR', message: 'This listing is not ready to send for review', details: issues.map((i) => ({ ...i, code: 'invalid' })) };
    return save({ status: 'SUBMITTED', submittedAt: new Date().toISOString(), submittedBy: actor.profileId });
  }
  if (sub === 'withdraw') {
    if (r.status !== 'DRAFT' && r.status !== 'SUBMITTED') return conflict('This listing can no longer be withdrawn');
    return save({ status: 'WITHDRAWN' });
  }
  // approve / reject / close (ESS Admin)
  if (!stampOk) return bad('expectedUpdatedAt', 'Use the timestamp the listing was loaded with', 'invalid_format');
  if ((sub === 'reject' || sub === 'close') && !(typeof body.reason === 'string' && body.reason.trim() !== '' && body.reason.length <= 500)) return bad('reason', 'A reason is required', 'required');
  if (sub === 'close') {
    if (r.authorKind !== 'SELLER') return conflict('This draft belongs to ESS. Withdraw it instead.');
    if (r.status === 'SUBMITTED') return conflict('The seller sent this listing for review. Approve or reject it.');
    if (r.status !== 'DRAFT') return conflict('This listing is already finished.');
    if (r.updatedAt !== body.expectedUpdatedAt) return conflict('This listing changed. Reload it and try again.');
    return save({ status: 'WITHDRAWN', reviewedAt: new Date().toISOString(), reviewedBy: actor.profileId, reviewReason: body.reason.trim() });
  }
  if (r.status !== 'SUBMITTED') return conflict('This listing is not waiting for review');
  if (r.updatedAt !== body.expectedUpdatedAt) return conflict('This listing changed, review it again');
  const now = new Date().toISOString();
  if (sub === 'reject') return save({ status: 'REJECTED', reviewedAt: now, reviewedBy: actor.profileId, reviewReason: body.reason.trim() });
  const p = productById(r.productId);
  if (r.kind === 'CHANGE') {
    if (!p) return conflict('The live product no longer exists');
    if (p.updatedAt !== r.baseUpdatedAt) return conflict('The live product changed since this draft was made, review it again');
    r.before = pickKeys(liveOf(p), Object.keys(r.payload));
    Object.assign(p, r.payload, { updatedAt: stampNow() });
  } else {
    if (p) return conflict('A product with this id already exists');
    const seller = sellerRows.find((x) => x.id === r.sellerId);
    if (!seller || seller.status !== 'ACTIVE') return conflict('This seller is not active');
    const created = toAdminProduct({ id: r.productId, name: r.payload.name, category: r.payload.category ?? 'new_ac', keyFeatures: [], seller: seller.isFirstParty ? FIRST_PARTY_SELLER : sellerDisclosure(seller), displayOrder: 100 });
    Object.assign(created, r.payload, { stock: 0, inStock: false, sellerId: seller.id, takenDownBy: null, updatedAt: stampNow() });
    productList.push(created);
  }
  return save({ status: 'APPROVED', reviewedAt: now, reviewedBy: actor.profileId });
}

/** GET /insights, like PYS essInsights.service.ts, worked out from this mock's own records (it keeps no activity log). */
function insights() {
  const istDay = (at) => new Date(Date.parse(at) + 5.5 * 3600_000).toISOString().slice(0, 10);
  const days = Array.from({ length: 30 }, (_, i) => istDay(ago((29 - i) * 24)));
  const none = () => ({ service: 0, newAc: 0, amc: 0, message: 0 });
  const requests = { service: days.map(() => 0), newAc: days.map(() => 0) };
  const kinds = { week: none(), month: none() };
  const week = { now: 0, before: 0 };
  const steps = { asked: 0, sentToSeller: 0, priced: 0, sold: 0 };
  const asked = new Map();
  const all = [...intakes, ...mpIntakes];
  for (const it of all) {
    const index = days.indexOf(istDay(it.createdAt));
    if (index < 0 || it.status === 'SPAM' || it.status === 'IMPORTED_ARCHIVE') continue;
    const has = (type) => it.kind === 'BASKET' && it.items.some((l) => l.type === type);
    const found = [
      (it.kind === 'SERVICE_BOOKING' || has('SERVICE')) && 'service',
      (it.kind === 'PRODUCT_ENQUIRY' || has('PRODUCT')) && 'newAc',
      (it.kind === 'AMC_REQUEST' || it.kind === 'AMC_RENEWAL' || has('AMC')) && 'amc',
      (it.kind === 'CONTACT' || it.kind === 'SELLER_INTEREST') && 'message',
    ].filter(Boolean);
    const age = 29 - index;
    for (const kind of found) {
      kinds.month[kind] += 1;
      if (age < 7) kinds.week[kind] += 1;
      if (kind === 'service' || kind === 'newAc') requests[kind][index] += 1;
    }
    if (found.length && age < 7) week.now += 1;
    else if (found.length && age < 14) week.before += 1;
    for (const line of it.items.filter((l) => l.type === 'PRODUCT')) {
      const sold = line.status === 'FULFILLED';
      const priced = sold || Boolean(line.quote);
      steps.asked += 1;
      if (priced || line.sellerNotifiedAt) steps.sentToSeller += 1;
      if (priced) steps.priced += 1;
      if (sold) steps.sold += 1;
      const entry = asked.get(line.productId) ?? { id: line.productId, name: productById(line.productId)?.name ?? line.name, photoUrl: productById(line.productId)?.imageUrl ?? null, count: 0 };
      entry.count += 1;
      asked.set(line.productId, entry);
    }
  }
  const waiting = allEnquiryLines().filter(({ line }) => line.status === 'QUOTE_PENDING' && lineSellerId(line) === ESS_SELLER_ID && !line.legacy);
  const events = [
    ...allEnquiryLines().flatMap(({ it, line }) => [
      line.quote && { id: `q-${line.id}`, at: line.quote.at, action: 'ESS_ENQUIRY_QUOTED', subject: it.intakeNumber },
      line.sellerNotifiedAt && { id: `h-${line.id}`, at: line.sellerNotifiedAt, action: 'ESS_ENQUIRY_HANDED_OVER', subject: it.intakeNumber },
    ]),
    ...revisions.filter((r) => r.submittedAt).map((r) => ({ id: `s-${r.id}`, at: r.submittedAt, action: 'ESS_LISTING_SUBMITTED', subject: r.payload.name ?? productById(r.productId)?.name ?? null })),
  ].filter(Boolean);
  return {
    days,
    requests,
    kinds,
    week,
    needPrice: { total: waiting.length, late: waiting.filter(({ line }) => lineDue(line).flag === 'OVERDUE').length },
    steps,
    topProducts: [...asked.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 4),
    activity: events.sort((a, b) => Date.parse(b.at) - Date.parse(a.at)).slice(0, 6),
  };
}

function overview() {
  const pending = intakes.filter((it) => it.status === 'PENDING_REVIEW');
  const since = ago(24);
  return {
    requests: {
      pendingReview: pending.length,
      last24Hours: intakes.filter((it) => it.createdAt >= since && it.status !== 'SPAM').length,
      sellerInterestPending: pending.filter((it) => it.kind === 'SELLER_INTEREST').length,
    },
    products: { total: productList.length, published: productList.filter((p) => p.isPublished !== false).length },
    enquiries: enquiryCounts(),
    changeRequests: changeRequests.filter((r) => r.status === 'PENDING').length,
    content: { blocksWithUnpublishedChanges: [...contentBlocks.values()].filter((b) => JSON.stringify(b.draft) !== JSON.stringify(b.published)).length },
  };
}

/**
 * Website text, like essAdminService listContent / getContent / saveDraft / publish and the routes'
 * validate({ params: contentKeyParamSchema, body: contentDraftSchema }) (422 details as PYS sends
 * them). PUT stores a draft (creating the block if needed); business.* / legal.* drafts are ESS Admin
 * only (403); a body over 64 KB is 400; business.identity is checked like businessIdentitySchema.
 * POST …/publish is ESS Admin only (403, the route's requireEssRole) and copies the draft to the
 * published text with the next version; an unknown key is 404.
 */
const CONTENT_KEY_RE = /^[a-z0-9]+(\.[a-z0-9-]+)*$/;
const ADMIN_ONLY_CONTENT = /^(business\.|legal\.)/;
const contentSummary = (b) => ({
  key: b.key,
  publishedVersion: b.publishedVersion,
  publishedAt: b.publishedAt,
  draftUpdatedAt: b.draftUpdatedAt,
  hasUnpublishedChanges: JSON.stringify(b.draft) !== JSON.stringify(b.published),
  adminOnly: ADMIN_ONLY_CONTENT.test(b.key),
});
const contentDetail = (b) => ({
  key: b.key,
  draft: clone(b.draft),
  published: clone(b.published),
  publishedVersion: b.publishedVersion,
  publishedAt: b.publishedAt,
  draftUpdatedAt: b.draftUpdatedAt,
  adminOnly: ADMIN_ONLY_CONTENT.test(b.key),
  history: [...b.history].sort((x, y) => y.version - x.version).slice(0, 20),
});

/** businessIdentitySchema (strict): the zod messages PYS would send, as "body.<field>". */
function checkIdentity(body) {
  const details = [];
  const issue = (field, message, code) => details.push({ field: `body.${field}`, message, code });
  const allowed = ['legalName', 'tradeName', 'proprietorName', 'gstin', 'address', 'phone', 'whatsapp', 'email', 'hours', 'warrantyDays', 'grievanceOfficer'];
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) details.push({ field: 'body', message: `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, code: 'unrecognized_keys' });
  const out = {};
  const text = (obj, k, field, { min = 0, max, nullable = false, email = false, re }) => {
    const v = obj[k];
    if (v === null && nullable) return (out[field] = null);
    if (typeof v !== 'string') return issue(field, `Invalid input: expected string, received ${v === null ? 'null' : typeof v}`, 'invalid_type');
    const t = v.trim();
    if (t.length < min) return issue(field, `Too small: expected string to have >=${min} characters`, 'too_small');
    if (t.length > max) return issue(field, `Too big: expected string to have <=${max} characters`, 'too_big');
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(t)) return issue(field, 'Invalid email address', 'invalid_format');
    if (re && !re.test(t)) return issue(field, 'GSTIN is 15 characters', 'invalid_format');
    out[field] = t;
  };
  text(body, 'legalName', 'legalName', { min: 2, max: 200 });
  text(body, 'tradeName', 'tradeName', { min: 2, max: 200 });
  text(body, 'proprietorName', 'proprietorName', { max: 120, nullable: true });
  text(body, 'gstin', 'gstin', { nullable: true, max: Infinity, re: /^[0-9]{2}[A-Z0-9]{13}$/ });
  text(body, 'address', 'address', { min: 5, max: 500 });
  text(body, 'phone', 'phone', { min: 6, max: 20 });
  text(body, 'whatsapp', 'whatsapp', { max: 20, nullable: true });
  text(body, 'email', 'email', { max: 254, email: true });
  text(body, 'hours', 'hours', { min: 2, max: 120 });
  const d = body.warrantyDays;
  if (!Number.isInteger(d) || d < 0 || d > 3650) issue('warrantyDays', 'Invalid input: expected int between 0 and 3650', 'invalid_type');
  else out.warrantyDays = d;
  const g = body.grievanceOfficer;
  if (!g || typeof g !== 'object' || Array.isArray(g)) issue('grievanceOfficer', 'Invalid input: expected object', 'invalid_type');
  else {
    const gExtra = Object.keys(g).filter((k) => !['name', 'email', 'phone'].includes(k));
    if (gExtra.length) issue('grievanceOfficer', `Unrecognized key(s) in object: ${gExtra.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys');
    const before = { ...out };
    text(g, 'name', 'grievanceOfficer.name', { max: 120, nullable: true });
    text(g, 'email', 'grievanceOfficer.email', { max: 254, nullable: true, email: true });
    text(g, 'phone', 'grievanceOfficer.phone', { max: 20, nullable: true });
    const grievanceOfficer = { name: out['grievanceOfficer.name'], email: out['grievanceOfficer.email'], phone: out['grievanceOfficer.phone'] };
    for (const k of Object.keys(out)) if (!(k in before)) delete out[k];
    out.grievanceOfficer = grievanceOfficer;
  }
  return details.length ? { details } : { body: out };
}

function contentRoute(path, method, rawBody, actor) {
  if (method === 'GET' && path === '/content') {
    return { data: { blocks: [...contentBlocks.values()].sort((a, b) => a.key.localeCompare(b.key)).map(contentSummary) } };
  }
  const m = /^\/content\/([^/]+)(\/publish)?$/.exec(path);
  if (!m) return null;
  const isPublish = Boolean(m[2]);
  if (!((isPublish && method === 'POST') || (!isPublish && (method === 'GET' || method === 'PUT')))) return null;
  const isAdmin = actor.roles.includes('ESS_ADMIN');
  if (isPublish && !isAdmin) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can do this.' };
  const key = decodeURIComponent(m[1]).trim();
  if (key.length > 80 || !CONTENT_KEY_RE.test(key)) {
    return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: [{ field: 'key', message: 'Invalid content key', code: 'invalid_format' }] };
  }
  const now = new Date().toISOString();

  if (method === 'GET') {
    const b = contentBlocks.get(key);
    return b ? { data: contentDetail(b) } : { status: 404, code: 'NOT_FOUND', message: 'Content block not found' };
  }

  if (isPublish) {
    const b = contentBlocks.get(key);
    if (!b) return { status: 404, code: 'NOT_FOUND', message: 'Content block not found' };
    b.published = clone(b.draft);
    b.publishedVersion += 1;
    b.publishedAt = now;
    b.history.push({ version: b.publishedVersion, publishedAt: now });
    return { data: contentDetail(b) };
  }

  // PUT: save the draft.
  let input;
  try {
    input = JSON.parse(rawBody || '{}');
  } catch {
    return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
  }
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  const details = [];
  if (!isObj(input)) details.push({ field: '', message: 'Invalid input: expected object', code: 'invalid_type' });
  else {
    const extra = Object.keys(input).filter((k) => k !== 'body');
    if (extra.length) details.push({ field: '', message: `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, code: 'unrecognized_keys' });
    if (!isObj(input.body)) details.push({ field: 'body', message: 'Invalid input: expected record', code: 'invalid_type' });
  }
  if (details.length) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details };
  if (ADMIN_ONLY_CONTENT.test(key) && !isAdmin) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can edit business and legal details.' };
  if (Buffer.byteLength(JSON.stringify(input.body), 'utf8') > 64 * 1024) return { status: 400, code: 'BAD_REQUEST', message: 'This content is too long (64 KB limit).' };
  let body = input.body;
  if (key === 'business.identity') {
    const checked = checkIdentity(body);
    if (checked.details) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: checked.details };
    body = checked.body;
  }
  const b = contentBlocks.get(key) ?? { key, draft: {}, published: null, publishedVersion: 0, publishedAt: null, draftUpdatedAt: now, history: [] };
  b.draft = clone(body);
  b.draftUpdatedAt = now;
  contentBlocks.set(key, b);
  return { data: contentDetail(b) };
}

// ---------------------------------------------------------------- services shown (in memory)
// Kept like PYS's service_catalog_items / amc_plans is_public + display_order, seeded from the
// public catalog fixture (AMC plans get 10, 20, 30 … in fixture order), so the admin "Services
// shown" screen and the public pages read the same lists: GET /catalog (public) leaves out hidden
// rows and follows the order, like PYS's catalog.service getPublicCatalog.
const displayState = {
  SERVICE: new Map(catalog.services.map((s) => [s.code, { isPublic: s.isPublic !== false, isActive: s.isActive !== false, displayOrder: Number(s.displayOrder ?? 100) }])),
  AMC: new Map(catalog.amcPlans.map((p, i) => [p.code, { isPublic: p.isPublic !== false, isActive: p.isActive !== false, displayOrder: (i + 1) * 10 }])),
};
const byOrder = (type) => (a, b) => displayState[type].get(a.code).displayOrder - displayState[type].get(b.code).displayOrder;
/** essAdminService getCatalogDisplay. */
function catalogDisplay() {
  return {
    services: [...catalog.services].sort(byOrder('SERVICE')).map((s) => ({ code: s.code, name: s.name, category: s.category, ...displayState.SERVICE.get(s.code) })),
    amcPlans: [...catalog.amcPlans].sort(byOrder('AMC')).map((p) => ({ code: p.code, planCode: p.planCode, name: p.name, category: p.category, ...displayState.AMC.get(p.code) })),
  };
}
/** The public catalog: shown and active rows only, in display order (services carry their flags, as PYS sends them). */
function publicCatalog() {
  const on = (type) => (x) => {
    const d = displayState[type].get(x.code);
    return d.isPublic && d.isActive;
  };
  return {
    ...catalog,
    services: catalog.services.filter(on('SERVICE')).sort(byOrder('SERVICE')).map((s) => ({ ...s, ...displayState.SERVICE.get(s.code) })),
    amcPlans: catalog.amcPlans.filter(on('AMC')).sort(byOrder('AMC')),
  };
}

// ---------------------------------------------------------------- prices (GET /prices, PATCH /prices/services|amc/:code)
// Like PYS's price editor: the same fixture catalog, changed in memory, so the public pages show a new price too. Rows carry
// an updatedAt string that must come back exactly as sent (else 409 PRICE_CHANGED). Rules as PYS: money 0.01..10,000,000 with
// at most 2 decimals; GST 0/5/12/18/28 for services (40 also for AMC plans); names 2..120 (services) or 2..150 (plans).
const priceStamp = new Map();
const stampOf = (type, code) => priceStamp.get(`${type}:${code}`) ?? '2026-12-01T09:00:00.000000+00:00';
const money2 = (n) => Math.round(n * 100) / 100;
const breakup = (base, gst) => ({ base, gstRatePercent: gst, gst: money2((base * gst) / 100), total: money2(base + (base * gst) / 100) });
const SERVICE_GSTS = [0, 5, 12, 18, 28];
const PLAN_GSTS = [0, 5, 12, 18, 28, 40];
const RATE_KEYS = ['splitSmall', 'splitLarge', 'windowSmall', 'windowLarge', 'flat'];
const validMoney = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0.01 && v <= 10_000_000 && Math.abs(v * 100 - Math.round(v * 100)) < 1e-6;

function pricesView() {
  const gstOfPlan = (p) => RATE_KEYS.map((k) => p.rates[k]).find(Boolean)?.gstRatePercent ?? 0;
  return {
    services: [...catalog.services].sort(byOrder('SERVICE')).map((s) => ({
      code: s.code,
      name: s.name,
      category: s.category,
      pricingModel: s.pricingModel,
      basePrice: s.price?.base ?? null,
      gstRatePercent: s.price?.gstRatePercent ?? 18,
      total: s.price?.total ?? null,
      isPublic: s.isPublic !== false,
      isActive: s.isActive !== false,
      updatedAt: stampOf('services', s.code),
    })),
    amcPlans: [...catalog.amcPlans].sort(byOrder('AMC')).map((p) => ({
      code: p.code,
      planCode: p.planCode,
      name: p.name,
      category: p.category,
      pricingModel: p.pricingModel,
      rates: Object.fromEntries(RATE_KEYS.map((k) => [k, p.rates[k]?.base ?? null])),
      gstRatePercent: p.gstRatePercent ?? gstOfPlan(p),
      isPublic: p.isPublic !== false,
      isActive: p.isActive !== false,
      updatedAt: stampOf('amc', p.code),
    })),
  };
}

function pricesRoute(path, method, rawBody, actor) {
  if (method === 'GET' && path === '/prices') return { data: pricesView() };
  const m = /^\/prices\/(services|amc)\/([A-Za-z0-9-]{1,60})$/.exec(path);
  if (!m || method !== 'PATCH') return null;
  if (!actor.roles.includes('ESS_ADMIN')) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can do this.' };
  const [, kind, code] = m;
  const row = (kind === 'services' ? catalog.services : catalog.amcPlans).find((x) => x.code === code);
  if (!row) return { status: 404, code: 'NOT_FOUND', message: 'Not found' };
  let body;
  try {
    body = JSON.parse(rawBody || '{}');
  } catch {
    return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
  }
  const details = [];
  const issue = (field, message, code2 = 'invalid_value') => details.push({ field, message, code: code2 });
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(body)) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: [{ field: '', message: 'Invalid input: expected object', code: 'invalid_type' }] };
  const allowed = kind === 'services' ? ['expectedUpdatedAt', 'name', 'basePrice', 'gstRatePercent'] : ['expectedUpdatedAt', 'name', 'rates', 'gstRatePercent'];
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) issue('', `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys');
  if (typeof body.expectedUpdatedAt !== 'string' || !body.expectedUpdatedAt) issue('expectedUpdatedAt', 'Invalid input: expected string', 'invalid_type');
  const nameMax = kind === 'services' ? 120 : 150;
  if (body.name !== undefined && (typeof body.name !== 'string' || body.name.trim().length < 2 || body.name.trim().length > nameMax)) issue('name', `Expected 2 to ${nameMax} characters`, 'too_small');
  if (body.gstRatePercent !== undefined && !(kind === 'services' ? SERVICE_GSTS : PLAN_GSTS).includes(body.gstRatePercent)) issue('gstRatePercent', 'Invalid GST rate', 'invalid_value');
  if (kind === 'services') {
    if (body.basePrice !== undefined && body.basePrice !== null && !validMoney(body.basePrice)) issue('basePrice', 'Invalid amount', 'invalid_type');
    if (row.pricingModel === 'QUOTE_AFTER_DIAGNOSIS' && body.basePrice != null) issue('basePrice', 'This service is priced after inspection', 'invalid_value');
    if (row.pricingModel !== 'QUOTE_AFTER_DIAGNOSIS' && body.basePrice === null) issue('basePrice', 'This service needs a price', 'invalid_value');
  } else if (body.rates !== undefined) {
    if (!isObj(body.rates)) issue('rates', 'Invalid input: expected object', 'invalid_type');
    else {
      for (const [k, v] of Object.entries(body.rates)) {
        if (!RATE_KEYS.includes(k)) issue(`rates.${k}`, 'Unrecognized key', 'unrecognized_keys');
        else if (v !== null && !validMoney(v)) issue(`rates.${k}`, 'Invalid amount', 'invalid_type');
      }
      const next = { ...Object.fromEntries(RATE_KEYS.map((k) => [k, row.rates[k]?.base ?? null])), ...body.rates };
      if (row.pricingModel === 'FLAT_PER_UNIT' && next.flat == null) issue('rates.flat', 'A flat plan needs its price', 'invalid_value');
      if (row.pricingModel === 'TIERED_TONNAGE' && ['splitSmall', 'splitLarge', 'windowSmall', 'windowLarge'].every((k) => next[k] == null)) issue('rates', 'Keep at least one rate', 'invalid_value');
    }
  }
  if (details.length) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details };
  if (body.expectedUpdatedAt !== stampOf(kind, code)) return { status: 409, code: 'PRICE_CHANGED', message: 'This price was changed by someone else.' };
  if (body.name !== undefined) row.name = body.name.trim();
  if (kind === 'services') {
    const gst = body.gstRatePercent ?? row.price?.gstRatePercent ?? 18;
    const base = body.basePrice !== undefined ? body.basePrice : (row.price?.base ?? null);
    row.price = row.pricingModel === 'QUOTE_AFTER_DIAGNOSIS' || base === null ? row.price : breakup(base, gst);
    if (row.pricingModel === 'QUOTE_AFTER_DIAGNOSIS' && row.price) row.price = { ...row.price, gstRatePercent: gst };
  } else {
    const current = pricesView().amcPlans.find((p) => p.code === code);
    const gst = body.gstRatePercent ?? current.gstRatePercent;
    const bases = { ...current.rates, ...(body.rates ?? {}) };
    row.gstRatePercent = gst;
    for (const k of RATE_KEYS) row.rates[k] = bases[k] == null ? null : breakup(bases[k], gst);
  }
  priceStamp.set(`${kind}:${code}`, new Date().toISOString().replace('Z', '000+00:00'));
  return { data: pricesView()[kind === 'services' ? 'services' : 'amcPlans'].find((x) => x.code === code) };
}

/**
 * PATCH /catalog-display, like the route's requireEssRole('ESS_ADMIN') (403 first) then
 * validate({ body: catalogDisplayPatchSchema }) (strict; 422 details as "items.N.field") and
 * essAdminService updateCatalogDisplay: rows are changed one by one, an unknown code is 404 (the
 * rows before it stay changed, like PYS); AMC rows match the public or the plan code.
 */
function displayWrite(rawBody, actor) {
  if (!actor.roles.includes('ESS_ADMIN')) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can do this.' };
  let body;
  try {
    body = JSON.parse(rawBody || '{}');
  } catch {
    return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
  }
  const details = [];
  const issue = (field, message, code) => details.push({ field, message, code });
  const isObj = (v) => v && typeof v === 'object' && !Array.isArray(v);
  if (!isObj(body)) issue('', 'Invalid input: expected object', 'invalid_type');
  else {
    const extra = Object.keys(body).filter((k) => k !== 'items');
    if (extra.length) issue('', `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys');
    if (!Array.isArray(body.items)) issue('items', 'Invalid input: expected array', 'invalid_type');
    else if (body.items.length < 1) issue('items', 'Too small: expected array to have >=1 items', 'too_small');
    else if (body.items.length > 200) issue('items', 'Too big: expected array to have <=200 items', 'too_big');
    else
      body.items.forEach((it, i) => {
        const f = (k) => `items.${i}${k ? `.${k}` : ''}`;
        if (!isObj(it)) return issue(f(), 'Invalid input: expected object', 'invalid_type');
        const extraKeys = Object.keys(it).filter((k) => !['type', 'code', 'isPublic', 'displayOrder'].includes(k));
        if (extraKeys.length) issue(f(), `Unrecognized key(s) in object: ${extraKeys.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys');
        if (it.type !== 'SERVICE' && it.type !== 'AMC') issue(f('type'), 'Invalid option: expected one of "SERVICE"|"AMC"', 'invalid_value');
        if (typeof it.code !== 'string' || !/^[A-Za-z0-9-]{1,60}$/.test(it.code.trim())) issue(f('code'), 'Invalid code', 'invalid_format');
        if (it.isPublic !== undefined && typeof it.isPublic !== 'boolean') issue(f('isPublic'), 'Invalid input: expected boolean', 'invalid_type');
        if (it.displayOrder !== undefined && !(Number.isInteger(it.displayOrder) && it.displayOrder >= 0 && it.displayOrder <= 100_000)) {
          issue(f('displayOrder'), 'Invalid input: expected int between 0 and 100000', 'invalid_type');
        }
      });
  }
  if (details.length) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details };
  for (const it of body.items) {
    const code = it.code.trim();
    if (it.isPublic === undefined && it.displayOrder === undefined) continue;
    const key = it.type === 'SERVICE' ? code : catalog.amcPlans.find((p) => p.code === code || p.planCode === code)?.code;
    const row = key && displayState[it.type].get(key);
    if (!row) return { status: 404, code: 'NOT_FOUND', message: `${it.type === 'SERVICE' ? 'Service' : 'AMC plan'} ${code} not found` };
    if (it.isPublic !== undefined) row.isPublic = it.isPublic;
    if (it.displayOrder !== undefined) row.displayOrder = it.displayOrder;
  }
  return { data: catalogDisplay() };
}

// ---------------------------------------------------------------- pincodes (in memory)
// Kept like PYS's service_areas, so the admin "Pincodes" screen, the public pincode check
// (longest matching prefix wins; a prefix not covered says no) and the contact page's list agree.
const serviceAreas = new Map([['400', { pincodePrefix: '400', label: 'Mumbai, Thane & Navi Mumbai', isActive: true, notes: null, updatedAt: '2026-11-19T00:00:00Z' }]]);
const PREFIX_RE = /^[1-9][0-9]{1,5}$/;
const listAreas = () => [...serviceAreas.values()].sort((a, b) => a.pincodePrefix.localeCompare(b.pincodePrefix)).map((a) => ({ ...a }));
/** essSite.service checkServiceability. */
function serviceability(pincode) {
  const match = [...serviceAreas.values()].filter((a) => pincode.startsWith(a.pincodePrefix)).sort((a, b) => b.pincodePrefix.length - a.pincodePrefix.length)[0];
  return { pincode, serviceable: Boolean(match?.isActive), area: match?.isActive ? match.label : null };
}

/**
 * PUT /service-areas (serviceAreaSchema, strict) and DELETE /service-areas/:prefix
 * (prefixParamSchema), ESS Admin only (403 before the checks, like the routes). Both answer
 * { areas } (the whole list); removing a prefix that is not there is 404.
 */
function areaWrite(path, method, rawBody, actor) {
  const m = /^\/service-areas\/([^/]+)$/.exec(path);
  if (!((path === '/service-areas' && method === 'PUT') || (m && method === 'DELETE'))) return null;
  if (!actor.roles.includes('ESS_ADMIN')) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can do this.' };
  if (m) {
    const prefix = decodeURIComponent(m[1]);
    if (!PREFIX_RE.test(prefix)) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: [{ field: 'prefix', message: 'Invalid string: must match pattern /^[1-9][0-9]{1,5}$/', code: 'invalid_format' }] };
    if (!serviceAreas.delete(prefix)) return { status: 404, code: 'NOT_FOUND', message: 'Service area not found' };
    return { data: { areas: listAreas() } };
  }
  let body;
  try {
    body = JSON.parse(rawBody || '{}');
  } catch {
    return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
  }
  const details = [];
  const issue = (field, message, code) => details.push({ field, message, code });
  if (!body || typeof body !== 'object' || Array.isArray(body)) issue('', 'Invalid input: expected object', 'invalid_type');
  else {
    const extra = Object.keys(body).filter((k) => !['pincodePrefix', 'label', 'isActive', 'notes'].includes(k));
    if (extra.length) issue('', `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys');
    if (typeof body.pincodePrefix !== 'string' || !PREFIX_RE.test(body.pincodePrefix.trim())) issue('pincodePrefix', 'Use 2–6 digits of the pincode', 'invalid_format');
    const label = typeof body.label === 'string' ? body.label.trim() : null;
    if (label === null) issue('label', 'Invalid input: expected string', 'invalid_type');
    else if (label.length < 2) issue('label', 'Too small: expected string to have >=2 characters', 'too_small');
    else if (label.length > 120) issue('label', 'Too big: expected string to have <=120 characters', 'too_big');
    if (body.isActive !== undefined && typeof body.isActive !== 'boolean') issue('isActive', 'Invalid input: expected boolean', 'invalid_type');
    if (body.notes != null && (typeof body.notes !== 'string' || body.notes.trim().length > 300)) issue('notes', 'Too big: expected string to have <=300 characters', 'too_big');
  }
  if (details.length) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details };
  const prefix = body.pincodePrefix.trim();
  const notes = typeof body.notes === 'string' && body.notes.trim() ? body.notes.trim() : null;
  serviceAreas.set(prefix, { pincodePrefix: prefix, label: body.label.trim(), isActive: body.isActive !== false, notes, updatedAt: new Date().toISOString() });
  return { data: { areas: listAreas() } };
}

// ---------------------------------------------------------------- users & roles (in memory)
// Kept like PYS's profiles + app_role_grants, seeded with the two test sign-ins' roles. (The test
// tokens keep their fixed roles: removing "Test Staff" here does not sign that token out.)
const profiles = new Map([
  ['test-admin@example.com', { id: 'dev-admin', name: 'Test Admin', email: 'test-admin@example.com' }],
  ['test-staff@example.com', { id: 'dev-staff', name: 'Test Staff', email: 'test-staff@example.com' }],
]);
const grants = [
  { grantId: '7c9e6679-7425-40de-944b-e07fc1f90ae7', role: 'ESS_ADMIN', grantedAt: '2026-11-19T00:00:00Z', profileId: 'dev-admin', revoked: false },
  { grantId: '16fd2706-8baf-433b-82eb-8c7fada847da', role: 'ESS_STAFF', grantedAt: '2026-11-19T00:00:00Z', profileId: 'dev-staff', revoked: false },
];
// zod's uuid() and email() checks, as PYS's grantIdParamSchema and roleGrantSchema use them.
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const EMAIL_RE = /^(?!\.)(?!.*\.\.)([A-Za-z0-9_'+\-.]*)[A-Za-z0-9_+-]@([A-Za-z0-9][A-Za-z0-9-]*\.)+[A-Za-z]{2,}$/;
/** Test value: like an account PYS's sign-in knows but that has no profile (PYS answers 409). */
const NO_PROFILE_EMAIL = 'no-profile@example.com';

/** essAdminService listUsers: active grants, oldest first. */
function listUsers() {
  const byId = new Map([...profiles.values()].map((p) => [p.id, p]));
  return grants
    .filter((g) => !g.revoked)
    .sort((a, b) => a.grantedAt.localeCompare(b.grantedAt))
    .map((g) => {
      const p = byId.get(g.profileId);
      return { grantId: g.grantId, role: g.role, grantedAt: g.grantedAt, profileId: g.profileId, name: p?.name ?? null, email: p?.email ?? null };
    });
}

/**
 * GET /users, POST /users (roleGrantSchema, strict; 201 { users, temporaryPassword }, the password
 * only when the account is new) and DELETE /users/:id (grantIdParamSchema; 404 when gone; 400 for
 * an ESS Admin removing their own ESS Admin role), ESS Admin only (403 first, like the routes).
 */
function usersRoute(path, method, rawBody, actor) {
  const m = /^\/users\/([^/]+)$/.exec(path);
  if (!((path === '/users' && (method === 'GET' || method === 'POST')) || (m && method === 'DELETE'))) return null;
  if (!actor.roles.includes('ESS_ADMIN')) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can do this.' };
  if (method === 'GET') return { data: { users: listUsers() } };
  if (m) {
    const id = decodeURIComponent(m[1]);
    if (!UUID_RE.test(id)) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: [{ field: 'id', message: 'Invalid UUID', code: 'invalid_format' }] };
    const grant = grants.find((g) => g.grantId === id && !g.revoked);
    if (!grant) return { status: 404, code: 'NOT_FOUND', message: 'Role not found' };
    if (grant.profileId === actor.profileId && grant.role === 'ESS_ADMIN' && !actor.isPysAdmin) {
      return { status: 400, code: 'BAD_REQUEST', message: 'You cannot remove your own ESS Admin role. Ask another ESS Admin.' };
    }
    grant.revoked = true;
    return { data: { users: listUsers() } };
  }
  let body;
  try {
    body = JSON.parse(rawBody || '{}');
  } catch {
    return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
  }
  const details = [];
  const issue = (field, message, code) => details.push({ field, message, code });
  let email = '';
  let fullName;
  if (!body || typeof body !== 'object' || Array.isArray(body)) issue('', 'Invalid input: expected object', 'invalid_type');
  else {
    const extra = Object.keys(body).filter((k) => !['email', 'fullName', 'role'].includes(k));
    if (extra.length) issue('', `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys');
    if (typeof body.email !== 'string') issue('email', 'Invalid input: expected string', 'invalid_type');
    else {
      email = body.email.trim().toLowerCase();
      if (!EMAIL_RE.test(email)) issue('email', 'Invalid email address', 'invalid_format');
      else if (email.length > 254) issue('email', 'Too big: expected string to have <=254 characters', 'too_big');
    }
    const name = typeof body.fullName === 'string' && body.fullName.trim() === '' ? undefined : body.fullName;
    if (name !== undefined) {
      if (typeof name !== 'string') issue('fullName', 'Invalid input: expected string', 'invalid_type');
      else if (name.trim().length > 120) issue('fullName', 'Too big: expected string to have <=120 characters', 'too_big');
      else fullName = name.trim();
    }
    if (!['ESS_ADMIN', 'ESS_STAFF'].includes(body.role)) issue('role', 'Invalid option: expected one of "ESS_ADMIN"|"ESS_STAFF"', 'invalid_value');
  }
  if (details.length) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details };

  let temporaryPassword = null;
  let profile = profiles.get(email);
  if (!profile) {
    if (email === NO_PROFILE_EMAIL) return { status: 409, code: 'CONFLICT', message: 'An account with this email exists but has no profile. Ask PYS Admin to fix it.' };
    // Like PYS: a random one-time password, sent back in this answer only.
    temporaryPassword = `${randomBytes(9).toString('base64url')}-${randomBytes(2).toString('hex')}`;
    profile = { id: randomUUID(), name: fullName ?? email.split('@')[0], email };
    profiles.set(email, profile);
  }
  if (grants.some((g) => !g.revoked && g.profileId === profile.id && g.role === body.role)) {
    return { status: 409, code: 'CONFLICT', message: 'This person already has that role.' };
  }
  grants.push({ grantId: randomUUID(), role: body.role, grantedAt: new Date().toISOString(), profileId: profile.id, revoked: false });
  return { status: 201, data: { users: listUsers(), temporaryPassword } };
}

// ---------------------------------------------------------------- sellers (in memory)
// ESS (first party, ACTIVE) and one PENDING_REVIEW seller. A small stand-in for sellers.service:
// roles (staff edit while PENDING_REVIEW; verification and status are admin only), the status
// transitions, what is missing before ACTIVE (422, one issue per name), DUPLICATE_GSTIN unless
// confirmDuplicateGstin, and the first-party ESS seller's status never changing (409).
const SELLER_TRANSITIONS = { PENDING_REVIEW: ['ACTIVE', 'REJECTED'], ACTIVE: ['SUSPENDED'], SUSPENDED: ['ACTIVE'], REJECTED: ['PENDING_REVIEW'] };
const SELLER_LABELS = {
  legalName: 'Legal name is required',
  address: 'Address is required',
  phone: 'Phone is required',
  email: 'Email is required',
  gstin: 'A valid GSTIN (format and state code) is required',
  grievanceOfficerName: 'Grievance officer name is required',
  grievanceContact: 'Grievance officer phone or email is required',
  returnPolicy: 'Return policy is required',
  agreementAcceptedOn: 'Agreement date is required (and cannot be in the future)',
  verification: 'Record the verification before activating',
};
const SELLER_TEXT = ['legalName', 'tradeName', 'gstin', 'address', 'phone', 'email', 'grievanceOfficerName', 'grievanceOfficerEmail', 'grievanceOfficerPhone', 'returnPolicy', 'agreementAcceptedOn'];
const sellerRows = [
  {
    id: ESS_SELLER_ID,
    code: 'ESS',
    legalName: 'Extreme Sales Service',
    tradeName: null,
    gstin: '27AAPFU0939F1ZV',
    address: 'Pune, Maharashtra',
    phone: '+91 98765 43210',
    email: 'hello@ess.example',
    grievanceOfficerName: 'ESS Support',
    grievanceOfficerEmail: 'grievance@ess.example',
    grievanceOfficerPhone: null,
    returnPolicy: '7 days, unused, in original packing.',
    agreementAcceptedOn: '2026-11-01',
    isFirstParty: true,
    status: 'ACTIVE',
    statusReason: null,
    verification: null,
    verifiedAt: null,
    verifiedBy: null,
    reverifyDueOn: null,
  },
  {
    id: '5b9b0f0e-1d1b-4c8e-9d3a-0a6c1f6f7e11',
    code: 'ACME',
    legalName: 'Acme Traders Private Limited',
    tradeName: 'Acme Traders',
    gstin: '27AAPFU0939F2ZU',
    address: '12 Market Road, Pune',
    phone: null,
    email: 'hello@acme.example',
    grievanceOfficerName: null,
    grievanceOfficerEmail: null,
    grievanceOfficerPhone: null,
    returnPolicy: null,
    agreementAcceptedOn: null,
    isFirstParty: false,
    status: 'PENDING_REVIEW',
    statusReason: null,
    verification: null,
    verifiedAt: null,
    verifiedBy: null,
    reverifyDueOn: null,
  },
  {
    id: COOLCO_ID,
    code: 'COOLCO',
    legalName: 'CoolCo Appliances Private Limited',
    tradeName: 'CoolCo',
    gstin: '27AAPFU0939F3ZT',
    address: '4 Industrial Estate, Thane',
    phone: '+91 98200 11122',
    email: 'orders@coolco.example',
    grievanceOfficerName: 'CoolCo Support',
    grievanceOfficerEmail: 'grievance@coolco.example',
    grievanceOfficerPhone: null,
    returnPolicy: '7 days, unused, in original packing.',
    agreementAcceptedOn: '2026-11-10',
    isFirstParty: false,
    status: 'ACTIVE',
    statusReason: null,
    verification: { checkedOn: '2026-11-12', portalStatus: 'ACTIVE', legalNameSeen: 'CoolCo Appliances Private Limited', phoneConfirmedVia: 'Call back', note: null },
    verifiedAt: '2026-11-12T10:00:00.000Z',
    verifiedBy: 'Test Admin',
    reverifyDueOn: '2027-11-12',
  },
  {
    id: FROSTY_ID,
    code: 'FROSTY',
    legalName: 'Frosty Cooling Solutions LLP',
    tradeName: 'Frosty Cooling',
    gstin: '27AAPFU0939F4ZS',
    address: '21 Station Road, Vashi, Navi Mumbai',
    phone: '+91 98330 55566',
    email: 'hello@frosty.example',
    grievanceOfficerName: 'Frosty Support',
    grievanceOfficerEmail: 'grievance@frosty.example',
    grievanceOfficerPhone: null,
    returnPolicy: '7 days, unused, in original packing.',
    agreementAcceptedOn: '2026-11-05',
    isFirstParty: false,
    status: 'SUSPENDED',
    statusReason: 'Slow to answer customers',
    verification: { checkedOn: '2026-11-06', portalStatus: 'ACTIVE', legalNameSeen: 'Frosty Cooling Solutions LLP', phoneConfirmedVia: 'Call back', note: null },
    verifiedAt: '2026-11-06T10:00:00.000Z',
    verifiedBy: 'Test Admin',
    reverifyDueOn: '2027-11-06',
  },
];
const todayIso = () => new Date().toISOString().slice(0, 10);
function sellerMissing(r) {
  const m = [];
  for (const f of ['legalName', 'address', 'phone', 'email', 'gstin', 'grievanceOfficerName', 'returnPolicy', 'agreementAcceptedOn']) if (!r[f]) m.push(f);
  if (!r.grievanceOfficerEmail && !r.grievanceOfficerPhone) m.push('grievanceContact');
  if (!r.verification) m.push('verification');
  return m;
}
function sellerView(r) {
  return {
    id: r.id,
    code: r.code,
    name: r.tradeName || r.legalName,
    tradeName: r.tradeName,
    legalName: r.legalName,
    gstin: r.gstin,
    address: r.address,
    phone: r.phone,
    email: r.email,
    grievanceOfficer: { name: r.grievanceOfficerName, email: r.grievanceOfficerEmail, phone: r.grievanceOfficerPhone },
    returnPolicy: r.returnPolicy,
    isFirstParty: r.isFirstParty,
    status: r.status,
    statusReason: r.statusReason,
    verifiedAt: r.verifiedAt,
    verifiedBy: r.verifiedBy,
    verification: r.verification,
    reverifyDueOn: r.reverifyDueOn,
    reverifyOverdue: Boolean(r.reverifyDueOn && r.reverifyDueOn < todayIso()),
    agreementAcceptedOn: r.agreementAcceptedOn,
    missingForActivation: sellerMissing(r),
    createdFromIntakeId: null,
    productCounts: { live: r.isFirstParty ? productList.filter((p) => p.isPublished !== false).length : 0, pending: 0 },
  };
}
const issues = (list) => ({ status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: list.map(([field, message, code = 'custom']) => ({ field, message, code })) });

/**
 * Like PYS GET/POST /sellers/from-request/:intakeId (ESS Admin only): the same checks in the same order (uuid → 404 →
 * not a dealer request → status not PENDING_REVIEW/APPROVED → already converted); GET returns only the contact and the
 * typed message; POST creates a PENDING_REVIEW seller like POST /sellers and records which request it came from.
 */
function sellerFromRequestRoute(path, method, rawBody, actor) {
  const m = /^\/sellers\/from-request\/([^/]+)$/.exec(path);
  if (!m || (method !== 'GET' && method !== 'POST')) return null;
  if (!actor.roles.includes('ESS_ADMIN')) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can add a seller from a request.' };
  const intakeId = decodeURIComponent(m[1]);
  if (!UUID_RE.test(intakeId)) return issues([['intakeId', 'Invalid UUID', 'invalid_format']]);
  const it = intakes.find((x) => x.id === intakeId);
  if (!it) return { status: 404, code: 'NOT_FOUND', message: 'Request not found' };
  if (it.kind !== 'SELLER_INTEREST') return { status: 409, code: 'CONFLICT', message: 'Only a dealer request can become a seller' };
  if (!['PENDING_REVIEW', 'APPROVED'].includes(it.status)) return { status: 409, code: 'CONFLICT', message: 'This request can no longer become a seller' };
  if (sellerRows.some((r) => r.createdFromIntakeId === intakeId)) return { status: 409, code: 'INTAKE_ALREADY_CONVERTED', message: 'A seller was already created from this request' };
  if (method === 'GET') {
    return { data: { intakeId: it.id, intakeNumber: it.intakeNumber, status: it.status, contact: { name: it.contact.name, phone: it.contact.phone, email: it.contact.email ?? null }, message: it.request.message ?? null } };
  }
  const created = sellersRoute('/sellers', 'POST', rawBody, actor);
  if (created?.status === 201) sellerRows.find((r) => r.id === created.data.id).createdFromIntakeId = intakeId;
  return created;
}

function sellersRoute(path, method, rawBody, actor) {
  const m = /^\/sellers(?:\/([^/]+)(?:\/(verification|status))?)?$/.exec(path);
  if (!m) return null;
  const [, rawId, sub] = m;
  const admin = actor.roles.includes('ESS_ADMIN');
  const staff = admin || actor.roles.includes('ESS_STAFF');
  if (!staff) return { status: 403, code: 'FORBIDDEN', message: 'No access.' };
  if (!rawId) {
    if (method === 'GET') return { data: { sellers: sellerRows.map(sellerView) } };
    if (method !== 'POST') return null;
  }
  let id = null;
  let row = null;
  if (rawId) {
    id = decodeURIComponent(rawId);
    if (!UUID_RE.test(id)) return issues([['id', 'Invalid UUID', 'invalid_format']]);
    row = sellerRows.find((r) => r.id === id);
    if (!row) return { status: 404, code: 'NOT_FOUND', message: 'Seller not found' };
    if (method === 'GET' && !sub) return { data: sellerView(row) };
  }
  let body = {};
  if (method !== 'GET') {
    try {
      body = JSON.parse(rawBody || '{}');
    } catch {
      return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
    }
  }
  const clean = (v) => (typeof v === 'string' ? (v.trim() === '' ? null : v.trim()) : v);

  if (sub === 'verification' && method === 'POST') {
    if (!admin) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can record a verification.' };
    const bad = [];
    if (body.portalStatus !== 'ACTIVE') bad.push(['portalStatus', 'The GSTIN must show Active on the GST portal']);
    if (typeof body.legalNameSeen !== 'string' || body.legalNameSeen.trim().length < 2) bad.push(['legalNameSeen', 'Enter the legal name seen on the GST portal']);
    if (typeof body.phoneConfirmedVia !== 'string' || body.phoneConfirmedVia.trim().length < 2) bad.push(['phoneConfirmedVia', 'Say how the phone number was confirmed']);
    if (bad.length) return issues(bad);
    const checkedOn = body.checkedOn || todayIso();
    row.verification = { checkedOn, portalStatus: 'ACTIVE', legalNameSeen: body.legalNameSeen.trim(), phoneConfirmedVia: body.phoneConfirmedVia.trim(), note: clean(body.note) ?? null };
    row.verifiedAt = new Date().toISOString();
    row.verifiedBy = actor.name;
    row.reverifyDueOn = new Date(Date.parse(`${checkedOn}T00:00:00Z`) + 365 * 86400000).toISOString().slice(0, 10);
    return { data: sellerView(row) };
  }

  if (sub === 'status' && method === 'POST') {
    if (!admin) return { status: 403, code: 'FORBIDDEN', message: "Only an ESS Admin can change a seller's status." };
    if (row.isFirstParty) return { status: 409, code: 'CONFLICT', message: 'ESS is the first-party seller; its status cannot be changed.' };
    if (!SELLER_TRANSITIONS[row.status]?.includes(body.to)) return { status: 409, code: 'CONFLICT', message: `A seller cannot go from ${row.status} to ${body.to}.` };
    const reason = clean(body.reason) ?? null;
    if ((body.to === 'REJECTED' || body.to === 'SUSPENDED') && !reason) return issues([['reason', 'A reason is required to reject or suspend a seller']]);
    if (body.to === 'ACTIVE') {
      const missing = sellerMissing(row);
      if (missing.length) return issues(missing.map((f) => [f, SELLER_LABELS[f]]));
    }
    const from = row.status;
    row.status = body.to;
    row.statusReason = reason;
    sellerStatusChanged(row, from, actor);
    return { data: sellerView(row) };
  }

  if ((!row && method === 'POST') || (row && !sub && method === 'PATCH')) {
    if (row && row.status !== 'PENDING_REVIEW' && !admin) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can edit a seller that is not pending review.' };
    const extra = Object.keys(body).filter((k) => ![...SELLER_TEXT, 'confirmDuplicateGstin', ...(row ? [] : ['sellerCode'])].includes(k));
    if (extra.length) return issues([['', `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys']]);
    const bad = [];
    const code = !row ? String(body.sellerCode ?? '').trim().toUpperCase() : null;
    if (!row && !/^[A-Z0-9][A-Z0-9-]{1,30}$/.test(code)) bad.push(['sellerCode', '2 to 31 capital letters, digits or dashes']);
    if (!row || body.legalName !== undefined) if (typeof body.legalName !== 'string' || body.legalName.trim().length < 2) bad.push(['legalName', 'Too small: expected string to have >=2 characters']);
    if (body.gstin !== undefined && clean(body.gstin) !== null && !/^[0-9]{2}[A-Z0-9]{13}$/.test(String(body.gstin).trim().toUpperCase())) bad.push(['gstin', 'Enter a valid 15-character GSTIN with a real state code']);
    if (body.agreementAcceptedOn && String(body.agreementAcceptedOn) > todayIso()) bad.push(['agreementAcceptedOn', 'The agreement date cannot be in the future']);
    if (bad.length) return issues(bad);
    if (!row && sellerRows.some((r) => r.code === code)) return { status: 409, code: 'DUPLICATE_SELLER_CODE', message: 'A seller with this code already exists' };
    const gstin = body.gstin === undefined ? undefined : clean(body.gstin)?.toUpperCase() ?? null;
    if (gstin && gstin !== row?.gstin && body.confirmDuplicateGstin !== true) {
      const others = sellerRows.filter((r) => r.gstin === gstin && r.id !== row?.id);
      if (others.length) return { status: 409, code: 'DUPLICATE_GSTIN', message: 'Another seller already has this GSTIN. Confirm to save it anyway.', details: { sellerCodes: others.map((r) => r.code) } };
    }
    const target = row ?? { id: randomUUID(), code, isFirstParty: false, status: 'PENDING_REVIEW', statusReason: null, verification: null, verifiedAt: null, verifiedBy: null, reverifyDueOn: null };
    for (const f of SELLER_TEXT) {
      if (body[f] === undefined) continue;
      const v = f === 'gstin' ? gstin : clean(body[f]);
      if (row && !row.isFirstParty && ['legalName', 'gstin', 'address'].includes(f) && (row[f] ?? null) !== (v ?? null) && row.verification) {
        row.verification = null;
        row.verifiedAt = null;
        row.verifiedBy = null;
        row.reverifyDueOn = row.status === 'ACTIVE' ? todayIso() : null;
      }
      target[f] = v ?? null;
    }
    target.tradeName ??= null;
    for (const f of SELLER_TEXT) target[f] ??= null;
    if (!row) sellerRows.push(target);
    return { status: row ? 200 : 201, data: sellerView(target) };
  }
  return null;
}

// ---------------------------------------------------------------- seller area (/ess/seller/*)  S14 R2.1
// Dev only. Tokens: dev-seller-token (OWNER of an ACTIVE seller), dev-seller-first (must still choose a first password),
// dev-seller-expired (first-access window over), dev-seller-suspended (SUSPENDED seller). Set MOCK_SELLER_PORTAL=off to
// get PYS's 503 SELLER_PORTAL_DISABLED. A password change here is not stored (the mock only checks the rules).
const SELLER_ACTORS = {
  'dev-seller-token': { profileId: 'dev-seller-owner', name: 'Test Owner', email: 'owner@example.com', role: 'OWNER', seller: { id: COOLCO_ID, code: 'COOLCO', name: 'CoolCo Appliances', status: 'ACTIVE' }, mustChangePassword: false },
  'dev-seller-first': { profileId: 'dev-seller-member', name: 'Test Member', email: 'member@example.com', role: 'MEMBER', seller: { id: COOLCO_ID, code: 'COOLCO', name: 'CoolCo Appliances', status: 'ACTIVE' }, mustChangePassword: true },
  'dev-seller-expired': { name: 'Test Member', email: 'late@example.com', role: 'MEMBER', seller: { id: COOLCO_ID, code: 'COOLCO', name: 'CoolCo Appliances', status: 'ACTIVE' }, mustChangePassword: true, expired: true },
  'dev-seller-suspended': { profileId: 'dev-seller-frosty', name: 'Test Owner', email: 'frosty@example.com', role: 'OWNER', seller: { id: FROSTY_ID, code: 'FROSTY', name: 'Frosty Cool', status: 'SUSPENDED' }, mustChangePassword: false },
  'dev-seller-pending': { profileId: 'dev-seller-owner', name: 'Test Owner', email: 'waiting@example.com', role: 'OWNER', seller: { id: COOLCO_ID, code: 'COOLCO', name: 'CoolCo Appliances', status: 'PENDING_REVIEW' }, mustChangePassword: false },
};

// ---------------------------------------------------------------- seller messages, activity, company (/ess/seller/*)  S14 R2.4
// Like PYS sellerNotifications / sellerActivity / sellerChangeRequests services: the seller is the session's; a seller that
// is not ACTIVE may read but every POST is 403; only the OWNER may ask for a change. Messages and activity rows are seeded;
// new ones come from a status change in the admin area, a change request, ESS Admin's decision on it and a removed customer.
const sellerMessages = [];
const sellerActivity = [];
const changeRequests = [];
const addMessage = (sellerId, kind, extra = {}) =>
  sellerMessages.push({ id: randomUUID(), sellerId, kind, subject: null, note: null, revisionId: null, at: new Date().toISOString(), read: false, ...extra });
const addActivity = (sellerId, action, extra = {}) =>
  sellerActivity.push({ id: randomUUID(), sellerId, action, actorKind: 'ESS_STAFF', actorProfileId: 'dev-admin', actorName: null, subject: null, detail: null, at: new Date().toISOString(), ...extra });

/** Suspending (or reactivating) a seller in the admin area also changes that seller's signed-in session, as on PYS. */
function sellerStatusChanged(row, from, staff) {
  for (const a of Object.values(SELLER_ACTORS)) if (a.seller.id === row.id && a.seller.status === from) a.seller.status = row.status;
  addActivity(row.id, 'ESS_SELLER_STATUS_CHANGED', { actorProfileId: staff.profileId, detail: row.status });
  if (row.isFirstParty) return;
  if (from === 'ACTIVE' && row.status === 'SUSPENDED') addMessage(row.id, 'SELLER_SUSPENDED');
  if (from === 'SUSPENDED' && row.status === 'ACTIVE') addMessage(row.id, 'SELLER_REACTIVATED');
}

{
  const listingRev = 'a1c2e3f4-0b1d-4e2f-8a3b-4c5d6e7f8091';
  const live = 'CoolCo 1.5 Ton 3 Star Split AC';
  addMessage(COOLCO_ID, 'LISTING_APPROVED', { subject: live, revisionId: listingRev, at: ago(190), read: true });
  addMessage(COOLCO_ID, 'LISTING_REJECTED', { subject: live, note: 'The photo is blurred. Upload a clear one.', revisionId: listingRev, at: ago(50) });
  addMessage(COOLCO_ID, 'ENQUIRY_ASSIGNED', { subject: 'WEB-2026-DEV046', at: ago(30) });
  addMessage(COOLCO_ID, 'ENQUIRY_OVERDUE', { subject: 'WEB-2026-DEV042', at: ago(5) });
  addMessage(FROSTY_ID, 'SELLER_SUSPENDED', { at: ago(48) });
  addActivity(COOLCO_ID, 'ESS_LISTING_APPROVED', { subject: live, at: ago(190) });
  addActivity(COOLCO_ID, 'ESS_PRODUCT_STOCK_SET', { actorKind: 'SELLER', actorProfileId: 'dev-seller-member', actorName: 'Test Member', subject: live, detail: '6', at: ago(70) });
  addActivity(COOLCO_ID, 'ESS_ENQUIRY_HANDED_OVER', { subject: 'WEB-2026-DEV043', at: ago(40) });
  addActivity(COOLCO_ID, 'ESS_ENQUIRY_QUOTED', { actorKind: 'SELLER', actorProfileId: 'dev-seller-owner', actorName: 'Test Owner', subject: 'WEB-2026-DEV043', detail: '41500', at: ago(20) });
  addActivity(FROSTY_ID, 'ESS_SELLER_STATUS_CHANGED', { detail: 'SUSPENDED', at: ago(48) });
}

// The fields and limits of PYS sellerChangeRequestSchema.
const CHANGE_LIMITS = { legalName: 200, tradeName: 200, gstin: 15, address: 500, phone: 20, email: 254, grievanceOfficerName: 120, grievanceOfficerEmail: 254, grievanceOfficerPhone: 20, returnPolicy: 2000 };
const CHANGE_FIELDS = Object.keys(CHANGE_LIMITS);
const detailOf = (v) => (typeof v === 'string' && v !== '' ? v.replace(/\r\n/g, '\n') : null);
const companyOf = (row) => Object.fromEntries(CHANGE_FIELDS.map((f) => [f, detailOf(row[f])]));
const requestView = ({ id, status, changes, at, decidedAt, reason }) => ({ id, status, changes, at, decidedAt, reason });
const pendingRequest = (sellerId) => changeRequests.find((r) => r.sellerId === sellerId && r.status === 'PENDING');
const pageOf = (list, url) => {
  const page = Number(url.searchParams.get('page') || 1);
  if (!Number.isInteger(page) || page < 1 || page > 10_000) return null;
  return { page, rows: list.slice((page - 1) * 20, page * 20), hasMore: list.length > page * 20 };
};
const newest = (list, sellerId) => list.filter((x) => x.sellerId === sellerId).sort((a, b) => Date.parse(b.at) - Date.parse(a.at) || b.id.localeCompare(a.id));
const notValid = (details, message = 'Request validation failed') => ({ status: 422, code: 'VALIDATION_ERROR', message, details });
const readJson = (rawBody) => {
  try {
    const body = JSON.parse(rawBody || '{}');
    return body && typeof body === 'object' ? body : {};
  } catch {
    return null;
  }
};

function changeRequestWrite(rawBody, actor) {
  const body = readJson(rawBody);
  if (!body) return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
  const changes = body.changes;
  if (Object.keys(body).some((k) => k !== 'changes') || !changes || typeof changes !== 'object') return notValid([{ field: 'changes', message: 'Invalid input', code: 'custom' }]);
  const details = [];
  const asked = {};
  for (const [field, value] of Object.entries(changes)) {
    if (!CHANGE_FIELDS.includes(field)) {
      details.push({ field: 'changes', message: `Unrecognized key: '${field}'`, code: 'unrecognized_keys' });
      continue;
    }
    if (value !== null && typeof value !== 'string') {
      details.push({ field: `changes.${field}`, message: 'Invalid input: expected string', code: 'invalid_type' });
      continue;
    }
    let next = detailOf((value ?? '').trim());
    if (field === 'gstin' && next) next = next.toUpperCase();
    if (field === 'legalName' && (!next || next.length < 2)) details.push({ field: 'changes.legalName', message: 'Too small: expected string to have >=2 characters', code: 'too_small' });
    else if (field === 'gstin' && next && !/^[0-9]{2}[A-Z0-9]{13}$/.test(next)) details.push({ field: 'changes.gstin', message: 'Enter a valid 15-character GSTIN with a real state code', code: 'custom' });
    else if (next && next.length > CHANGE_LIMITS[field]) details.push({ field: `changes.${field}`, message: `Too big: expected string to have <=${CHANGE_LIMITS[field]} characters`, code: 'too_big' });
    asked[field] = next;
  }
  if (!details.length && Object.keys(changes).length === 0) details.push({ field: 'changes', message: 'Change at least one detail.', code: 'custom' });
  if (details.length) return notValid(details);

  const row = sellerRows.find((r) => r.id === actor.seller.id);
  if (pendingRequest(row.id)) return { status: 409, code: 'CONFLICT', message: 'You already have a request waiting for ESS.' };
  const current = companyOf(row);
  const diff = CHANGE_FIELDS.filter((f) => f in asked && asked[f] !== current[f]).map((f) => ({ field: f, from: current[f], to: asked[f] }));
  if (!diff.length) return notValid(undefined, 'Change at least one detail.');
  // Only what this request would newly leave empty.
  const after = { ...row, ...Object.fromEntries(diff.map((c) => [c.field, c.to])) };
  const already = new Set(sellerMissing(row));
  // Like PYS: also a detail that has a value but already counted as missing may not be emptied.
  const emptied = sellerMissing(after).filter((f) => !already.has(f) || (asked[f] === null && current[f] !== null));
  if (emptied.length) {
    return notValid(
      emptied.map((f) => ({ field: `changes.${f === 'grievanceContact' ? 'grievanceOfficerPhone' : f}`, message: SELLER_LABELS[f], code: 'required' })),
      'An active seller must keep its required details',
    );
  }
  const request = { id: randomUUID(), sellerId: row.id, status: 'PENDING', changes: diff, at: new Date().toISOString(), decidedAt: null, reason: null };
  changeRequests.push(request);
  addActivity(row.id, 'SELLER_CHANGE_REQUESTED', { actorKind: 'SELLER', actorProfileId: actor.profileId, actorName: actor.name, detail: diff.map((c) => c.field).join(', ') });
  return { data: { request: requestView(request) }, status: 201 };
}

// ---- ESS Admin decides them (/ess/admin/change-requests), like PYS sellerChangeRequestsService listForStaff / apply / reject.
const IDENTITY = ['legalName', 'gstin', 'address'];
const applyClears = (row, fields) =>
  !row.isFirstParty && IDENTITY.some((f) => fields.includes(f)) && (row.status === 'ACTIVE' || row.status === 'SUSPENDED' || Boolean(row.verification));

function staffRequestView(r) {
  const row = sellerRows.find((x) => x.id === r.sellerId);
  const current = companyOf(row);
  const changes = r.changes.map((c) => ({ ...c, current: current[c.field] }));
  return {
    ...requestView(r),
    changes,
    seller: { id: row.id, code: row.code, name: row.tradeName || row.legalName, status: row.status },
    clearsVerification: r.status === 'PENDING' && applyClears(row, changes.filter((c) => c.current !== c.to).map((c) => c.field)),
  };
}

function changeRequestsRoute(path, method, rawBody, actor, url) {
  const one = /^\/change-requests\/([^/]+)\/(apply|reject)$/.exec(path);
  if (!(method === 'GET' && path === '/change-requests') && !(method === 'POST' && one)) return null;
  if (!actor.roles.includes('ESS_ADMIN')) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can decide change requests.' };
  if (!one) {
    const status = url.searchParams.get('status') || 'PENDING';
    if (status !== 'PENDING' && status !== 'DECIDED') return notValid([{ field: 'status', message: 'Invalid option', code: 'custom' }]);
    const key = status === 'PENDING' ? 'at' : 'decidedAt';
    const list = changeRequests.filter((r) => (r.status === 'PENDING') === (status === 'PENDING')).sort((a, b) => Date.parse(b[key]) - Date.parse(a[key]) || b.id.localeCompare(a.id));
    const found = pageOf(list, url);
    if (!found) return notValid([{ field: 'page', message: 'Invalid page', code: 'custom' }]);
    return { data: { requests: found.rows.map(staffRequestView), page: found.page, hasMore: found.hasMore } };
  }
  const [, id, what] = one;
  const request = changeRequests.find((r) => r.id === id);
  if (!request) return { status: 404, code: 'NOT_FOUND', message: 'Change request not found' };
  if (request.status !== 'PENDING') return { status: 409, code: 'CONFLICT', message: 'This request was already decided.' };
  const body = readJson(rawBody);
  if (!body) return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
  const row = sellerRows.find((x) => x.id === request.sellerId);
  const decide = (status, reason = null) => {
    Object.assign(request, { status, reason, decidedAt: new Date().toISOString() });
    addMessage(row.id, 'CHANGE_REQUEST_DECIDED', { subject: status, note: reason });
    return { data: { request: staffRequestView(request) } };
  };
  const names = request.changes.map((c) => c.field).join(', ');
  if (what === 'reject') {
    const reason = typeof body.reason === 'string' ? body.reason.trim() : '';
    if (!reason || reason.length > 500) return notValid([{ field: 'reason', message: reason ? 'Too big: expected string to have <=500 characters' : 'Write a reason', code: 'custom' }]);
    addActivity(row.id, 'SELLER_CHANGE_REJECTED', { actorProfileId: actor.profileId, detail: names });
    return decide('REJECTED', reason);
  }
  const current = companyOf(row);
  const patch = {};
  for (const c of request.changes) {
    if (current[c.field] === c.to) continue;
    if (current[c.field] !== c.from) {
      return { status: 409, code: 'CONFLICT', message: 'These details changed after the request was sent. Reject it and ask the seller to send a new one.' };
    }
    patch[c.field] = c.to;
  }
  if (patch.gstin && body.confirmDuplicateGstin !== true) {
    const others = sellerRows.filter((r) => r.gstin === patch.gstin && r.id !== row.id);
    if (others.length) return { status: 409, code: 'DUPLICATE_GSTIN', message: 'Another seller already has this GSTIN. Confirm to save it anyway.', details: { sellerCodes: others.map((r) => r.code) } };
  }
  if (!row.isFirstParty && row.status === 'ACTIVE') {
    const missing = sellerMissing({ ...row, ...patch }).filter((f) => f !== 'verification');
    if (missing.length) return notValid(missing.map((f) => ({ field: f, message: SELLER_LABELS[f], code: 'required' })), 'An active seller must keep its required details');
  }
  const changed = Object.keys(patch);
  if (applyClears(row, changed)) {
    Object.assign(row, { verification: null, verifiedAt: null, verifiedBy: null, reverifyDueOn: row.status === 'ACTIVE' || row.status === 'SUSPENDED' ? todayIso() : null });
  }
  Object.assign(row, patch);
  if (changed.length) addActivity(row.id, 'ESS_SELLER_UPDATED', { actorProfileId: actor.profileId, detail: changed.join(', ') });
  return decide('APPLIED');
}

/** POST /ess/admin/enquiries/:lineId/remove-customer, like PYS enquiriesService.removeCustomer. */
function removeCustomerRoute(path, method, actor) {
  const m = /^\/enquiries\/([^/]+)\/remove-customer$/.exec(path);
  if (!m || method !== 'POST') return null;
  const lineId = decodeURIComponent(m[1]);
  const found = allEnquiryLines().find(({ line }) => line.id === lineId);
  if (!found) return { status: 404, code: 'NOT_FOUND', message: 'Enquiry not found' };
  const sellerId = lineSellerId(found.line);
  const own = found.it.items.filter((l) => l.type === 'PRODUCT' && lineSellerId(l) === sellerId);
  if (sellerId === ESS_SELLER_ID || !own.some((l) => l.sellerNotifiedAt)) return { status: 409, code: 'CONFLICT', message: 'This enquiry was not passed to a seller.' };
  if (own.some(isOpen)) return { status: 409, code: 'CONFLICT', message: "Close this seller's other lines of this enquiry first." };
  const removedAt = own.find((l) => l.customerRemovedAt)?.customerRemovedAt ?? new Date().toISOString();
  const fresh = own.filter((l) => !l.customerRemovedAt);
  for (const l of fresh) l.customerRemovedAt = removedAt;
  if (fresh.length === own.length) addActivity(sellerId, 'ESS_ENQUIRY_CUSTOMER_REMOVED', { actorProfileId: actor.profileId, subject: found.it.intakeNumber });
  return { data: { lineId, lineIds: own.map((l) => l.id), removedAt } };
}

function sellerAccountRoute(path, method, rawBody, actor, url) {
  const one = /^\/notifications\/([^/]+)\/read$/.exec(path);
  const read = method === 'GET' && ['/activity', '/notifications', '/company', '/change-requests'].includes(path);
  const write = method === 'POST' && (one || path === '/notifications/read' || path === '/change-requests');
  if (!read && !write) return null;
  if (actor.mustChangePassword) return { status: 403, code: 'PASSWORD_CHANGE_REQUIRED', message: 'Please set your password first.' };
  const sellerId = actor.seller.id;

  if (read) {
    if (path === '/company') {
      const pending = pendingRequest(sellerId);
      return {
        data: {
          company: companyOf(sellerRows.find((r) => r.id === sellerId)),
          canRequest: actor.role === 'OWNER' && actor.seller.status === 'ACTIVE' && !pending,
          pending: pending ? requestView(pending) : null,
        },
      };
    }
    const source = path === '/activity' ? sellerActivity : path === '/notifications' ? sellerMessages : changeRequests;
    const found = pageOf(newest(source, sellerId), url);
    if (!found) return notValid([{ field: 'page', message: 'Invalid page', code: 'custom' }]);
    const { page, rows, hasMore } = found;
    if (path === '/change-requests') return { data: { requests: rows.map(requestView), page, hasMore } };
    if (path === '/notifications') return { data: { messages: rows.map(({ id, kind, subject, note, revisionId, at, read }) => ({ id, kind, subject, note, revisionId, at, read })), page, hasMore } };
    const items = rows.map((a) => {
      const who = a.actorKind !== 'SELLER' ? 'ESS' : a.actorProfileId === actor.profileId ? 'YOU' : 'COLLEAGUE';
      return { id: a.id, at: a.at, who, name: who === 'COLLEAGUE' ? a.actorName : null, action: a.action, subject: a.subject, detail: a.detail };
    });
    return { data: { items, page, hasMore } };
  }

  if (actor.seller.status !== 'ACTIVE') {
    return { status: 403, code: 'FORBIDDEN', message: actor.seller.status === 'SUSPENDED' ? 'Your seller account is suspended.' : 'Your seller account is not active.' };
  }
  if (path === '/change-requests') {
    if (actor.role !== 'OWNER') return { status: 403, code: 'OWNER_ONLY', message: 'Only the owner login can ask for this change.' };
    return changeRequestWrite(rawBody, actor);
  }
  const mine = sellerMessages.filter((m) => m.sellerId === sellerId);
  if (one) {
    const id = decodeURIComponent(one[1]);
    if (!UUID_RE.test(id)) return notValid([{ field: 'id', message: 'Not a valid message id', code: 'custom' }]);
    const message = mine.find((m) => m.id === id);
    if (!message) return { status: 404, code: 'NOT_FOUND', message: 'Message not found' };
    message.read = true;
    return { data: { id } };
  }
  const body = readJson(rawBody);
  if (!body) return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
  const { ids } = body;
  if (Object.keys(body).some((k) => k !== 'ids') || !Array.isArray(ids) || ids.length < 1 || ids.length > 20 || !ids.every((id) => typeof id === 'string' && UUID_RE.test(id))) {
    return notValid([{ field: 'ids', message: 'Invalid input', code: 'custom' }]);
  }
  const unread = mine.filter((m) => ids.includes(m.id) && !m.read);
  for (const m of unread) m.read = true;
  return { data: { marked: unread.length } };
}

// ---------------------------------------------------------------- seller listings and stock (/ess/seller/*)  S14 R2.2
// Like PYS routes/ess/seller.ts + listingsService in seller scope: the seller is the session's (never the body's);
// another seller's id is 404; a seller that is not ACTIVE may read but every write is 403; only the side that wrote a
// draft may edit, send or withdraw it; a seller cannot put back what ESS took down (409 TAKEN_DOWN_BY_ESS). Seeded with
// two CoolCo products: one live (with an approved history), one ESS took down; and one ESS draft on the live one.
const sellerDisclosure = (r) => ({
  code: r.code, name: r.tradeName || r.legalName, legalName: r.legalName, gstin: r.gstin, address: r.address, phone: r.phone, email: r.email,
  grievanceOfficer: { name: r.grievanceOfficerName, email: r.grievanceOfficerEmail, phone: r.grievanceOfficerPhone }, returnPolicy: r.returnPolicy, isFirstParty: r.isFirstParty,
});
const productSellerId = (p) => p.sellerId ?? (p.seller?.isFirstParty ? ESS_SELLER_ID : null);
{
  const coolco = sellerRows.find((x) => x.id === COOLCO_ID);
  const base = { category: 'residential', brand: 'CoolCo', tonnage: '1.5 TR', starRating: '3 Star', mrp: 45000, warranty: '1 year', countryOfOrigin: 'India', manufacturerName: 'CoolCo Appliances', manufacturerAddress: '4 Industrial Estate, Thane', consumerCare: '1800 200 3000', keyFeatures: ['Inverter', 'Copper coil'] };
  const live = toAdminProduct({ id: 'coolco-split-15-a1b2c3', name: 'CoolCo 1.5 Ton 3 Star Split AC', price: 36990, inStock: true, displayOrder: 200, seller: sellerDisclosure(coolco), ...base, modelNumber: 'CC-S15' });
  const down = toAdminProduct({ id: 'coolco-window-1-d4e5f6', name: 'CoolCo 1 Ton Window AC', price: 24990, inStock: true, displayOrder: 210, seller: sellerDisclosure(coolco), ...base, tonnage: '1 TR', modelNumber: 'CC-W10', isPublished: false });
  Object.assign(live, { sellerId: COOLCO_ID, stock: 6, takenDownBy: null });
  Object.assign(down, { sellerId: COOLCO_ID, stock: 2, takenDownBy: 'STAFF' });
  productList.push(live, down);
  const at = (h) => ago(h);
  revisions.push(
    { id: 'a1c2e3f4-0b1d-4e2f-8a3b-4c5d6e7f8091', productId: live.id, sellerId: COOLCO_ID, kind: 'NEW', status: 'APPROVED', authorKind: 'SELLER', payload: { name: live.name, price: 36990, ...base }, createdBy: 'dev-seller-owner', createdAt: at(200), updatedAt: at(190), submittedAt: at(199), submittedBy: 'dev-seller-owner', reviewedAt: at(190), reviewedBy: 'dev-admin', baseUpdatedAt: null },
    { id: 'b2d3f4a5-1c2e-4f3a-9b4c-5d6e7f809102', productId: live.id, sellerId: COOLCO_ID, kind: 'CHANGE', status: 'REJECTED', authorKind: 'SELLER', payload: { price: 29990, mrp: 45000, isCustomQuote: false }, createdBy: 'dev-seller-owner', createdAt: at(100), updatedAt: at(90), submittedAt: at(99), submittedBy: 'dev-seller-owner', reviewedAt: at(90), reviewedBy: 'dev-admin', reviewReason: 'The price is much lower than the market. Please check it.', baseUpdatedAt: live.updatedAt },
    { id: 'c3e4a5b6-2d3f-4a4b-8c5d-6e7f80910213', productId: down.id, sellerId: COOLCO_ID, kind: 'NEW', status: 'APPROVED', authorKind: 'STAFF', payload: { name: down.name, price: 24990, ...base }, createdBy: 'dev-staff', createdAt: at(300), updatedAt: at(280), submittedAt: at(299), submittedBy: 'dev-staff', reviewedAt: at(280), reviewedBy: 'dev-admin', baseUpdatedAt: null },
    { id: 'd4f5b6c7-3e4a-4b5c-9d6e-7f8091021324', productId: down.id, sellerId: COOLCO_ID, kind: 'CHANGE', status: 'DRAFT', authorKind: 'STAFF', payload: { warranty: '2 years' }, createdBy: 'dev-staff', createdAt: at(5), updatedAt: at(5), baseUpdatedAt: down.updatedAt },
  );
}

function sellerListingsRoute(path, method, rawBody, actor, url) {
  const m = /^\/(listings|products|product-photos)(?:\/([^/]+))?(?:\/([a-z-]+))?$/.exec(path);
  if (!m) return null;
  const [, area, rawId, sub] = m;
  const known =
    (area === 'listings' && ((!rawId && ['GET', 'POST'].includes(method)) || (rawId && !sub && ['GET', 'PATCH'].includes(method)) || (rawId && ['submit', 'withdraw'].includes(sub) && method === 'POST'))) ||
    (area === 'products' && ((!rawId && method === 'GET') || (rawId && ((!sub && method === 'GET') || (sub === 'history' && method === 'GET') || (sub === 'revisions' && method === 'POST') || (sub === 'stock' && method === 'PUT') || (['take-down', 'put-back'].includes(sub) && method === 'POST'))))) ||
    (area === 'product-photos' && rawId === 'upload-link' && !sub && method === 'POST');
  if (!known) return null;
  if (actor.mustChangePassword) return { status: 403, code: 'PASSWORD_CHANGE_REQUIRED', message: 'Please set your password first.' };
  const sellerId = actor.seller.id;
  if (method !== 'GET' && actor.seller.status !== 'ACTIVE') {
    return { status: 403, code: 'FORBIDDEN', message: actor.seller.status === 'SUSPENDED' ? 'Your seller account is suspended.' : 'Your seller account is not active.' };
  }
  const bad = (field, message, code = 'custom') => ({ status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: [{ field, message, code }] });
  const conflict = (message, code = 'CONFLICT') => ({ status: 409, code, message });
  const gone = (what) => ({ status: 404, code: 'NOT_FOUND', message: `${what} not found` });
  let body = {};
  if (method !== 'GET' && rawBody) {
    try { body = JSON.parse(rawBody); } catch { return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' }; }
  }
  const strict = (keys) => {
    const extra = Object.keys(body).filter((k) => !keys.includes(k));
    return extra.length ? bad('', `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys') : null;
  };
  const view = (r) => revisionView(r, true);
  const own = (p) => p && productSellerId(p) === sellerId;
  const ESS_DRAFT = 'ESS is preparing a change to this listing.';

  if (area === 'product-photos') {
    const refused = strict(['contentType', 'sizeBytes']);
    if (refused) return refused;
    const ext = { 'image/jpeg': 'jpg', 'image/png': 'png', 'image/webp': 'webp' }[body.contentType];
    if (!ext) return bad('contentType', 'Invalid option', 'invalid_value');
    if (!Number.isInteger(body.sizeBytes) || body.sizeBytes < 1 || body.sizeBytes > 5 * 1024 * 1024) return bad('sizeBytes', 'Too big', 'too_big');
    const day = new Date(Date.now() + 5.5 * 3600_000).toISOString().slice(0, 10);
    const objectPath = `sellers/${actor.seller.code}/${day}/${randomUUID()}.${ext}`;
    // A made-up project: the browser's upload to it fails here (uploading itself needs real storage).
    const host = 'https://mockmockmockmockmock.supabase.co';
    return { status: 201, data: { path: objectPath, signedUrl: `${host}/storage/v1/object/upload/sign/ess-product-photos/${objectPath}?token=mock`, publicUrl: `${host}${PHOTO_BUCKET_PATH}${objectPath}` } };
  }

  const paged = (rows, size) => {
    const page = Number(url.searchParams.get('page') ?? 0);
    return { rows: rows.slice(page * size, (page + 1) * size), page, hasMore: rows.length > (page + 1) * size };
  };
  const summaryOf = (p) => {
    const open = openRevision(p.id);
    // the latest decision by ESS: approved, rejected, or a draft it closed (WITHDRAWN with a reviewer)
    const last = revisions.filter((r) => r.productId === p.id && r.reviewedAt).sort((a, b) => (a.reviewedAt < b.reviewedAt ? 1 : -1))[0];
    return {
      productId: p.id, name: p.name, price: p.price, stock: p.stock, isPublished: p.isPublished !== false, takenDownBy: p.isPublished === false ? (p.takenDownBy ?? 'STAFF') : null,
      openRevision: open ? { id: open.id, status: open.status, authorKind: open.authorKind ?? 'STAFF' } : null,
      lastRejection: last?.status === 'REJECTED' ? { reason: last.reviewReason ?? null, at: last.reviewedAt } : null,
      lastClosed: last?.status === 'WITHDRAWN' ? { id: last.id, reason: last.reviewReason ?? null, at: last.reviewedAt } : null,
    };
  };
  if (area === 'products' && !rawId) {
    const { rows, ...at } = paged(sortedProducts().filter(own).sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id)), 50);
    return { data: { products: rows.map(summaryOf), ...at } };
  }

  if (area === 'products') {
    const productId = decodeURIComponent(rawId).trim();
    if (productId.length < 1 || productId.length > 100) return bad('id', 'Invalid id', 'too_big');
    const p = productById(productId);
    if (!own(p)) return gone('Product');
    if (!sub) return { data: { product: summaryOf(p) } };
    if (sub === 'history') {
      const list = revisions.filter((r) => r.productId === productId && r.sellerId === sellerId).slice().reverse().map(view);
      return list.length ? { data: { revisions: list } } : gone('Product');
    }
    if (sub === 'revisions') {
      const refused = strict(['payload']);
      if (refused) return refused;
      const c = checkPayload(body.payload);
      if (c.details) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: c.details };
      if (Object.keys(c.payload).length === 0) return bad('payload', 'Change at least one field', 'required');
      const held = openRevision(productId);
      if (held) return conflict(held.authorKind === 'SELLER' ? 'This product already has an open draft' : ESS_DRAFT);
      const now = stampNow();
      const r = { id: randomUUID(), productId, sellerId, kind: 'CHANGE', status: 'DRAFT', authorKind: 'SELLER', payload: c.payload, createdBy: actor.profileId, createdAt: now, updatedAt: now, baseUpdatedAt: p.updatedAt };
      revisions.push(r);
      return { status: 201, data: view(r) };
    }
    const touch = (fields) => { Object.assign(p, fields, { updatedAt: stampNow() }); const o = openRevision(productId); if (o && o.kind === 'CHANGE') o.baseUpdatedAt = p.updatedAt; };
    const done = () => ({ data: { productId, stock: p.stock, inStock: p.stock > 0, isPublished: p.isPublished !== false, displayOrder: p.displayOrder, takenDownBy: p.takenDownBy ?? null, updatedAt: p.updatedAt } });
    if (sub === 'stock') {
      const refused = strict(['stock']);
      if (refused) return refused;
      if (!Number.isInteger(body.stock) || body.stock < 0 || body.stock > 100_000) return bad('stock', 'Stock is a whole number from 0 to 100000', 'invalid_type');
      touch({ stock: body.stock, inStock: body.stock > 0 });
      return done();
    }
    if (sub === 'put-back') {
      if (p.isPublished === false && (p.takenDownBy ?? 'STAFF') === 'STAFF') return conflict('ESS took this product down. Contact ESS.', 'TAKEN_DOWN_BY_ESS');
      touch({ isPublished: true, takenDownBy: null });
      return done();
    }
    touch({ isPublished: false, takenDownBy: p.isPublished === false && (p.takenDownBy ?? 'STAFF') === 'STAFF' ? 'STAFF' : 'SELLER' });
    return done();
  }

  // /listings
  if (!rawId && method === 'GET') {
    const status = url.searchParams.get('status');
    if (status && !['DRAFT', 'SUBMITTED', 'APPROVED', 'REJECTED', 'WITHDRAWN'].includes(status)) return bad('status', 'Invalid option', 'invalid_value');
    const unknown = [...url.searchParams.keys()].filter((k) => !['status', 'page', 'view'].includes(k));
    if (unknown.length) return bad(unknown[0], 'Unrecognized key', 'unrecognized_keys');
    const fresh = url.searchParams.get('view') === 'new';
    const { rows, ...at } = paged(revisions.filter((r) => r.sellerId === sellerId && (!status || r.status === status) && (!fresh || (r.kind === 'NEW' && r.status !== 'APPROVED'))).slice().reverse(), 100);
    return { data: { revisions: rows.map(view), ...at } };
  }
  if (!rawId) {
    const refused = strict(['payload']);
    if (refused) return refused;
    const c = checkPayload(body.payload);
    if (c.details) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: c.details };
    if (!isText(c.payload.name)) return bad('payload.name', 'Enter the product name', 'required');
    const now = stampNow();
    const r = { id: randomUUID(), productId: `${slugify(c.payload.name)}-${Math.random().toString(16).slice(2, 8).padEnd(6, '0')}`, sellerId, kind: 'NEW', status: 'DRAFT', authorKind: 'SELLER', payload: c.payload, createdBy: actor.profileId, createdAt: now, updatedAt: now, baseUpdatedAt: null };
    revisions.push(r);
    return { status: 201, data: view(r) };
  }
  const id = decodeURIComponent(rawId);
  if (!UUID_RE.test(id)) return bad('id', 'Not a valid listing id', 'invalid_format');
  const r = revisions.find((x) => x.id === id && x.sellerId === sellerId);
  if (!r) return gone('Listing');
  if (method === 'GET') return { data: view(r) };
  if ((r.authorKind ?? 'STAFF') === 'STAFF') return conflict(ESS_DRAFT);
  const save = (fields) => { Object.assign(r, fields, { updatedAt: stampNow() }); return { data: view(r) }; };
  if (method === 'PATCH') {
    const refused = strict(['payload', 'expectedUpdatedAt']);
    if (refused) return refused;
    if (typeof body.expectedUpdatedAt !== 'string') return bad('expectedUpdatedAt', 'Use the timestamp the listing was loaded with', 'invalid_format');
    const c = checkPayload(body.payload);
    if (c.details) return { status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details: c.details };
    if (r.status !== 'DRAFT') return conflict('Only a draft can be edited. Withdraw this listing to change it.');
    if (r.kind === 'NEW' && !isText(c.payload.name)) return bad('payload.name', 'Enter the product name', 'required');
    if (r.kind === 'CHANGE' && Object.keys(c.payload).length === 0) return bad('payload', 'Change at least one field', 'required');
    if (r.updatedAt !== body.expectedUpdatedAt) return conflict('This listing changed. Reload it and try again.');
    return save({ payload: c.payload });
  }
  if (sub === 'submit') {
    if (r.status !== 'DRAFT') return conflict('Only a draft can be sent for review');
    const p = productById(r.productId);
    const candidate = r.kind === 'CHANGE' && p ? { ...liveOf(p), ...r.payload } : r.payload;
    const relevant = r.kind === 'CHANGE' ? new Set([...Object.keys(r.payload), ...(['price', 'mrp', 'isCustomQuote'].some((k) => k in r.payload) ? ['price', 'mrp', 'isCustomQuote'] : [])]) : null;
    const issues = submitIssues(candidate).filter((i) => !relevant || relevant.has(i.field));
    // Like PYS (Task 5): a seller's photo must be in that seller's own folder.
    if ('imageUrl' in r.payload && !(typeof r.payload.imageUrl === 'string' && r.payload.imageUrl.includes(`${PHOTO_BUCKET_PATH}sellers/${actor.seller.code}/`))) {
      issues.push({ field: 'imageUrl', message: 'Use a photo you uploaded for this seller.' });
    }
    const unique = issues.filter((i, n) => issues.findIndex((j) => j.field === i.field) === n);
    if (unique.length) return { status: 422, code: 'VALIDATION_ERROR', message: 'This listing is not ready to send for review', details: unique.map((i) => ({ ...i, code: 'invalid' })) };
    return save({ status: 'SUBMITTED', submittedAt: new Date().toISOString(), submittedBy: actor.profileId });
  }
  if (r.status !== 'DRAFT' && r.status !== 'SUBMITTED') return conflict('This listing can no longer be withdrawn');
  return save({ status: 'WITHDRAWN' });
}

// ---------------------------------------------------------------- seller enquiries (/ess/seller/*)  S14 R2.3
// Like PYS routes/ess/seller.ts + enquiriesService in seller scope: only this seller's handed-over lines (anything else
// is 404), a seller that is not ACTIVE gets no customer data and changes nothing, only the counts stay readable.
const SELLER_TABS = { waiting: ['QUOTE_PENDING'], sent: ['QUOTED'], closed: ['FULFILLED', 'CANCELLED'] };
const LINK_OR_PAYMENT_ID = /(:\/\/|www\.|@|\b[a-z0-9-]+\.(com|in|net|org|co|link|me|io|ly|gl|gle|shop|store|xyz|app|site|online|info|biz|page|cc)\b)/i;
// As PYS: full-width and invisible characters must not hide one. Only this copy is tested, the note is stored as typed.
const hasLinkOrPaymentId = (note) => LINK_OR_PAYMENT_ID.test(note.normalize('NFKC').replace(/[\u00AD\u200B-\u200D\u2060\uFEFF]/g, ''));
// As PYS closeEnquiry: a seller's close note goes under an earlier one, never over it; 500 characters in all.
function addSellerNote(old, note) {
  if (!old) return note;
  const head = `${old}\nSeller: `;
  const room = 500 - [...head].length;
  return room > 0 ? head + [...note].slice(0, room).join('') : old;
}

const handedOver = (sellerId, statuses) => allEnquiryLines().filter(({ line }) => lineSellerId(line) === sellerId && line.sellerNotifiedAt && statuses.includes(line.status));

/** SellerEnquiryLine: its own whitelist, so no tracking code, email, staff note or staff field ever goes out. */
function sellerEnquiryView(it, line) {
  const removed = Boolean(line.customerRemovedAt); // ESS removed the details after a sale (S14 R2.4)
  const gone = removed || line.status === 'CANCELLED'; // not taken: the customer's details and both notes disappear
  const due = lineDue(line);
  return {
    lineId: line.id,
    intakeNumber: it.intakeNumber,
    receivedAt: it.createdAt,
    sentAt: line.sellerNotifiedAt,
    productId: line.productId,
    productName: line.name,
    quantity: line.quantity,
    notes: gone ? null : line.notes,
    status: line.status,
    listedPrice: line.price?.total ?? null,
    quote: line.quote ? { total: line.quote.total, note: gone ? null : line.quote.note, at: line.quote.at, via: line.quotedVia ?? 'STAFF' } : null,
    priceDueAt: line.status === 'QUOTE_PENDING' ? due.priceDueAt : null,
    late: due.flag === 'OVERDUE' || due.flag === 'ESCALATE',
    closeReason: line.closeReason ?? null,
    customerRemoved: removed,
    customer: gone
      ? null
      : {
          name: it.contact.name,
          phone: it.contact.phone,
          area: it.address.area ?? (it.kind === 'PRODUCT_ENQUIRY' ? it.address.line : null),
          city: it.address.city,
          pincode: it.address.pincode,
          message: it.request.message,
        },
  };
}

/** sellerEnquiryQuoteSchema / sellerEnquiryCloseSchema (strict), as 422 details. */
function sellerEnquiryIssues(action, body) {
  const details = [];
  const add = (field, message) => details.push({ field, message, code: 'custom' });
  const allowed = action === 'quote' ? ['total', 'note', 'expectedQuotedAt'] : ['result', 'reason', 'note'];
  const extra = Object.keys(body).filter((k) => !allowed.includes(k));
  if (extra.length) add('', `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`);
  if (body.note != null && typeof body.note !== 'string') add('note', 'Invalid input: expected string');
  const note = typeof body.note === 'string' && body.note.trim() ? body.note.trim() : null;
  if (note && note.length > 500) add('note', 'Too big: expected string to have <=500 characters');
  if (action === 'quote') {
    if (typeof body.total !== 'number' || !(body.total > 0) || body.total > 10_000_000) add('total', 'Enter the price');
    if (!isPriceTime(body.expectedQuotedAt)) add('expectedQuotedAt', 'Invalid ISO datetime');
    if (note && hasLinkOrPaymentId(note)) add('note', 'Links, email addresses and payment IDs are not allowed in this note.');
  } else {
    if (!['SOLD', 'NOT_TAKEN'].includes(body.result)) add('result', 'Invalid option: expected one of "SOLD"|"NOT_TAKEN"');
    if (body.result === 'SOLD' && body.reason !== undefined) add('reason', 'A reason is only for "not taken"');
    if (body.result === 'NOT_TAKEN' && !['CUSTOMER_NOT_INTERESTED', 'OTHER'].includes(body.reason)) add('reason', 'Choose why it was not taken');
    if (body.reason === 'OTHER' && !note) add('note', 'Write a short note for ESS');
  }
  return { details, note };
}

/** GET /seller/insights, like PYS sellerInsights.service.ts, from this mock's own lines (it keeps no activity log). */
function sellerInsights(sellerId) {
  const istDay = (at) => new Date(Date.parse(at) + 5.5 * 3600_000).toISOString().slice(0, 10);
  const days = Array.from({ length: 30 }, (_, i) => istDay(ago((29 - i) * 24)));
  const thisMonth = days[29].slice(0, 7);
  const [year, month] = thisMonth.split('-').map(Number);
  const lastMonth = new Date(Date.UTC(year, month - 2, 1)).toISOString().slice(0, 7);
  const enquiries = days.map(() => 0);
  const monthCount = { now: 0, before: 0 };
  const answered = { onTime: 0, total: 0 };
  const asked = new Map();
  for (const { line } of handedOver(sellerId, Object.values(SELLER_TABS).flat())) {
    const day = istDay(line.sellerNotifiedAt);
    if (day.startsWith(thisMonth)) monthCount.now += 1;
    else if (day.startsWith(lastMonth)) monthCount.before += 1;
    const index = days.indexOf(day);
    if (index < 0) continue;
    enquiries[index] += 1;
    const id = line.productId ?? line.name;
    const entry = asked.get(id) ?? { id, name: productById(line.productId)?.name ?? line.name, photoUrl: productById(line.productId)?.imageUrl ?? null, count: 0 };
    entry.count += 1;
    asked.set(id, entry);
    // The mock's rule for "in time": priced within two days of the hand-over.
    if (line.quote) {
      answered.total += 1;
      if (Date.parse(line.quote.at) - Date.parse(line.sellerNotifiedAt) < 48 * 3600_000) answered.onTime += 1;
    } else if (line.status === 'QUOTE_PENDING' && ['OVERDUE', 'ESCALATE'].includes(lineDue(line).flag)) answered.total += 1;
  }
  const topProducts = [...asked.values()].sort((a, b) => b.count - a.count || a.name.localeCompare(b.name)).slice(0, 4);
  return { days, enquiries, month: monthCount, answered: answered.total ? answered : null, topProducts };
}

function sellerEnquiriesRoute(path, method, rawBody, actor, url) {
  const write = method === 'POST' ? /^\/enquiries\/([^/]+)\/(quote|close)$/.exec(path) : null;
  if (!write && !(method === 'GET' && (path === '/enquiries' || path === '/overview' || path === '/insights'))) return null;
  if (actor.mustChangePassword) return { status: 403, code: 'PASSWORD_CHANGE_REQUIRED', message: 'Please set your password first.' };
  const sellerId = actor.seller.id;

  if (path === '/insights') return { data: sellerInsights(sellerId) };

  if (path === '/overview') {
    const flags = handedOver(sellerId, SELLER_TABS.waiting).map(({ line }) => lineDue(line).flag);
    const count = (list) => list.filter((x) => x.sellerId === sellerId).length;
    return {
      data: {
        enquiries: { waiting: flags.length, overdue: flags.filter((f) => f === 'OVERDUE').length, escalated: flags.filter((f) => f === 'ESCALATE').length },
        listings: {
          live: count(productList.filter((p) => p.isPublished !== false)),
          waiting: count(revisions.filter((r) => r.status === 'SUBMITTED')),
          drafts: count(revisions.filter((r) => r.status === 'DRAFT')),
        },
        unread: count(sellerMessages.filter((m) => !m.read)),
      },
    };
  }
  if (actor.seller.status !== 'ACTIVE') {
    return { status: 403, code: 'FORBIDDEN', message: actor.seller.status === 'SUSPENDED' ? 'Your seller account is suspended. Customer details are not available.' : 'Your seller account is not active.' };
  }
  const invalid = (details) => ({ status: 422, code: 'VALIDATION_ERROR', message: 'Request validation failed', details });

  if (!write) {
    const tab = url.searchParams.get('tab') || 'waiting';
    const page = Number(url.searchParams.get('page') || 1);
    if (!Object.hasOwn(SELLER_TABS, tab)) return invalid([{ field: 'tab', message: 'Invalid option', code: 'invalid_value' }]);
    if (!Number.isInteger(page) || page < 1 || page > 10_000) return invalid([{ field: 'page', message: 'Invalid page', code: 'custom' }]);
    const order = tab === 'waiting' ? 1 : -1;
    const rows = handedOver(sellerId, SELLER_TABS[tab]).sort((a, b) => order * (Date.parse(a.line.sellerNotifiedAt) - Date.parse(b.line.sellerNotifiedAt)) || a.line.id.localeCompare(b.line.id));
    const from = (page - 1) * 20;
    return { data: { enquiries: rows.slice(from, from + 20).map(({ it, line }) => sellerEnquiryView(it, line)), page, hasMore: rows.length > from + 20 } };
  }

  let body;
  try {
    body = JSON.parse(rawBody || '{}');
  } catch {
    return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
  }
  const [, lineId, action] = write;
  const { details, note } = sellerEnquiryIssues(action, body && typeof body === 'object' ? body : {});
  if (details.length) return invalid(details);
  const hit = allEnquiryLines().find(({ line }) => line.id === decodeURIComponent(lineId));
  if (!hit || lineSellerId(hit.line) !== sellerId || !hit.line.sellerNotifiedAt) return { status: 404, code: 'NOT_FOUND', message: 'Enquiry not found' };
  const { line } = hit;
  const conflict = (message, code = 'CONFLICT') => ({ status: 409, code, message });
  if (!isOpen(line)) return conflict('This enquiry is not approved yet or is already closed.');

  if (action === 'close') {
    line.status = body.result === 'SOLD' ? 'FULFILLED' : 'CANCELLED';
    line.closeReason = body.result === 'NOT_TAKEN' ? body.reason : null;
    if (note !== null) line.closeNote = addSellerNote(line.closeNote, note);
    line.due = due(null, null, null, null);
    return { data: { lineId: line.id, status: line.status } };
  }
  const updated = line.status === 'QUOTED';
  if (updated && line.quote.total === body.total && (line.quote.note ?? null) === note) return { data: { lineId: line.id, status: 'QUOTED', updated: true, emailed: false } };
  if (!samePriceTime(body.expectedQuotedAt, line.quote?.at ?? null)) return conflict('This enquiry changed, reload it.');
  // The first price and 3 changes in 24 hours.
  if (priceEvents(line).filter((t) => t > Date.now() - 24 * 3600_000).length >= 4) return conflict('You changed this price 3 times today. Try again tomorrow or call ESS.', 'PRICE_CHANGE_LIMIT');
  savePrice(line, body.total, note, 'SELLER');
  return { data: { lineId: line.id, status: 'QUOTED', updated, emailed: true } };
}

function sellerRoute(req, res, path, body, url) {
  res.setHeader('Cache-Control', 'no-store');
  if (process.env.MOCK_SELLER_PORTAL === 'off') return fail(res, 503, 'SELLER_PORTAL_DISABLED', 'The seller area is not available yet.');
  if (signInRoute(req, res, path, body)) return; // no session yet
  const token = String(req.headers['x-pys-actor-token'] ?? '').trim();
  if (!token) return fail(res, 401, 'UNAUTHORIZED', 'Please sign in to the seller area.');
  const actor = SELLER_ACTORS[token];
  if (!actor) return fail(res, 401, 'UNAUTHORIZED', 'Your session has expired. Please sign in again.');
  if (actor.expired) return fail(res, 403, 'ACCESS_EXPIRED', 'Your first-access link has expired. Ask ESS to send a new one.');
  if (req.method === 'GET' && path === '/me') {
    return ok(res, { ...actor, expired: undefined, profileId: undefined });
  }
  if (req.method === 'POST' && path === '/password') {
    if (body.length > 2048) return fail(res, 413, 'PAYLOAD_TOO_LARGE', 'That request is too large.');
    const { password } = JSON.parse(body || '{}');
    // Like PYS: the first password only (409 once it is set).
    if (!actor.mustChangePassword) return fail(res, 409, 'PASSWORD_ALREADY_SET', 'Your password is already set.');
    if (typeof password !== 'string' || [...password].length < 10 || [...password].length > 72) return fail(res, 400, 'BAD_REQUEST', 'Password must be 10 to 72 characters.');
    if (Buffer.byteLength(password, 'utf8') > 72) return fail(res, 400, 'BAD_REQUEST', 'This password is too long. Some characters count as more than one.');
    if (new Set([...password]).size === 1) return fail(res, 400, 'BAD_REQUEST', 'Choose a password that is not one character repeated.');
    return ok(res, { ok: true });
  }
  const listing =
    sellerAccountRoute(path, req.method, body, actor, url) ?? sellerListingsRoute(path, req.method, body, actor, url) ?? sellerEnquiriesRoute(path, req.method, body, actor, url);
  if (listing) return listing.data !== undefined ? ok(res, listing.data, listing.status) : fail(res, listing.status, listing.code, listing.message, listing.details);
  return fail(res, 404, 'NOT_FOUND', 'Not found');
}

// ---------------------------------------------------------------- seller users (S14 R2.1, in memory)
// Like PYS adminSellers.ts + sellerUsers.service: ESS Admin only; at most 3 users that are not removed, only for an
// ACTIVE seller; invite and reissue answer a made-up one-time link (it opens the local /seller/welcome page, where
// Continue then fails: there is no real Supabase here). The link is never logged.
const sellerUsers = new Map(); // sellerId -> [{ id, profileId, name, email, role, grantedAt, revokedAt, mustChangePassword, accessExpiresAt }]
const SELLER_USER_STATE = (u) =>
  u.revokedAt ? 'REVOKED' : !u.mustChangePassword ? 'ACTIVE' : !u.accessExpiresAt ? 'NOT_DELIVERED' : Date.parse(u.accessExpiresAt) < Date.now() ? 'EXPIRED' : 'INVITED';
const sellerUserView = (u) => ({ ...u, state: SELLER_USER_STATE(u) });
const sellerUserLink = (sellerId, u) => {
  u.mustChangePassword = true;
  u.accessExpiresAt = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
  return { user: sellerUserView(u), setPasswordLink: `http://localhost:3000/seller/welcome?token_hash=${randomBytes(28).toString('hex')}&type=recovery`, expiresAt: u.accessExpiresAt };
};

function sellerUsersRoute(path, method, rawBody, actor) {
  const m = /^\/sellers\/([^/]+)\/users(?:\/([^/]+)(?:\/(reissue))?)?$/.exec(path);
  if (!m) return null;
  if (!actor.roles.includes('ESS_ADMIN')) return { status: 403, code: 'FORBIDDEN', message: 'Only an ESS Admin can do this.' };
  const [, rawSeller, rawUser, sub] = m;
  const sellerId = decodeURIComponent(rawSeller);
  if (!UUID_RE.test(sellerId)) return issues([['id', 'Invalid UUID', 'invalid_format']]);
  const seller = sellerRows.find((r) => r.id === sellerId);
  if (!seller) return { status: 404, code: 'NOT_FOUND', message: 'Seller not found' };
  const users = sellerUsers.get(sellerId) ?? [];
  sellerUsers.set(sellerId, users);
  if (!rawUser) {
    if (method === 'GET') return { data: { users: users.map(sellerUserView) } };
    if (method !== 'POST') return null;
    let body;
    try {
      body = JSON.parse(rawBody || '{}');
    } catch {
      return { status: 400, code: 'BAD_REQUEST', message: 'Invalid JSON body' };
    }
    const extra = Object.keys(body).filter((k) => !['email', 'fullName', 'role'].includes(k));
    if (extra.length) return issues([['', `Unrecognized key(s) in object: ${extra.map((k) => `'${k}'`).join(', ')}`, 'unrecognized_keys']]);
    const email = String(body.email ?? '').trim().toLowerCase();
    const bad = [];
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) bad.push(['email', 'Invalid email address']);
    if (typeof body.fullName !== 'string' || body.fullName.trim().length < 2) bad.push(['fullName', 'Too small: expected string to have >=2 characters']);
    if (!['OWNER', 'MEMBER'].includes(body.role)) bad.push(['role', 'Invalid option']);
    if (bad.length) return issues(bad);
    if (seller.status !== 'ACTIVE') return { status: 409, code: 'CONFLICT', message: 'Only an active seller can have users.' };
    if (email.endsWith('@ess.test') || email.startsWith('test-admin') || email.startsWith('test-staff')) {
      return { status: 409, code: 'CONFLICT', message: 'This email belongs to PYS or ESS staff and cannot be a seller user.' };
    }
    const pending = users.find((u) => u.email === email && !u.revokedAt);
    if (pending && !pending.mustChangePassword) return { status: 409, code: 'CONFLICT', message: 'This person is already a user of a seller.' };
    if (pending) return { status: 201, data: sellerUserLink(sellerId, pending) };
    if (users.filter((u) => !u.revokedAt).length >= 3) return { status: 409, code: 'CONFLICT', message: 'This seller already has 3 users.' };
    const u = { id: randomUUID(), profileId: randomUUID(), name: body.fullName.trim(), email, role: body.role, grantedAt: new Date().toISOString(), revokedAt: null, mustChangePassword: true, accessExpiresAt: null };
    users.push(u);
    return { status: 201, data: sellerUserLink(sellerId, u) };
  }
  const userId = decodeURIComponent(rawUser);
  if (!UUID_RE.test(userId)) return issues([['userId', 'Invalid UUID', 'invalid_format']]);
  const u = users.find((x) => x.id === userId && !x.revokedAt);
  if (!u) return { status: 404, code: 'NOT_FOUND', message: 'Seller user not found' };
  if (sub === 'reissue' && method === 'POST') return { data: sellerUserLink(sellerId, u) };
  if (!sub && method === 'DELETE') {
    u.revokedAt = new Date().toISOString();
    return { data: { user: sellerUserView(u) } };
  }
  return null;
}

/** Like PYS requireEssRole: the person's token decides who is acting. */
function adminRoute(req, res, path, url, body) {
  res.setHeader('Cache-Control', 'no-store');
  if (signInRoute(req, res, path, body)) return; // no session yet
  const token = String(req.headers['x-pys-actor-token'] ?? '').trim();
  if (!token) return fail(res, 401, 'UNAUTHORIZED', 'Please sign in to the ESS admin area.');
  const actor = ACTORS[token];
  if (!actor) return fail(res, 401, 'UNAUTHORIZED', 'Your session has expired. Please sign in again.');

  if (req.method === 'GET' && path === '/me') return ok(res, actor);
  if (req.method === 'GET' && path === '/overview') return ok(res, overview());
  if (req.method === 'GET' && path === '/insights') return ok(res, insights());
  if (req.method === 'GET' && path === '/leads') {
    const r = listLeads(url.searchParams);
    return r.details ? fail(res, 422, 'VALIDATION_ERROR', 'Request validation failed', r.details) : ok(res, r.data);
  }
  if (req.method === 'GET' && path === '/enquiries') return ok(res, { enquiries: listEnquiries(url.searchParams.get('sellerId')?.trim() || undefined) });
  if (req.method === 'GET' && path === '/products') {
    const withPending = sortedProducts().map((p) => {
      const open = openRevision(p.id);
      return { ...p, takenDownBy: p.isPublished === false ? (p.takenDownBy ?? 'STAFF') : null, pendingRevision: open ? { id: open.id, status: open.status } : null };
    });
    return ok(res, { products: withPending });
  }
  if (req.method === 'GET' && path === '/catalog-display') return ok(res, catalogDisplay());
  if (req.method === 'PATCH' && path === '/catalog-display') {
    const r = displayWrite(body, actor);
    return r.data ? ok(res, r.data) : fail(res, r.status, r.code, r.message, r.details);
  }
  if (req.method === 'GET' && path === '/service-areas') return ok(res, { areas: listAreas() });
  // One photo "uploaded earlier", so a listing can be sent for review here (uploading itself needs real storage, and
  // the made-up project address below does not load as a picture).
  if (req.method === 'GET' && path === '/product-photos') {
    return ok(res, { photos: uploadedPhotos.map((p) => ({ publicUrl: `https://mockmockmockmockmock.supabase.co${PHOTO_BUCKET_PATH}${p}` })) });
  }
  if (req.method === 'POST' && path === '/product-photos/delete') {
    let photo;
    try { photo = JSON.parse(body || '{}').path; } catch { photo = null; }
    if (typeof photo !== 'string' || !/^\d{4}-\d{2}-\d{2}\/[0-9a-f-]{36}\.(jpg|png|webp)$/.test(photo)) return fail(res, 400, 'BAD_REQUEST', 'Invalid photo path');
    const uses = (url) => typeof url === 'string' && url.endsWith(PHOTO_BUCKET_PATH + photo);
    const listed = (statuses) => revisions.some((r) => statuses.includes(r.status) && uses(r.payload.imageUrl));
    if (productList.some((p) => uses(p.imageUrl))) return fail(res, 409, 'PHOTO_IN_USE', "This photo is used by a product. Change the product's photo first.");
    if (listed(['DRAFT', 'SUBMITTED'])) return fail(res, 409, 'PHOTO_IN_USE', 'This photo is used by a listing. Change or close that listing first.');
    if (listed(['APPROVED']) || revisions.some((r) => r.status === 'APPROVED' && uses(r.before?.imageUrl))) return fail(res, 409, 'PHOTO_IN_USE', 'This photo belongs to an approved listing and is kept for the record.');
    // Already gone counts as deleted, like PYS.
    const at = uploadedPhotos.indexOf(photo);
    if (at >= 0) uploadedPhotos.splice(at, 1);
    return ok(res, { deleted: true, path: photo });
  }
  const priceChange = pricesRoute(path, req.method, body, actor);
  if (priceChange) return priceChange.data ? ok(res, priceChange.data) : fail(res, priceChange.status, priceChange.code, priceChange.message, priceChange.details);
  const areaChange = areaWrite(path, req.method, body, actor);
  if (areaChange) return areaChange.data ? ok(res, areaChange.data) : fail(res, areaChange.status, areaChange.code, areaChange.message, areaChange.details);
  const userChange = usersRoute(path, req.method, body, actor);
  if (userChange) return userChange.data ? ok(res, userChange.data, userChange.status) : fail(res, userChange.status, userChange.code, userChange.message, userChange.details);
  const sellerChange = sellerUsersRoute(path, req.method, body, actor) ?? sellerFromRequestRoute(path, req.method, body, actor) ?? sellersRoute(path, req.method, body, actor);
  if (sellerChange) return sellerChange.data ? ok(res, sellerChange.data, sellerChange.status) : fail(res, sellerChange.status, sellerChange.code, sellerChange.message, sellerChange.details);
  const listingChange = listingsRoute(path, req.method, body, actor, url);
  if (listingChange) {
    return listingChange.data
      ? ok(res, listingChange.data, listingChange.status)
      : fail(res, listingChange.status, listingChange.code, listingChange.message, listingChange.details);
  }
  const contentChange = contentRoute(path, req.method, body, actor);
  if (contentChange) {
    return contentChange.data
      ? ok(res, contentChange.data, contentChange.status)
      : fail(res, contentChange.status, contentChange.code, contentChange.message, contentChange.details);
  }
  const decision = changeRequestsRoute(path, req.method, body, actor, url) ?? removeCustomerRoute(path, req.method, actor);
  if (decision) return decision.data ? ok(res, decision.data) : fail(res, decision.status, decision.code, decision.message, decision.details);
  const write = enquiryWrite(path, req.method, body);
  if (write) return write.data ? ok(res, write.data) : fail(res, write.status, write.code, write.message, write.details);
  return fail(res, 404, 'NOT_FOUND', 'Not found');
}

let seq = 0;
http
  .createServer((req, res) => {
    let body = '';
    req.on('data', (c) => (body += c));
    req.on('end', () => {
      if (!req.url.startsWith('/api/v1/ess/')) return fail(res, 404, 'NOT_FOUND', 'Not found');
      // Like PYS integrationAuth: a refused signature is this server's setup, not someone's session.
      if (!verify(req, body)) return fail(res, 401, 'INVALID_SIGNATURE', 'Request signature is missing or invalid');
      const url = new URL(req.url, 'http://x');
      const path = url.pathname.replace('/api/v1/ess', '');
      if (path.startsWith('/seller/')) return sellerRoute(req, res, path.slice('/seller'.length), body, url);
      if (path.startsWith('/admin/')) return adminRoute(req, res, path.slice('/admin'.length), url, body);
      if (portalRoute(req, res, path, url, body, ok, fail)) return;

      if (req.method === 'GET' && path === '/catalog') return ok(res, publicCatalog());
      // The shop: shown products only (PYS is_published filter), in shop order.
      if (req.method === 'GET' && path === '/products') return ok(res, { products: shopProducts() });
      if (req.method === 'GET' && path.startsWith('/products/')) {
        const p = shopProducts().find((x) => x.id === decodeURIComponent(path.slice(10)));
        return p ? ok(res, p) : fail(res, 404, 'NOT_FOUND', 'Product not found');
      }
      if (req.method === 'GET' && path === '/content') {
        const keys = (url.searchParams.get('keys') || '').split(',');
        return ok(res, { blocks: publicContent(keys) });
      }
      // essSite.service listServiceAreas: covered prefixes only.
      if (req.method === 'GET' && path === '/areas') return ok(res, { areas: listAreas().filter((a) => a.isActive).map((a) => ({ pincodePrefix: a.pincodePrefix, label: a.label })) });
      if (req.method === 'GET' && path.startsWith('/serviceability/')) return ok(res, serviceability(decodeURIComponent(path.slice(16))));
      if (req.method === 'POST' && path === '/intakes') {
        // Like PYS: every basket line must still be on offer, else 422 naming the line.
        const input = JSON.parse(body || '{}');
        const list = shopProducts();
        const details = (input.items ?? []).flatMap((it, i) => {
          if (it.type === 'SERVICE' && !catalog.services.some((s) => s.code === it.serviceCode)) return [{ field: `items.${i}.serviceCode`, message: 'Unknown service code' }];
          if (it.type === 'AMC' && !catalog.amcPlans.some((p) => p.code === it.amcPlanCode || p.planCode === it.amcPlanCode)) return [{ field: `items.${i}.amcPlanCode`, message: 'Unknown AMC plan' }];
          if (it.type === 'PRODUCT' && !list.some((p) => p.id === it.productId)) return [{ field: `items.${i}.productId`, message: 'This AC is no longer available' }];
          return [];
        });
        if (details.length) return fail(res, 422, 'VALIDATION_ERROR', 'Request validation failed', details);
        // Like PYS (S14 R1): the same clientRequestId with the same content answers 200 with the first answer; with
        // other content it is refused 409 REQUEST_ALREADY_SENT, with no enquiry data.
        const { clientRequestId } = input;
        const fingerprint = JSON.stringify({ ...input, clientRequestId: undefined, externalReferenceId: undefined, consent: undefined, meta: undefined });
        const seen = clientRequestId ? sentByClientId.get(clientRequestId) : undefined;
        if (seen) {
          if (seen.fingerprint === fingerprint) return ok(res, seen.answer, 200);
          return fail(res, 409, 'REQUEST_ALREADY_SENT', 'This form was already sent. Please reload the page and try again.');
        }
        seq += 1;
        const trackingCode = input.kind === 'PRODUCT_ENQUIRY' ? 'ESS-ENQR-DEV3' : 'ESS-LOCL-DEV2';
        // A dealer or contact request lands in the admin inbox like on PYS (so "Sell on ESS" → inbox → seller can be
        // checked end to end). Requests with lines keep the sample data only.
        if (input.kind === 'SELLER_INTEREST' || input.kind === 'CONTACT') {
          const row = intake(100 + seq, { kind: input.kind, status: 'PENDING_REVIEW', contact: { name: input.contact?.name, phone: input.contact?.phone, email: input.contact?.email ?? null }, message: input.request?.message ?? null, hoursAgo: 0 });
          intakes.unshift({ ...row, id: randomUUID(), intakeNumber: `WEB-2026-LOCAL${seq}`, trackingCode, externalReferenceId: input.externalReferenceId ?? row.externalReferenceId });
        }
        const answer = { intakeNumber: `WEB-2026-LOCAL${seq}`, trackingCode, status: 'PENDING_REVIEW' };
        if (clientRequestId) sentByClientId.set(clientRequestId, { fingerprint, answer });
        return ok(res, answer, 201);
      }
      if (req.method === 'POST' && path === '/track') {
        // Test values: ESS-LOCL-DEV2 + 9876543210 finds the sample; 9999999999 is locked out.
        const { code, phone } = JSON.parse(body || '{}');
        if (phone === '9999999999') return fail(res, 429, 'TOO_MANY_ATTEMPTS', 'Too many attempts. Please try again in 30 minutes.');
        if (code === 'ESS-LOCL-DEV2' && phone === '9876543210') return ok(res, track);
        if (code === 'ESS-ENQR-DEV3' && phone === '9876543210') return ok(res, trackEnquiry);
        return fail(res, 404, 'NOT_FOUND', 'No request matches this tracking code and mobile number.');
      }
      return fail(res, 404, 'NOT_FOUND', 'Not found');
    });
  })
  .listen(PORT, () => console.log(`mock PYS on http://localhost:${PORT}`));
