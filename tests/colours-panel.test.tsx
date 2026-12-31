// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';

vi.mock('next/navigation', () => ({ usePathname: () => '/admin' }));

import { PortalShell } from '@/components/shell/portal-shell';
import { ThemeSwitch } from '@/components/theme/theme-switch';
import { adminMenu } from '@/lib/shell/menu';

beforeEach(() => {
  localStorage.clear();
  document.documentElement.removeAttribute('data-palette');
  document.documentElement.removeAttribute('data-menu');
  document.documentElement.setAttribute('data-theme', 'light');
  // jsdom has no modal dialogs.
  HTMLDialogElement.prototype.showModal = function () {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function () {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});
afterEach(cleanup);

function open() {
  const view = render(
    <>
      <PortalShell area="admin" groups={adminMenu(['ESS_ADMIN'])} title="ESS office" person={{ name: 'Asha Patel', detail: 'ESS Admin' }} signOut={null}>
        <p>Page body</p>
      </PortalShell>
      <ThemeSwitch />
    </>,
  );
  const profile = view.container.querySelector('summary')!;
  fireEvent.click(profile);
  fireEvent.click(screen.getByRole('button', { name: 'Colours' }));
  return { profile, dialog: view.container.querySelector('dialog')!, ...view };
}

describe('Colours panel', () => {
  it('opens with its words and the five colours, Sky chosen', () => {
    const { dialog } = open();
    expect(dialog.hasAttribute('open')).toBe(true);
    expect(screen.getByRole('dialog', { name: 'Colours' }).textContent).toContain('Choose what is easiest on your eyes. Only you see this change, on this device.');
    for (const name of ['Sky', 'Aqua and orange', 'Navy menu', 'Leaf green', 'Lilac', 'Day', 'Night']) expect(screen.getByRole('radio', { name })).toBeTruthy();
    expect((screen.getByRole('radio', { name: 'Sky' }) as HTMLInputElement).checked).toBe(true);
    expect((screen.getByRole('radio', { name: 'Day' }) as HTMLInputElement).checked).toBe(true);
  });

  it('choosing Leaf green changes data-palette at once and names the choice', async () => {
    open();
    fireEvent.click(screen.getByRole('radio', { name: 'Leaf green' }));
    expect(document.documentElement.getAttribute('data-palette')).toBe('leaf');
    expect(localStorage.getItem('ess-palette')).toBe('leaf');
    await waitFor(() => expect((screen.getByRole('radio', { name: 'Leaf green' }) as HTMLInputElement).checked).toBe(true));
    expect(screen.getByRole('status').textContent).toBe('Leaf green, day');
  });

  it('Day or night uses ess-theme, so the public day/night switch agrees', async () => {
    open();
    fireEvent.click(screen.getByRole('radio', { name: 'Night' }));
    expect(localStorage.getItem('ess-theme')).toBe('dark');
    expect(document.documentElement.getAttribute('data-theme')).toBe('dark');
    await waitFor(() => expect(screen.getByRole('button', { name: 'Switch to day mode', hidden: true })).toBeTruthy());
  });

  it('Back to ESS colours gives Sky and Day', async () => {
    const { dialog, profile } = open();
    fireEvent.click(screen.getByRole('radio', { name: 'Lilac' }));
    fireEvent.click(screen.getByRole('radio', { name: 'Night' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to ESS colours' }));
    expect(document.documentElement.getAttribute('data-palette')).toBe('sky');
    expect(document.documentElement.getAttribute('data-theme')).toBe('light');
    expect(localStorage.getItem('ess-palette')).toBeNull();
    expect(localStorage.getItem('ess-theme')).toBeNull();
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(profile);
  });

  it('Escape closes and focus returns to the profile button', () => {
    const { dialog, profile } = open();
    fireEvent.keyDown(screen.getByRole('radio', { name: 'Sky' }), { key: 'Escape' });
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(profile);
  });

  it.each(['Done', 'Close'])('%s closes it', (name) => {
    const { dialog, profile } = open();
    fireEvent.click(screen.getByRole('button', { name }));
    expect(dialog.hasAttribute('open')).toBe(false);
    expect(document.activeElement).toBe(profile);
  });
});
