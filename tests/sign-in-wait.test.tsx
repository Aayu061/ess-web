// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';

// S14 R2.5: PYS may be asleep, so the forms that ask it first can wait up to a minute.

const { serverAction } = vi.hoisted(() => ({ serverAction: vi.fn() }));
vi.mock('@/app/admin/actions/auth', () => ({ signIn: serverAction, sendReset: serverAction, devSignIn: vi.fn(), setNewPassword: vi.fn() }));
vi.mock('@/app/seller/actions/auth', () => ({ sellerSignIn: serverAction, setSellerPassword: vi.fn(), verifyWelcomeLink: vi.fn() }));

import { LoginForm, ResetRequestForm } from '@/components/admin/auth-forms';
import { SellerLoginForm } from '@/components/seller/seller-forms';

const NOTE = 'This can take up to a minute.';
let answer: (state: { error?: string }) => void = () => undefined;

beforeEach(() => {
  vi.useFakeTimers();
  serverAction.mockReset();
  serverAction.mockImplementation(() => new Promise((resolve) => (answer = resolve)));
});
afterEach(async () => {
  // React ties running form actions together: one left without an answer would hold up the next test.
  await act(async () => answer({}));
  cleanup();
  vi.useRealTimers();
});

const wait = (ms: number) => act(async () => void (await vi.advanceTimersByTimeAsync(ms)));
const email = () => screen.getByLabelText(/^Email/) as HTMLInputElement;

const forms = [
  ['staff sign-in', <LoginForm key="a" configured next={null} />, 'Sign in'],
  ['staff reset', <ResetRequestForm key="r" configured expired={false} />, 'Send me a link'],
  ['seller sign-in', <SellerLoginForm key="s" configured next={null} />, 'Sign in'],
] as const;

describe.each(forms)('%s', (_name, element, button) => {
  async function send() {
    fireEvent.change(email(), { target: { value: 'a@b.example' } });
    const password = screen.queryByLabelText(/^Password/);
    if (password) fireEvent.change(password, { target: { value: 'pw-pw-pw-pw-1' } });
    email().focus();
    await act(async () => void fireEvent.click(screen.getByRole('button', { name: button })));
    expect(serverAction).toHaveBeenCalled();
  }

  it('says after 5 seconds that it can take a minute, politely, and moves no focus', async () => {
    const { container } = render(element);
    const region = container.querySelector('[aria-live="polite"]')!;
    expect(region.textContent).toBe(''); // there from the start, so a screen reader hears the change
    await send();
    await wait(4_900);
    expect(screen.queryByText(NOTE)).toBeNull();
    await wait(200);
    expect(region.textContent).toBe(NOTE);
    expect(document.activeElement).toBe(email());
  });

  it('takes the note away when the answer comes, and starts at zero the next time', async () => {
    render(element);
    await send();
    await wait(6_000);
    expect(screen.getByText(NOTE)).toBeTruthy();
    await act(async () => answer({ error: 'Email or password is wrong.' }));
    expect(screen.queryByText(NOTE)).toBeNull();
    expect(screen.getByRole('alert').textContent).toBe('Email or password is wrong.');
    expect(email().value).toBe('a@b.example');
    await send();
    expect(screen.queryByText(NOTE)).toBeNull();
    await wait(4_900);
    expect(screen.queryByText(NOTE)).toBeNull();
    await wait(200);
    expect(screen.getByText(NOTE)).toBeTruthy();
  });

  it('leaves no timer behind when the form goes away', async () => {
    const clear = vi.spyOn(globalThis, 'clearTimeout');
    const set = vi.spyOn(globalThis, 'setTimeout');
    const { unmount } = render(element);
    await send();
    const at = set.mock.calls.findIndex(([, ms]) => ms === 5_000);
    expect(at).toBeGreaterThanOrEqual(0);
    unmount();
    expect(clear).toHaveBeenCalledWith(set.mock.results[at].value);
  });
});

it('the pages whose actions wait for PYS allow 90 seconds', async () => {
  const pages = await Promise.all([import('@/app/admin/(auth)/login/page'), import('@/app/admin/(auth)/reset/page'), import('@/app/seller/(auth)/login/page')]);
  for (const page of pages) expect((page as { maxDuration?: number }).maxDuration).toBe(90);
});
