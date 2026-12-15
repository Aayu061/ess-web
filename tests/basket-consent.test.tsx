// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import products from '../dev/fixtures/products.json';
import { lineKey } from '@/lib/basket';
import type { Product, SellerDisclosure } from '@/lib/pys/types';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  usePathname: () => '/enquiry',
  useSearchParams: () => new URLSearchParams(''),
}));

const { EnquiryFlow } = await import('@/components/enquiry/enquiry-flow');
const { ConsentFields } = await import('@/components/forms/consent-fields');
const { consentSellers, handoverIncludesEmail } = await import('@/lib/handover');

const fixture = ((products as { products?: Product[] }).products ?? (products as unknown as Product[])) as Product[];
const ESS_SELLER = fixture[0].seller;
const outSeller = (code: string, name: string): SellerDisclosure => ({ ...ESS_SELLER, code, name, legalName: name, isFirstParty: false });
const COOL = outSeller('OUT1', 'Cool Traders');
const ARCTIC = outSeller('OUT2', 'Arctic Dealers <b>x</b>');
const base = fixture[0];
const essA: Product = { ...base, id: 'ess-a', name: 'ESS Split AC', seller: ESS_SELLER };
const coolA: Product = { ...base, id: 'out-a', name: 'Cool Split AC', seller: COOL };
const coolB: Product = { ...base, id: 'out-b', name: 'Cool Window AC', seller: COOL };
const arcticA: Product = { ...base, id: 'arc-a', name: 'Arctic Tower AC', seller: ARCTIC };
const all = [essA, coolA, coolB, arcticA];

const saveList = (ids: string[]) =>
  localStorage.setItem('ess-enquiry', JSON.stringify({ v: 1, lines: ids.map((ref) => ({ key: lineKey('PRODUCT', ref), type: 'PRODUCT', ref, name: ref, quantity: 2 })) }));
const flow = (props: { shareEmail?: boolean } = {}) => render(<EnquiryFlow products={all} phone="+91 7977805245" {...props} />);
const consentBox = () => screen.getByRole('checkbox', { name: /I agree that/ });
const consentText = () => consentBox().closest('label')!.textContent ?? '';
const sellerList = () => screen.queryByRole('list', { name: 'Sellers in this enquiry' });
const sellerNames = () => (sellerList() ? within(sellerList()!).getAllByRole('listitem').map((li) => li.textContent) : []);
const fetchMock = vi.fn();

beforeEach(() => {
  localStorage.clear();
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('F5-05: the consent lists exactly the sellers in the basket and updates on removal', () => {
  it('names each outside seller once (two lines, one seller), ESS first', () => {
    saveList([coolA.id, arcticA.id, essA.id, coolB.id]);
    flow();
    expect(sellerNames()).toEqual(['Extreme Sales & Services', 'Arctic Dealers <b>x</b>', 'Cool Traders']);
    expect(consentText()).toContain('Cool Traders');
    expect(consentText()).toContain('Arctic Dealers <b>x</b>');
  });

  it('seller names are text, never markup', () => {
    saveList([arcticA.id]);
    const { container } = flow();
    expect(container.querySelector('b')).toBeNull();
  });

  it('removing a line updates the list; removing the last outside line restores the plain wording', () => {
    saveList([essA.id, coolA.id, arcticA.id]);
    flow();
    expect(sellerNames()).toHaveLength(3);
    act(() => fireEvent.click(screen.getByRole('button', { name: `Remove ${arcticA.name}` })));
    expect(sellerNames()).toEqual(['Extreme Sales & Services', 'Cool Traders']);
    expect(consentText()).not.toContain('Arctic');
    act(() => fireEvent.click(screen.getByRole('button', { name: `Remove ${coolA.name}` })));
    expect(sellerList()).toBeNull();
    expect(consentText()).not.toContain('Cool Traders');
    expect(consentText()).not.toMatch(/shares/);
  });

  it('only ESS products: the wording is unchanged and no seller list is shown', () => {
    saveList([essA.id]);
    flow();
    expect(sellerList()).toBeNull();
    expect(consentText()).toBe('I agree that Extreme Sales & Services may use these details to handle my request, as described in the Privacy notice.');
  });

  it('consentSellers: ESS first, then by name, deduplicated by code, unknown products skipped', () => {
    const lines = [coolA.id, 'gone', arcticA.id, essA.id, coolB.id].map((ref) => ({ ref }));
    expect(consentSellers(lines, all).map((s) => s.code)).toEqual(['ESS', 'OUT2', 'OUT1']);
  });
});

describe('F5-10: the consent names each shared item', () => {
  const NAMED = [/my name/i, /mobile number/i, /area/i, /city/i, /PIN code/i, /message/i, /ACs from this enquiry/i];

  it('with outside sellers: names the sellers, every shared item, and that the message goes to every seller', () => {
    saveList([essA.id, coolA.id]);
    flow({ shareEmail: false });
    const t = consentText();
    expect(t).toContain('Extreme Sales & Services');
    expect(t).toContain('Cool Traders');
    for (const re of NAMED) expect(t).toMatch(re);
    expect(t).toMatch(/product and quantity/i);
    expect(t).toMatch(/note on each AC/i);
    expect(t).toMatch(/message goes to every seller/i);
    expect(t).toMatch(/Privacy notice/);
  });

  it('never says the street address, landmark or tracking code is shared', () => {
    saveList([coolA.id]);
    flow({ shareEmail: false });
    expect(consentText()).not.toMatch(/street|address|landmark|tracking/i);
  });

  it('names the email only when PYS says it is shared', () => {
    saveList([coolA.id]);
    flow({ shareEmail: true });
    expect(consentText()).toMatch(/email/i);
    cleanup();
    flow({ shareEmail: false });
    expect(consentText()).not.toMatch(/email/i);
  });

  it('when PYS cannot be read (no flag), the email is named as shared', () => {
    saveList([coolA.id]);
    flow();
    expect(consentText()).toMatch(/email/i);
  });

  it('ConsentFields on its own keeps the old wording without sellers', () => {
    render(<ConsentFields value={{ privacy: false, marketing: false, hp: '' }} onChange={() => {}} />);
    expect(screen.queryByRole('list', { name: 'Sellers in this enquiry' })).toBeNull();
  });
});

describe('product list unreadable: the consent names the sellers in general (never too little)', () => {
  const unknown = (props: { shareEmail?: boolean } = {}) => render(<EnquiryFlow products={[]} productsKnown={false} phone="+91 7977805245" {...props} />);

  it('a saved AC line, products unknown: names ESS and the seller of each AC, every shared item, message to each seller', () => {
    saveList([coolA.id]);
    unknown({ shareEmail: false });
    const t = consentText();
    expect(t).toContain('Extreme Sales & Services');
    expect(t).toMatch(/the seller of each AC/i);
    for (const re of [/my name/i, /mobile number/i, /area/i, /city/i, /PIN code/i, /my message/i, /product and quantity/i, /note on each AC/i]) expect(t).toMatch(re);
    expect(t).toMatch(/message goes to each of those sellers/i);
    expect(t).not.toMatch(/email|street|address|landmark|tracking/i);
  });

  it('names the email when the flag is true or unknown', () => {
    saveList([coolA.id]);
    unknown();
    expect(consentText()).toMatch(/email/i);
  });

  it('Send stays enabled once consent is ticked (ESS-only enquiries are not blocked)', () => {
    saveList([coolA.id]);
    unknown();
    act(() => fireEvent.click(consentBox()));
    expect(screen.getByRole('button', { name: 'Send enquiry' }).getAttribute('aria-disabled')).not.toBe('true');
  });

  it('products known: the wording stays the specific one', () => {
    saveList([essA.id]);
    flow();
    expect(consentText()).not.toMatch(/the seller of each AC/i);
  });
});

describe('handoverIncludesEmail (the shared PYS constant, read safely)', () => {
  const good = (includeEmail: unknown) => ({ version: 1, body: { includeEmail, fields: ['name'] }, publishedAt: null });
  it('false only when the block is well formed and says false', () => {
    expect(handoverIncludesEmail(good(false))).toBe(false);
    expect(handoverIncludesEmail(good(true))).toBe(true);
  });
  it('missing or malformed: names the email as shared', () => {
    for (const b of [undefined, null, 'x', {}, { version: 1 }, { version: 1, body: null }, { version: 1, body: {} }, good('false'), good(0), good(undefined)]) {
      expect(handoverIncludesEmail(b)).toBe(true);
    }
  });
});

describe('F5-06: no consent, no Send', () => {
  const fill = () => {
    fireEvent.change(screen.getByLabelText(/^Your name/), { target: { value: 'Asha Rao' } });
    fireEvent.change(screen.getByLabelText(/^Mobile number/), { target: { value: '98765 43210' } });
    fireEvent.change(screen.getByLabelText(/^Area or locality/), { target: { value: 'Vashi Sector 17' } });
  };

  it('Send is marked unavailable until the box is ticked, and sends a clientRequestId when it is', async () => {
    saveList([coolA.id]);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ trackingCode: 'ESS-ENQR-0001', intakeNumber: 'WEB-7' }), { status: 200 }));
    flow({ shareEmail: false });
    const send = () => screen.getByRole('button', { name: 'Send enquiry' }) as HTMLButtonElement;
    expect(send().getAttribute('aria-disabled')).toBe('true');
    fill();
    expect(send().getAttribute('aria-disabled')).toBe('true');
    act(() => fireEvent.click(consentBox()));
    expect(send().getAttribute('aria-disabled')).not.toBe('true');
    act(() => fireEvent.click(consentBox()));
    expect(send().getAttribute('aria-disabled')).toBe('true');
    act(() => fireEvent.click(consentBox()));
    await act(async () => fireEvent.click(send()));
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.clientRequestId).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/);
  });

  it('Send stays focusable (not natively disabled) so keyboard and screen-reader users can reach it', () => {
    saveList([coolA.id]);
    flow({ shareEmail: false });
    const send = screen.getByRole('button', { name: 'Send enquiry' }) as HTMLButtonElement;
    expect(send.disabled).toBe(false);
    send.focus();
    expect(document.activeElement).toBe(send);
  });

  it('pressing Send without consent sends nothing, shows the consent error linked to the box, and moves focus to it', async () => {
    saveList([coolA.id]);
    flow({ shareEmail: false });
    fill();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send enquiry' })));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText('Please tick this box so we can handle your request.')).toBeTruthy();
    expect(consentBox().getAttribute('aria-describedby')).toBe('consent-error');
    expect(consentBox().getAttribute('aria-invalid')).toBe('true');
    expect(document.activeElement).toBe(consentBox());
    act(() => fireEvent.click(consentBox()));
    expect(screen.queryByText('Please tick this box so we can handle your request.')).toBeNull();
  });
});
