// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, screen, within } from '@testing-library/react';
import type { ReactElement } from 'react';

let answer: (path: string) => unknown = () => undefined;
const calls: string[] = [];
vi.mock('@/lib/seller/pys-seller', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/seller/pys-seller')>()),
  sellerRequest: async (_method: string, path: string) => {
    calls.push(path);
    return answer(path);
  },
}));

import ActivityPage from '@/app/seller/(panel)/activity/page';

const me = (status = 'ACTIVE') => ({ name: 'Owner', email: 'o@example.com', role: 'OWNER', seller: { id: 's', code: 'COOLCO', name: 'CoolCo', status }, mustChangePassword: false });
let n = 0;
const item = (action: string, extra: Record<string, unknown> = {}) => ({ id: `a${++n}`, at: '2026-12-20T09:45:00Z', who: 'ESS', name: null, action, subject: null, detail: null, ...extra });
const pys = (items: unknown[], opts: { status?: string; hasMore?: boolean } = {}) => {
  answer = (path) => (path === '/me' ? me(opts.status) : { items, page: 1, hasMore: opts.hasMore ?? false });
};
const show = async (search: Record<string, string> = {}) => render((await ActivityPage({ searchParams: Promise.resolve(search) })) as ReactElement);
const sentences = () => within(screen.getByRole('list', { name: 'Activity' })).getAllByRole('listitem').map((li) => li.querySelector('p')?.textContent);

afterEach(cleanup);

describe('the activity page', () => {
  it('has a sentence for every action', async () => {
    const you = { who: 'YOU' };
    pys([
      item('ESS_LISTING_DRAFTED', { ...you, subject: 'Blue AC' }),
      item('ESS_LISTING_SUBMITTED', { who: 'COLLEAGUE', name: 'Asha', subject: 'Blue AC' }),
      item('ESS_LISTING_WITHDRAWN', { who: 'COLLEAGUE', subject: null }),
      item('ESS_LISTING_APPROVED', { subject: 'Blue AC' }),
      item('ESS_LISTING_REJECTED', { subject: 'Blue AC' }),
      item('ESS_LISTING_CLOSED', { subject: 'Blue AC' }),
      item('ESS_PRODUCT_STOCK_SET', { ...you, subject: 'Blue AC', detail: '4' }),
      item('ESS_PRODUCT_TAKEN_DOWN', { subject: 'Blue AC' }),
      item('ESS_PRODUCT_PUT_BACK', { ...you, subject: 'Blue AC' }),
      item('ESS_ENQUIRY_HANDED_OVER', { subject: 'WEB-1' }),
      item('ESS_ENQUIRY_QUOTED', { ...you, subject: 'WEB-1', detail: '41500' }),
      item('ESS_ENQUIRY_REQUOTED', { ...you, subject: 'WEB-1', detail: '40000' }),
      item('ESS_ENQUIRY_CLOSED', { ...you, subject: 'WEB-1', detail: 'SOLD' }),
      item('ESS_ENQUIRY_CLOSED', { ...you, subject: 'WEB-2', detail: 'NOT_TAKEN' }),
      item('ESS_ENQUIRY_CUSTOMER_REMOVED', { subject: 'WEB-1' }),
      item('ESS_SELLER_STATUS_CHANGED', { detail: 'SUSPENDED' }),
      item('ESS_SELLER_STATUS_CHANGED', { detail: 'ACTIVE' }),
      item('ESS_SELLER_UPDATED', { detail: 'legalName, gstin' }),
      item('SELLER_CHANGE_REQUESTED', { ...you, detail: 'phone' }),
    ]);
    await show();
    expect(sentences()).toEqual([
      'You saved a draft of the listing "Blue AC".',
      'Asha sent the listing "Blue AC" for review.',
      'A colleague withdrew a listing.',
      'ESS approved the listing "Blue AC".',
      'ESS did not approve the listing "Blue AC".',
      'ESS closed the unsent draft of the listing "Blue AC".',
      'You set the stock of "Blue AC" to 4.',
      'ESS took "Blue AC" off the website.',
      'You put "Blue AC" back on the website.',
      'ESS passed enquiry WEB-1 to you.',
      'You sent a price of ₹41,500 for enquiry WEB-1.',
      'You changed the price to ₹40,000 for enquiry WEB-1.',
      'You marked enquiry WEB-1 as sold.',
      'You marked enquiry WEB-2 as not taken.',
      'ESS removed the customer details from enquiry WEB-1.',
      'ESS suspended your seller account.',
      'ESS made your seller account active.',
      'ESS changed your company details: legal name, GSTIN.',
      'You asked ESS to change your company details: phone.',
    ]);
  });

  it('has a sentence for the account actions', async () => {
    pys([item('SELLER_CHANGE_REJECTED', { detail: 'address' }), item('SELLER_USER_INVITED'), item('SELLER_ACCESS_REISSUED'), item('SELLER_USER_REVOKED'), item('SELLER_PASSWORD_SET', { who: 'YOU' })]);
    await show();
    expect(sentences()).toEqual([
      'ESS did not make the change you asked for: address.',
      'ESS invited a user to your account.',
      'ESS sent a new sign-in link to a user.',
      'ESS removed a user from your account.',
      'You set a password.',
    ]);
  });

  it('skips an action it does not know', async () => {
    pys([item('SOMETHING_NEW', { subject: 'secret' }), item('SELLER_USER_INVITED'), item('constructor')]);
    const { container } = await show();
    expect(sentences()).toEqual(['ESS invited a user to your account.']);
    expect(container.textContent).not.toContain('secret');
  });

  it('shows markup in a name or subject as text', async () => {
    pys([item('ESS_LISTING_APPROVED', { subject: '<a href="//x">x</a>' })]);
    const { container } = await show();
    expect(container.querySelector('li a')).toBeNull();
    expect(sentences()).toEqual(['ESS approved the listing "<a href="//x">x</a>".']);
  });

  it('says from when staff actions are listed, and has an empty text', async () => {
    pys([]);
    await show();
    expect(screen.getByText('Actions by ESS are listed from the day this page started.')).toBeTruthy();
    expect(screen.getByText('Nothing is listed here yet.')).toBeTruthy();
  });

  it('is readable while suspended, and pages with full loads', async () => {
    pys([item('SELLER_USER_INVITED')], { status: 'SUSPENDED', hasMore: true });
    await show({ page: '2' });
    expect(calls).toContain('/activity?page=2');
    expect(screen.getByRole('note').textContent).toContain('Your seller account is suspended.');
    expect(screen.queryByRole('button')).toBeNull();
    const pager = within(screen.getByRole('navigation', { name: 'Activity pages' }));
    expect(pager.getByRole('link', { name: 'Next' }).getAttribute('href')).toBe('/seller/activity?page=3');
  });
});
