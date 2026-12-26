// @vitest-environment jsdom
import { Activity } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { fixtureCatalog } from './helpers/catalog';
import { lineKey } from '@/lib/basket';
import { formatInr } from '@/lib/format';

const replace = vi.fn();
let search = '';
vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace }),
  usePathname: () => '/book',
  useSearchParams: () => new URLSearchParams(search),
}));

// The signed-in customer's details (S11b): nobody is signed in unless a test says so.
const { bookingPrefill } = vi.hoisted(() => ({ bookingPrefill: vi.fn() }));
vi.mock('@/app/(site)/book/actions', () => ({ bookingPrefill }));

const { BookFlow } = await import('@/components/book/book-flow');
const fetchMock = vi.fn();

const saveBasket = (lines: Array<{ type: 'SERVICE' | 'AMC'; ref: string; name: string }>) =>
  localStorage.setItem('ess-basket', JSON.stringify({ v: 1, lines: lines.map((l) => ({ ...l, key: lineKey(l.type, l.ref), quantity: 1 })) }));
const saved = () => JSON.parse(localStorage.getItem('ess-basket') ?? '{"lines":[]}');
const flow = () => render(<BookFlow catalog={fixtureCatalog} phone="+91 7977805245" />);
const type = (label: string | RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const click = (name: string | RegExp) => act(() => fireEvent.click(screen.getByRole('button', { name })));

async function fillAndSend() {
  click('Continue');
  type(/^Flat, building and street/, '12 Sea View, Chembur');
  click('Continue');
  type(/^Your name/, 'Asha Rao');
  type(/^Mobile number/, '+91 98765 43210');
  act(() => fireEvent.click(screen.getByRole('checkbox', { name: /I agree that/ })));
  await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send request' })));
}

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  search = '';
  replace.mockReset();
  fetchMock.mockReset();
  bookingPrefill.mockReset().mockResolvedValue(null);
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('BookFlow', () => {
  it('adds the service from a "Book this" link once and tidies the address', () => {
    search = 'service=SVC-DIAG';
    flow();
    expect(saved().lines).toHaveLength(1);
    expect(saved().lines[0]).toMatchObject({ type: 'SERVICE', ref: 'SVC-DIAG', quantity: 1 });
    expect(replace).toHaveBeenCalledWith('/book', { scroll: false });
    expect(screen.getByText('Diagnosis visit')).toBeTruthy();
  });

  it('does not add a second one when the item is already saved', () => {
    saveBasket([{ type: 'SERVICE', ref: 'SVC-DIAG', name: 'Diagnosis visit' }]);
    search = 'service=SVC-DIAG';
    flow();
    expect(saved().lines).toHaveLength(1);
    expect(saved().lines[0].quantity).toBe(1);
  });

  it('sends AC links to the enquiry page', () => {
    search = 'product=nlbvy46fALr4txUIZfqr';
    flow();
    expect(replace).toHaveBeenCalledWith('/enquiry?product=nlbvy46fALr4txUIZfqr', { scroll: false });
  });

  it('blocks a split-only AMC plan chosen for a window AC until the AC type is changed', () => {
    saveBasket([{ type: 'AMC', ref: 'SAMC-1', name: 'Semi-Comprehensive AMC (Non-Inverter Split)' }]);
    flow();
    const name = 'Semi-Comprehensive AMC (Non-Inverter Split)';
    act(() => fireEvent.change(screen.getByRole('combobox', { name: `AC type for ${name}` }), { target: { value: 'WINDOW' } }));
    expect(screen.getByText(/This plan is not for this AC type/)).toBeTruthy();
    expect(screen.getByText(/1 AMC plan is not for the AC type chosen/)).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
    act(() => fireEvent.change(screen.getByRole('combobox', { name: `AC type for ${name}` }), { target: { value: 'SPLIT' } }));
    expect(screen.queryByText(/This plan is not for this AC type/)).toBeNull();
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('blocks things that are no longer offered until they are removed', () => {
    saveBasket([
      { type: 'SERVICE', ref: 'SVC-NOPE', name: 'Old service' },
      { type: 'SERVICE', ref: 'SVC-JET-WASH', name: 'Jet wash' },
    ]);
    flow();
    expect(screen.getByText('No longer available')).toBeTruthy();
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(true);
    click('Remove Old service');
    expect((screen.getByRole('button', { name: 'Continue' }) as HTMLButtonElement).disabled).toBe(false);
  });

  it('shows the payment breakdown: before GST, GST and total', () => {
    saveBasket([{ type: 'SERVICE', ref: 'SVC-JET-WASH', name: 'Jet wash' }]);
    flow();
    const jet = fixtureCatalog.services.find((s) => s.code === 'SVC-JET-WASH')!.price!;
    const summary = screen.getByRole('region', { name: 'Payment breakdown' });
    expect(summary.textContent).toContain('Before GST');
    expect(summary.textContent).toContain(formatInr(jet.base));
    expect(summary.textContent).toContain(`GST ${jet.gstRatePercent}%`);
    expect(summary.textContent).toContain(formatInr(jet.gst));
    expect(summary.textContent).toContain(formatInr(jet.total));
    expect(summary.textContent).toContain('You pay after the work is done.');
  });

  it('never shows a ₹0 total when nothing has a fixed price yet', () => {
    saveBasket([{ type: 'SERVICE', ref: 'SVC-PCB', name: 'PCB repair' }]);
    flow();
    expect(screen.queryByText(/₹0/)).toBeNull();
  });

  it('insists on consent before sending', async () => {
    saveBasket([{ type: 'SERVICE', ref: 'SVC-JET-WASH', name: 'Jet wash' }]);
    flow();
    click('Continue');
    type(/^Flat, building and street/, '12 Sea View, Chembur');
    click('Continue');
    type(/^Your name/, 'Asha Rao');
    type(/^Mobile number/, '98765 43210');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send request' })));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByRole('checkbox', { name: /I agree that/ }).getAttribute('aria-invalid')).toBe('true');
  });

  it('sends the whole basket and shows the tracking code', async () => {
    saveBasket([{ type: 'SERVICE', ref: 'SVC-JET-WASH', name: 'Jet wash' }]);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ trackingCode: 'ESS-LOCL-DEV2', intakeNumber: 'WEB-1' }), { status: 200 }));
    flow();
    await fillAndSend();
    const body = JSON.parse(fetchMock.mock.calls[0][1].body);
    expect(body.kind).toBe('BASKET');
    expect(body.items).toEqual([{ type: 'SERVICE', ref: 'SVC-JET-WASH', quantity: 1 }]);
    expect(body.address).toMatchObject({ line: '12 Sea View, Chembur', city: 'Mumbai' });
    expect(await screen.findByText('ESS-LOCL-DEV2')).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Track this request' }).getAttribute('href')).toBe('/track?code=ESS-LOCL-DEV2');
    expect(saved().lines).toHaveLength(0);
  });

  it('keeps a PYS error on the right line after another line is removed', async () => {
    saveBasket([
      { type: 'SERVICE', ref: 'SVC-JET-WASH', name: 'Jet wash' },
      { type: 'SERVICE', ref: 'SVC-GAS', name: 'Gas' },
    ]);
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'Please check the highlighted details.', fields: { 'items.1': 'Unknown service code' } }), { status: 422 }));
    flow();
    await fillAndSend();
    expect(screen.getByText('Unknown service code')).toBeTruthy();
    click(/^Remove Jet wash/);
    expect(screen.getByText('Unknown service code')).toBeTruthy();
  });
});

describe('BookFlow step names on phones (B2)', () => {
  it('names the current step: "Step 1 of 3: What you need", read out when the step changes', () => {
    saveBasket([{ type: 'SERVICE', ref: 'SVC-JET-WASH', name: 'Jet wash' }]);
    flow();
    const line = () => screen.getByTestId('step-line');
    expect(line().textContent).toBe('Step 1 of 3: What you need');
    expect(line().getAttribute('aria-live')).toBe('polite');
    expect(line().className).toContain('sm:hidden');
    click('Continue');
    expect(line().textContent).toBe('Step 2 of 3: Where and when');
    type(/^Flat, building and street/, '12 Sea View, Chembur');
    click('Continue');
    expect(line().textContent).toBe('Step 3 of 3: Your details');
  });
});

describe('BookFlow on weak internet (B7)', () => {
  const ok = () => new Response(JSON.stringify({ trackingCode: 'ESS-LOCL-DEV7', intakeNumber: 'WEB-7' }), { status: 200 });
  const sent = (call: number) => {
    const body = JSON.parse(fetchMock.mock.calls[call][1].body);
    delete body.elapsedMs; // the only part that differs between two taps
    return body;
  };
  const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
  beforeEach(() => saveBasket([{ type: 'SERVICE', ref: 'SVC-JET-WASH', name: 'Jet wash' }]));

  it('a lost answer keeps everything typed and offers "Try again", which sends the very same request', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ok());
    flow();
    await fillAndSend();
    expect(screen.getByRole('alert').textContent).toMatch(/could not reach our server/);
    expect((screen.getByLabelText(/^Your name/) as HTMLInputElement).value).toBe('Asha Rao');
    expect((screen.getByLabelText(/^Mobile number/) as HTMLInputElement).value).toBe('+91 98765 43210');
    expect((screen.getByRole('checkbox', { name: /I agree that/ }) as HTMLInputElement).checked).toBe(true);
    click('Back');
    expect((screen.getByLabelText(/^Flat, building and street/) as HTMLInputElement).value).toBe('12 Sea View, Chembur');
    click('Continue');
    await act(async () => fireEvent.click(button('Try again')));
    expect(sent(1)).toEqual(sent(0));
    expect(sent(0).clientRequestId).toBeTruthy();
    expect(await screen.findByText('ESS-LOCL-DEV7')).toBeTruthy();
  });

  it('a double tap sends once', async () => {
    let release: (r: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (release = r)));
    flow();
    await fillAndSend();
    const sending = screen.getByRole('button', { name: /Sending/ }) as HTMLButtonElement;
    expect(sending.disabled).toBe(true);
    act(() => fireEvent.click(sending));
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await act(async () => release(ok()));
  });

  it('a field problem is not a failed send: the button stays "Send request"', async () => {
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ error: 'Please check the highlighted details.', fields: { 'contact.name': 'Enter your name.' } }), { status: 422 }));
    flow();
    await fillAndSend();
    expect(button('Send request')).toBeTruthy();
  });

  it('changed after a lost answer: says we already have it, and a second booking only on purpose', async () => {
    fetchMock
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce(new Response(JSON.stringify({ error: 'This form was already sent. Please reload the page and try again.' }), { status: 409 }));
    flow();
    await fillAndSend();
    type(/^Anything we should know/, 'Also the second AC');
    await act(async () => fireEvent.click(button('Try again')));
    const alert = screen.getByRole('alert').textContent!;
    expect(alert).toMatch(/already got your earlier request/);
    expect(alert).toContain('+91 7977805245');
    expect(alert).not.toMatch(/reload/i);
    expect(screen.queryByRole('button', { name: 'Try again' })).toBeNull();
    expect(button('Send a new request')).toBeTruthy();
  });

  it('after a lost answer, leaving the page and sending again still cannot make a second booking', async () => {
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch')).mockResolvedValueOnce(ok()).mockResolvedValueOnce(ok());
    flow();
    await fillAndSend();
    cleanup();
    flow();
    await fillAndSend();
    expect(sent(1).clientRequestId).toBe(sent(0).clientRequestId);
    expect(sent(1).ref).toBe(sent(0).ref);
    // Once an answer arrives the ids are forgotten: the next booking is a new one.
    cleanup();
    saveBasket([{ type: 'SERVICE', ref: 'SVC-JET-WASH', name: 'Jet wash' }]);
    flow();
    await fillAndSend();
    expect(sent(2).clientRequestId).not.toBe(sent(0).clientRequestId);
  });
});

describe('BookFlow left while it is still sending (I-2)', () => {
  const stored = (code: string) => new Response(JSON.stringify({ trackingCode: code, intakeNumber: 'WEB-8' }), { status: 200 });
  const taken = () => new Response(JSON.stringify({ error: 'This form was already sent. Please reload the page and try again.' }), { status: 409 });
  const ids = (call: number) => {
    const { ref, clientRequestId } = JSON.parse(fetchMock.mock.calls[call][1].body);
    return { ref, clientRequestId };
  };
  /** The next send hangs until the returned function answers it. */
  function pending() {
    let answer: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    return (r: Response) => act(async () => answer(r));
  }
  beforeEach(() => saveBasket([{ type: 'SERVICE', ref: 'SVC-JET-WASH', name: 'Jet wash' }]));

  it('the answer arrives after leaving: coming back and sending unchanged shows the first booking', async () => {
    const answer = pending();
    flow();
    await fillAndSend();
    cleanup();
    await answer(stored('ESS-FIRST-0001'));
    fetchMock.mockResolvedValueOnce(stored('ESS-FIRST-0001'));
    flow();
    await fillAndSend();
    expect(ids(1)).toEqual(ids(0));
    expect(await screen.findByText('ESS-FIRST-0001')).toBeTruthy();
  });

  it('back before the answer arrives: the same ids are sent, whichever answer comes first', async () => {
    const answer = pending();
    flow();
    await fillAndSend();
    cleanup();
    flow();
    await answer(stored('ESS-FIRST-0002'));
    fetchMock.mockResolvedValueOnce(stored('ESS-FIRST-0002'));
    await fillAndSend();
    expect(ids(1)).toEqual(ids(0));
    expect(await screen.findByText('ESS-FIRST-0002')).toBeTruthy();
  });

  it('changed after coming back: says we already have the earlier request', async () => {
    const answer = pending();
    flow();
    await fillAndSend();
    cleanup();
    await answer(stored('ESS-FIRST-0003'));
    fetchMock.mockResolvedValueOnce(taken());
    flow();
    await fillAndSend();
    expect(ids(1)).toEqual(ids(0));
    expect(screen.getByRole('alert').textContent).toMatch(/already got your earlier request/);
  });

  it('an "already sent" answer that nobody saw is given again', async () => {
    const answer = pending();
    flow();
    await fillAndSend();
    cleanup();
    await answer(taken());
    fetchMock.mockResolvedValueOnce(taken());
    flow();
    await fillAndSend();
    expect(ids(1)).toEqual(ids(0));
    expect(screen.getByRole('alert').textContent).toMatch(/already got your earlier request/);
  });

  // Next keeps a left page hidden (React Activity): its state stays, its effects stop until it is shown again.
  it('a page Next only hid: shows the booking on return, and only then forgets the ids', async () => {
    const answer = pending();
    const page = (mode: 'visible' | 'hidden') => (
      <Activity mode={mode}>
        <BookFlow catalog={fixtureCatalog} phone="+91 7977805245" />
      </Activity>
    );
    const view = render(page('visible'));
    await fillAndSend();
    await act(async () => view.rerender(page('hidden')));
    await answer(stored('ESS-FIRST-0004'));
    expect(sessionStorage.getItem('ess-send-book')).not.toBeNull();
    await act(async () => view.rerender(page('visible')));
    expect(await screen.findByText('ESS-FIRST-0004')).toBeTruthy();
    expect(sessionStorage.getItem('ess-send-book')).toBeNull();
    expect(saved().lines).toHaveLength(0);
  });
});

describe('StepWhere', () => {
  it('says whether we cover the pincode once the customer leaves the box', async () => {
    const { StepWhere, EMPTY_WHERE } = await import('@/components/book/step-where');
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ pincode: '400071', serviceable: true, area: 'Mumbai, Thane & Navi Mumbai' })));
    render(<StepWhere value={{ ...EMPTY_WHERE, pincode: '400 071' }} onChange={() => {}} errors={{}} />);
    await act(async () => fireEvent.blur(screen.getByLabelText(/^Pincode/)));
    expect(await screen.findByText('We cover Mumbai, Thane & Navi Mumbai.')).toBeTruthy();
  });

  it('offers the visit times inside office hours (Mon–Sat 9:00–6:30)', async () => {
    const { StepWhere, EMPTY_WHERE } = await import('@/components/book/step-where');
    render(<StepWhere value={EMPTY_WHERE} onChange={() => {}} errors={{}} />);
    expect(screen.getAllByRole('radio').map((r) => r.textContent)).toEqual(['Morning (9–12)', 'Afternoon (12–3)', 'Evening (3–6:30)']);
  });
});

describe('BookFlow note pre-fill from the customer account (S11b)', () => {
  beforeEach(() => sessionStorage.clear());
  const toDetails = () => {
    click('Continue');
    type(/^Flat, building and street/, '12 Sea View, Chembur');
    click('Continue');
  };
  const noteBox = () => screen.getByLabelText(/^Anything we should know/) as HTMLTextAreaElement;

  it('puts ?note= in the note box (plain text, still editable) alongside ?service=', () => {
    search = `service=SVC-DIAG&note=${encodeURIComponent('Complaint about my Daikin 1.5 ton · Living room. Problem:')}`;
    flow();
    expect(saved().lines[0]).toMatchObject({ ref: 'SVC-DIAG' });
    toDetails();
    expect(noteBox().value).toBe('Complaint about my Daikin 1.5 ton · Living room. Problem:');
    fireEvent.change(noteBox(), { target: { value: 'Water dripping' } });
    expect(noteBox().value).toBe('Water dripping');
  });

  it('cleans the note: no control characters, at most 300 characters', () => {
    search = `service=SVC-DIAG&note=${encodeURIComponent(`a\u0000<b>\n${'x'.repeat(400)}`)}`;
    flow();
    toDetails();
    expect(noteBox().value.startsWith('a <b> x')).toBe(true);
    expect(noteBox().value).toHaveLength(300);
  });

  it('keeps the note for this tab, so it survives going to add a service', () => {
    search = `note=${encodeURIComponent('Service for my LG Window AC.')}`;
    flow();
    expect(sessionStorage.getItem('ess-book-note')).toBe('Service for my LG Window AC.');
    cleanup();
    search = 'service=SVC-DRY';
    flow();
    toDetails();
    expect(noteBox().value).toBe('Service for my LG Window AC.');
  });

  it('a signed-in customer: name, mobile, email and the AC address are filled in, with a note saying so', async () => {
    bookingPrefill.mockResolvedValue({ name: 'Asha Rao', phone: '9876543210', email: 'asha@example.com', addressLine: '12 Sea View, Chembur', city: 'Mumbai' });
    search = `service=SVC-DIAG&ac=ac1&note=${encodeURIComponent('Complaint about my Daikin. Problem:')}`;
    await act(async () => {
      flow();
    });
    expect(bookingPrefill).toHaveBeenCalledWith('ac1');
    expect(screen.getByRole('status').textContent).toMatch(/Signed in as Asha Rao.*linked to it/);
    click('Continue');
    expect((screen.getByLabelText(/^Flat, building and street/) as HTMLInputElement).value).toBe('12 Sea View, Chembur');
    click('Continue');
    expect((screen.getByLabelText(/^Your name/) as HTMLInputElement).value).toBe('Asha Rao');
    expect((screen.getByLabelText(/^Mobile number/) as HTMLInputElement).value).toBe('9876543210');
  });

  it('nothing is filled in for someone who is not signed in', async () => {
    search = 'service=SVC-DRY';
    await act(async () => {
      flow();
    });
    expect(screen.queryByText(/Signed in as/)).toBeNull();
    click('Continue');
    expect((screen.getByLabelText(/^Flat, building and street/) as HTMLInputElement).value).toBe('');
  });

  it('sends the note as the request message and forgets it afterwards', async () => {
    search = `service=SVC-JET-WASH&note=${encodeURIComponent('Service for my LG Window AC.')}`;
    fetchMock.mockResolvedValue(new Response(JSON.stringify({ trackingCode: 'ESS-LOCL-DEV3', intakeNumber: 'WEB-2' }), { status: 200 }));
    flow();
    await fillAndSend();
    expect(JSON.parse(fetchMock.mock.calls[0][1].body).message).toBe('Service for my LG Window AC.');
    expect(await screen.findByText('ESS-LOCL-DEV3')).toBeTruthy();
    expect(sessionStorage.getItem('ess-book-note')).toBeNull();
  });
});

// N-1: Next keeps a left page hidden, so without a restart the old "Request sent" is still there on return.
describe('BookFlow opened again after a booking (N-1)', () => {
  const stored = (code: string) => new Response(JSON.stringify({ trackingCode: code, intakeNumber: 'WEB-8' }), { status: 200 });
  const page = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>
      <BookFlow catalog={fixtureCatalog} phone="+91 7977805245" />
    </Activity>
  );
  const jet = { type: 'SERVICE' as const, ref: 'SVC-JET-WASH', name: 'Jet wash' };
  const diag = { type: 'SERVICE' as const, ref: 'SVC-DIAG', name: 'Diagnosis visit' };
  const refs = () => saved().lines.map((l: { ref: string }) => l.ref);
  const body = (call: number) => JSON.parse(fetchMock.mock.calls[call][1].body);
  /** What the Services page's "Add" does while /book is hidden. */
  const addElsewhere = () => {
    const now = saved().lines;
    localStorage.setItem('ess-basket', JSON.stringify({ v: 1, lines: [...now, { ...diag, key: lineKey(diag.type, diag.ref), quantity: 1 }] }));
    window.dispatchEvent(new Event('ess-basket-change'));
  };
  beforeEach(() => saveBasket([jet]));

  it('leave, add an item, return: a fresh booking with the new item, and it can be sent', async () => {
    fetchMock.mockResolvedValueOnce(stored('ESS-FIRST-0010'));
    const view = render(page('visible'));
    await fillAndSend();
    expect(screen.getByText('ESS-FIRST-0010')).toBeTruthy();
    await act(async () => view.rerender(page('hidden')));
    await act(async () => addElsewhere());
    await act(async () => view.rerender(page('visible')));
    expect(screen.queryByText('ESS-FIRST-0010')).toBeNull();
    expect(screen.getByText('Diagnosis visit')).toBeTruthy();
    expect(refs()).toEqual(['SVC-DIAG']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    fetchMock.mockResolvedValueOnce(stored('ESS-SECOND-0010'));
    await fillAndSend();
    expect(screen.getByText('ESS-SECOND-0010')).toBeTruthy();
    expect(body(1).clientRequestId).not.toBe(body(0).clientRequestId);
    expect(body(1).items.map((i: { ref: string }) => i.ref)).toEqual(['SVC-DIAG']);
  });

  it('an answer nobody saw: shown on return without a second send, keeping the item added meanwhile', async () => {
    let answer: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    const view = render(page('visible'));
    await fillAndSend();
    await act(async () => view.rerender(page('hidden')));
    await act(async () => answer(stored('ESS-FIRST-0011')));
    await act(async () => addElsewhere());
    await act(async () => view.rerender(page('visible')));
    expect(screen.getByText('ESS-FIRST-0011')).toBeTruthy();
    expect(refs()).toEqual(['SVC-DIAG']);
    expect(fetchMock).toHaveBeenCalledTimes(1);

    // Seen now: leaving again starts over.
    await act(async () => view.rerender(page('hidden')));
    await act(async () => view.rerender(page('visible')));
    expect(screen.queryByText('ESS-FIRST-0011')).toBeNull();
    expect(screen.getByText('Diagnosis visit')).toBeTruthy();
    expect(refs()).toEqual(['SVC-DIAG']);
  });

  it('a full reload after a booking is a fresh booking with the new item', async () => {
    fetchMock.mockResolvedValueOnce(stored('ESS-FIRST-0012'));
    flow();
    await fillAndSend();
    cleanup();
    addElsewhere();
    flow();
    expect(screen.queryByText('ESS-FIRST-0012')).toBeNull();
    expect(screen.getByText('Diagnosis visit')).toBeTruthy();
    expect(refs()).toEqual(['SVC-DIAG']);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
