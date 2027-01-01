// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { renderToString } from 'react-dom/server';
import { AcModelList } from '@/components/shop/ac-model-list';
import { AC_MODELS, acModelPriceHref } from '@/lib/ac-models';

afterEach(cleanup);

const cards = () => within(screen.getByRole('list', { name: 'AC models' })).queryAllByRole('listitem').filter((li) => li.parentElement?.getAttribute('aria-label') === 'AC models');
const count = () => screen.getByRole('status').textContent;
const choose = (label: string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const search = (value: string) => fireEvent.change(screen.getByLabelText('Search by model number'), { target: { value } });

describe('the AC model list', () => {
  it('has every model and its link in the server HTML, with only the first 12 showing', () => {
    const box = document.createElement('div');
    box.innerHTML = renderToString(<AcModelList models={AC_MODELS} />);
    const links = [...box.querySelectorAll('a')].map((a) => a.getAttribute('href'));
    expect(links).toEqual(AC_MODELS.map((m) => acModelPriceHref(m).replace('&', '&')));
    expect(box.querySelectorAll('[aria-label="AC models"] > li')).toHaveLength(85);
    expect(box.querySelectorAll('[aria-label="AC models"] > li[hidden]')).toHaveLength(73);
  });

  it('shows the facts of a model on its card, with a button named after the model, and no price or photo', () => {
    const { container } = render(<AcModelList models={AC_MODELS} />);
    const first = AC_MODELS[0];
    const card = cards()[0];
    for (const text of [first.brand, first.model, '1.2 ton', '2 star', 'Split', 'Non-inverter']) expect(within(card).getByText(text)).toBeTruthy();
    const link = within(card).getByRole('link', { name: `Ask for a price: ${first.brand} ${first.model}, 1.2 ton, 2 star` });
    expect(link.textContent).toBe('Ask for a price');
    expect(link.getAttribute('href')).toBe(`/contact?topic=new-ac&model=${first.id}#msg`);
    expect(container.querySelector('img')).toBeNull();
    expect(container.textContent).not.toMatch(/₹|GST|in stock|seller|vendor|marketplace|coming soon/i);
  });

  it('shows the uploaded photo of a model that has one, and the drawing again when the photo is gone', () => {
    const photo = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/ess-product-photos/2026-12-31/9d3f6a52-4f0c-4a45-9a49-2b7f9b0c1d11.png';
    render(<AcModelList models={[{ ...AC_MODELS[0], photo }, AC_MODELS[1]]} />);
    const img = cards()[0].querySelector('img')!;
    expect(decodeURIComponent(img.src)).toContain(photo);
    expect(cards()[1].querySelector('img')).toBeNull();
    fireEvent.error(img);
    expect(cards()[0].querySelector('img')).toBeNull();
    expect(cards()[0].querySelector('svg')).toBeTruthy();
  });

  it('leaves the stars out when the model has none', () => {
    render(<AcModelList models={AC_MODELS} />);
    const none = AC_MODELS.find((m) => m.stars === null)!;
    search(none.model);
    expect(within(cards()[0]).queryByText(/star$/)).toBeNull();
  });

  it('adds 12 more with "Show more", moves to the first new one, and drops the button at the end', () => {
    render(<AcModelList models={AC_MODELS} />);
    expect(count()).toBe('85 ACs');
    expect(cards()).toHaveLength(12);
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(cards()).toHaveLength(24);
    expect(document.activeElement).toBe(within(cards()[12]).getByRole('link'));
    for (let i = 0; i < 6; i++) fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    expect(cards()).toHaveLength(85);
    expect(screen.queryByRole('button', { name: 'Show more' })).toBeNull();
  });

  it('filters by brand, size, stars and type, starts again at 12, and clears', () => {
    render(<AcModelList models={AC_MODELS} />);
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: 'Show more' }));
    choose('Brand', 'Voltas');
    const voltas = AC_MODELS.filter((m) => m.brand === 'Voltas');
    expect(count()).toBe(`${voltas.length} ACs`);
    expect(cards()).toHaveLength(12);
    choose('Type', 'window');
    expect(count()).toBe('3 ACs');
    choose('Size', 'upto1');
    expect(count()).toBe('1 AC');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(count()).toBe('85 ACs');
    // The button is gone: the keyboard carries on at the result count, not at the top of the page.
    expect(document.activeElement).toBe(screen.getByRole('status'));
    expect((screen.getByLabelText('Brand') as HTMLSelectElement).value).toBe('');
    choose('Star rating', '5');
    expect(count()).toBe(`${AC_MODELS.filter((m) => m.stars === 5).length} ACs`);
    expect(within(screen.getByLabelText('Star rating')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Any', '3 star', '4 star', '5 star']);
    expect(within(screen.getByLabelText('Size')).getAllByRole('option').map((o) => o.textContent)).toEqual(['Any size', 'Up to 1 ton', 'Over 1 and under 2 ton', '2 ton and above']);
  });

  it('searches the model number, and offers another AC when nothing matches', () => {
    render(<AcModelList models={AC_MODELS} />);
    search('ms agz13vf');
    expect(count()).toBe('1 AC');
    search('zzzz');
    expect(count()).toBe('0 ACs');
    expect(screen.queryByRole('link', { name: /Ask for a price/ })).toBeNull();
    expect(screen.getByRole('link', { name: 'Ask us about another AC' }).getAttribute('href')).toBe('/contact?topic=new-ac#msg');
    fireEvent.click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(count()).toBe('85 ACs');
    expect(screen.queryByRole('link', { name: 'Ask us about another AC' })).toBeNull();
  });

  it('tells apart the sizes and ratings sold under one model number', () => {
    render(<AcModelList models={AC_MODELS} />);
    search('rwm he13sg');
    expect(screen.getAllByRole('link', { name: /Ask for a price/ }).map((l) => l.getAttribute('aria-label'))).toEqual([
      'Ask for a price: Akabishi RWM-HE13SG, 1 ton, 3 star',
      'Ask for a price: Akabishi RWM-HE13SG, 1.5 ton, 2 star',
      'Ask for a price: Akabishi RWM-HE13SG, 1.5 ton, 3 star',
    ]);
  });

  it('keeps the filters out of the address', () => {
    render(<AcModelList models={AC_MODELS} />);
    choose('Brand', 'Voltas');
    search('sac');
    expect(window.location.search).toBe('');
  });
});
