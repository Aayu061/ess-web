// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { renderToString } from 'react-dom/server';
import { AC_MODELS, type AcModel } from '@/lib/ac-models';

// The website side of the admin's AC list: /shop, the home teaser and the contact prefill.

const { pysRequest } = vi.hoisted(() => ({ pysRequest: vi.fn() }));
vi.mock('@/lib/pys/client', async (orig) => ({ ...(await orig<typeof import('@/lib/pys/client')>()), pysRequest }));
vi.mock('next/cache', () => ({ cacheLife: () => {}, cacheTag: () => {} }));
vi.mock('next/navigation', async (orig) => ({ ...(await orig<typeof import('next/navigation')>()), usePathname: () => '/shop' }));
vi.mock('@/lib/env', () => ({ serverEnv: () => ({ SITE_URL: 'http://localhost' }) }));

const M = (over: Partial<AcModel>): AcModel => ({ id: 'x', brand: 'Voltas', model: 'X1', ton: 1.5, stars: 3, type: 'split', inverter: true, ...over });
const SHOWN = M({ id: 'shown-1', model: 'SHOWN-1', type: 'cassette' });
const FLOOR = M({ id: 'floor-1', brand: 'Blue Star', model: 'FLOOR-1', type: 'floor' });
const HIDDEN = M({ id: 'hidden-1', model: 'HIDDEN-1', type: 'window', hidden: true });
let block: unknown;

beforeEach(() => {
  block = { models: [SHOWN, FLOOR, HIDDEN] };
  pysRequest.mockReset().mockImplementation(async (_m: string, path: string) => {
    if (path.startsWith('/content')) return { blocks: path.includes('shop.ac-models') ? { 'shop.ac-models': { body: block } } : {} };
    if (path === '/areas') return { areas: [] };
    throw new Error('not here');
  });
});
afterEach(() => {
  cleanup();
  window.history.replaceState(null, '', '/');
});

const cardNames = () => within(screen.getByRole('list', { name: 'AC models' })).getAllByRole('heading', { level: 3 }).map((h) => h.textContent);

async function shop() {
  const { default: ShopPage } = await import('@/app/(site)/shop/page');
  const page = (await ShopPage()) as ReactElement;
  return render(await (page.type as (p: unknown) => Promise<ReactElement>)(page.props));
}

describe('/shop', () => {
  it('shows the published list without the hidden rows, with the new types', async () => {
    const { container } = await shop();
    expect(cardNames()).toEqual(['SHOWN-1', 'FLOOR-1']);
    expect(container.textContent).not.toContain('HIDDEN-1');
    expect(screen.getByText('Cassette', { selector: 'li' })).toBeTruthy();
    expect(screen.getByText('Floor-standing', { selector: 'li' })).toBeTruthy();
    const options = within(screen.getByLabelText('Type')).getAllByRole('option');
    expect(options.map((o) => o.textContent)).toEqual(['Any', 'Cassette', 'Floor-standing']);
    expect(within(screen.getByLabelText('Brand')).getAllByRole('option').map((o) => o.textContent)).toEqual(['All brands', 'Blue Star', 'Voltas']);
    fireEvent.change(screen.getByLabelText('Type'), { target: { value: 'floor' } });
    expect(cardNames()).toEqual(['FLOOR-1']);
  });

  it.each([
    ['is missing', () => pysRequest.mockResolvedValue({ blocks: {} })],
    ['is broken', () => (block = { nothing: true })],
    ['cannot be read', () => pysRequest.mockRejectedValue(new Error('asleep'))],
  ])('shows the built-in list when the block %s', async (_n, arrange) => {
    arrange();
    await shop();
    expect(screen.getByRole('status').textContent).toBe(`${AC_MODELS.length} ACs`);
  });
});

describe('home teaser', () => {
  it('draws only the types in the shown list', async () => {
    const { NewAcTeaser } = await import('@/components/home/new-ac-teaser');
    render(<NewAcTeaser models={[SHOWN, FLOOR]} />);
    const tiles = within(screen.getByRole('list', { name: 'AC types in our list' })).getAllByRole('listitem');
    expect(tiles.map((li) => li.textContent)).toEqual(['Cassette', 'Floor-standing']);
  });
});

describe('contact page prefill', () => {
  async function contact() {
    const { default: ContactPage } = await import('@/app/(site)/contact/page');
    return (await ContactPage()) as ReactElement;
  }
  const box = () => screen.getByLabelText(/^Message/) as HTMLTextAreaElement;

  it('names a shown model of the published list', async () => {
    window.history.replaceState(null, '', '/contact?topic=new-ac&model=floor-1');
    render(await contact());
    await waitFor(() => expect(box().value).toBe('New AC Enquiry\n\nPlease send me a price for: Blue Star FLOOR-1 (1.5 ton, 3 star, Floor-standing, Inverter)\n'));
  });

  it.each(['hidden-1', AC_MODELS[0].id, '__proto__', 'constructor'])('does not take %s', async (id) => {
    window.history.replaceState(null, '', `/contact?topic=new-ac&model=${id}`);
    render(await contact());
    await new Promise((r) => setTimeout(r, 20));
    expect(box().value).toBe('New AC Enquiry\n\n');
  });

  it('sends the page no hidden model', async () => {
    expect(renderToString(await contact())).not.toContain('HIDDEN-1');
  });
});
