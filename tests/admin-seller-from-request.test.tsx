// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import type { ReactElement } from 'react';

// Add a seller from a dealer request (S14 R1 Task 12b). The real server action runs, so these tests show
// exactly what reaches PYS.

const adminRequest = vi.fn<(method: string, path: string, body?: unknown) => Promise<unknown>>();
vi.mock('@/lib/admin/pys-admin', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/lib/admin/pys-admin')>()),
  adminRequest: (method: string, path: string, body?: unknown) => adminRequest(method, path, body),
  getMe: async () => ({ roles: ['ESS_ADMIN'], isPysAdmin: false, name: 'Test Admin', email: 'a@example.com' }),
}));
vi.mock('next/cache', () => ({ updateTag: vi.fn(), revalidatePath: vi.fn() }));
const router = { replace: vi.fn(), refresh: vi.fn(), push: vi.fn() };
class Redirected extends Error {
  constructor(public url: string) {
    super(`redirect ${url}`);
  }
}
const redirect = vi.fn((url: string) => {
  throw new Redirected(url);
});
vi.mock('next/navigation', () => ({
  useRouter: () => router,
  usePathname: () => '/admin/sellers/new',
  redirect: (url: string) => redirect(url),
  notFound: () => {
    throw new Error('not found');
  },
  unstable_rethrow: (err: unknown) => {
    if (err instanceof Redirected) throw err;
  },
}));
vi.mock('next/headers', () => ({ headers: async () => new Headers({ 'x-ess-admin-path': '/admin/sellers/new' }) }));

import { PysError } from '@/lib/pys/client';
import { AdminForbiddenError } from '@/lib/admin/pys-admin';
import { NewSellerScreen } from '@/components/admin/sellers-view';

const INTAKE = '3f1c2a4e-8b7d-4c11-9a52-6d0e5b7a1c90';
const PREFILL = {
  intakeId: INTAKE,
  intakeNumber: 'WEB-2026-000042',
  status: 'PENDING_REVIEW',
  contact: { name: 'Ravi Kumar', phone: '+91 98765 43210', email: 'ravi@dealer.example' },
  message: 'We sell ACs in Pune.\nGSTIN 27AAPFU0939F1ZV <b>x</b>',
};

const screenFor = async (searchParams: Record<string, string>): Promise<ReactElement> => <>{await NewSellerScreen({ searchParams: Promise.resolve(searchParams) })}</>;
const type = (label: RegExp | string, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });

beforeEach(() => {
  adminRequest.mockReset();
  redirect.mockClear();
  vi.spyOn(console, 'error').mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('New seller from a dealer request', () => {
  it('loads the request, pre-fills only phone and email, and shows the request as plain text', async () => {
    adminRequest.mockResolvedValueOnce(PREFILL);
    const { container } = render(await screenFor({ fromRequest: INTAKE }));
    expect(adminRequest).toHaveBeenCalledWith('GET', `/sellers/from-request/${INTAKE}`, undefined);
    expect((screen.getByLabelText('Phone') as HTMLInputElement).value).toBe('+91 98765 43210');
    expect((screen.getByLabelText('Email') as HTMLInputElement).value).toBe('ravi@dealer.example');
    for (const l of [/^Seller code/, /^Legal name/, 'Trade name', 'GSTIN', 'Address']) {
      expect((screen.getByLabelText(l) as HTMLInputElement).value).toBe('');
    }
    expect(screen.getByText('WEB-2026-000042', { exact: false })).toBeTruthy();
    expect(screen.getByText('Ravi Kumar')).toBeTruthy();
    const msg = screen.getByText(/We sell ACs in Pune/);
    expect(msg.textContent).toContain('<b>x</b>');
    expect(msg.className).toMatch(/whitespace-pre/);
    expect(container.querySelector('b')).toBeNull();
  });

  it('submits to the from-request route with the form body and never sends the intake id in the body', async () => {
    adminRequest.mockResolvedValueOnce(PREFILL);
    render(await screenFor({ fromRequest: INTAKE }));
    type(/^Seller code/, 'ravi-ac');
    type(/^Legal name/, 'Ravi Air Conditioning');
    adminRequest.mockReset();
    adminRequest.mockResolvedValueOnce({ id: 'a3a3a3a3-0000-4000-8000-000000000001' });
    fireEvent.click(screen.getByRole('button', { name: 'Add seller' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledTimes(1));
    const [method, path, body] = adminRequest.mock.calls[0]!;
    expect(method).toBe('POST');
    expect(path).toBe(`/sellers/from-request/${INTAKE}`);
    expect(body).toMatchObject({ sellerCode: 'RAVI-AC', legalName: 'Ravi Air Conditioning', phone: '+91 98765 43210', email: 'ravi@dealer.example' });
    expect(Object.keys(body as object)).not.toContain('fromIntakeId');
    expect(JSON.stringify(body)).not.toContain(INTAKE);
    await waitFor(() => expect(redirect).toHaveBeenCalledWith('/admin/sellers/a3a3a3a3-0000-4000-8000-000000000001?added=1'));
  });

  it('a duplicate GSTIN asks first, then resends to the same route with the confirmation', async () => {
    adminRequest.mockResolvedValueOnce(PREFILL);
    render(await screenFor({ fromRequest: INTAKE }));
    type(/^Seller code/, 'ravi-ac');
    type(/^Legal name/, 'Ravi Air Conditioning');
    type('GSTIN', '27AAPFU0939F1ZV');
    adminRequest.mockReset();
    adminRequest.mockRejectedValueOnce(new PysError(409, 'DUPLICATE_GSTIN', 'dup', { sellerCodes: ['OTHER'] }));
    fireEvent.click(screen.getByRole('button', { name: 'Add seller' }));
    const saveAnyway = await screen.findByRole('button', { name: 'Save anyway' });
    await waitFor(() => expect((saveAnyway as HTMLButtonElement).disabled).toBe(false));
    adminRequest.mockReset();
    adminRequest.mockResolvedValueOnce({ id: 'a3a3a3a3-0000-4000-8000-000000000001' });
    fireEvent.click(saveAnyway);
    await waitFor(() => expect(adminRequest).toHaveBeenCalledTimes(1));
    expect(adminRequest.mock.calls[0]![1]).toBe(`/sellers/from-request/${INTAKE}`);
    expect(adminRequest.mock.calls[0]![2]).toMatchObject({ confirmDuplicateGstin: true });
  });

  it('shows PYS own words when the submit is refused as 409, in the form', async () => {
    adminRequest.mockResolvedValueOnce(PREFILL);
    render(await screenFor({ fromRequest: INTAKE }));
    type(/^Seller code/, 'ravi-ac');
    type(/^Legal name/, 'Ravi Air Conditioning');
    adminRequest.mockReset();
    adminRequest.mockRejectedValueOnce(new PysError(409, 'INTAKE_ALREADY_CONVERTED', 'A seller was already created from this request'));
    fireEvent.click(screen.getByRole('button', { name: 'Add seller' }));
    expect(await screen.findByText('A seller was already created from this request')).toBeTruthy();
  });

  it('a 409 on load shows the PYS message and a link back to Requests, with no form', async () => {
    adminRequest.mockRejectedValueOnce(new PysError(409, 'INTAKE_ALREADY_CONVERTED', 'A seller was already created from this request'));
    render(await screenFor({ fromRequest: INTAKE }));
    expect(screen.getByText('A seller was already created from this request')).toBeTruthy();
    expect(screen.getByRole('link', { name: /Requests/ }).getAttribute('href')).toBe('/admin/requests');
    expect(screen.queryByRole('form')).toBeNull();
    expect(screen.queryByLabelText(/^Legal name/)).toBeNull();
  });

  it('a 404 on load shows the PYS message and no form', async () => {
    adminRequest.mockRejectedValueOnce(new PysError(404, 'NOT_FOUND', 'Request not found'));
    render(await screenFor({ fromRequest: INTAKE }));
    expect(screen.getByText('Request not found')).toBeTruthy();
    expect(screen.queryByLabelText(/^Legal name/)).toBeNull();
  });

  it('a non-admin (PYS 403) goes to the no-access page', async () => {
    adminRequest.mockRejectedValueOnce(new AdminForbiddenError());
    await expect(screenFor({ fromRequest: INTAKE })).rejects.toMatchObject({ url: '/admin/no-access' });
  });

  it.each(['not-a-uuid', '', '12345', `${INTAKE}x`])('ignores an invalid fromRequest (%j): the normal page, no PYS call', async (bad) => {
    render(await screenFor({ fromRequest: bad }));
    expect(adminRequest).not.toHaveBeenCalled();
    expect((screen.getByLabelText('Phone') as HTMLInputElement).value).toBe('');
    expect(screen.getByRole('heading', { name: 'Add a seller' })).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/^Seller code/), { target: { value: 'acme' } });
    fireEvent.change(screen.getByLabelText(/^Legal name/), { target: { value: 'Acme Traders Private Limited' } });
    adminRequest.mockResolvedValueOnce({ id: 'a3a3a3a3-0000-4000-8000-000000000001' });
    fireEvent.click(screen.getByRole('button', { name: 'Add seller' }));
    await waitFor(() => expect(adminRequest).toHaveBeenCalledTimes(1));
    expect(adminRequest.mock.calls[0]![1]).toBe('/sellers');
  });
});
