// @vitest-environment jsdom
import { Activity } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { ContactForm } from '@/components/forms/contact-form';
import { SellerForm } from '@/components/forms/seller-form';
import { AC_MODELS, acModelPriceMessage } from '@/lib/ac-models';

const fetchMock = vi.fn();
beforeEach(() => {
  fetchMock.mockReset();
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const type = (label: RegExp, value: string) => fireEvent.change(screen.getByLabelText(label), { target: { value } });
const agree = () => act(() => fireEvent.click(screen.getByRole('checkbox', { name: /I agree that/ })));
const sent = () => JSON.parse(fetchMock.mock.calls[0][1].body);
const okWith = (code: string) => new Response(JSON.stringify({ trackingCode: code, intakeNumber: 'WEB-9' }), { status: 200 });

describe('ContactForm', () => {
  it('sends a contact message and shows the reference', async () => {
    fetchMock.mockResolvedValue(okWith('ESS-CNTC-0001'));
    render(<ContactForm />);
    type(/^Your name/, 'Asha Rao');
    type(/^Mobile number/, '9876543210');
    type(/^Message/, 'My AC makes a noise at night.');
    agree();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send message' })));
    expect(sent()).toMatchObject({ kind: 'CONTACT', message: 'My AC makes a noise at night.', contact: { name: 'Asha Rao', phone: '9876543210' }, consent: { privacy: true, marketing: false }, hp: '' });
    expect(typeof sent().elapsedMs).toBe('number');
    expect(await screen.findByText("Message sent. Your reference is ESS-CNTC-0001. We'll reply within our opening hours.")).toBeTruthy();
  });
});

describe('SellerForm', () => {
  const fillSeller = (gstin: string) => {
    type(/^Your name/, 'Ravi Shah');
    type(/^Mobile number/, '9876543210');
    type(/^Business name/, 'Cool Traders');
    type(/^City/, 'Thane');
    type(/^GSTIN/, gstin);
    type(/^What do you sell/, 'Split ACs and spares');
    agree();
  };

  it('sends dealer interest with the GSTIN in capitals', async () => {
    fetchMock.mockResolvedValue(okWith('ESS-SELL-0001'));
    render(<SellerForm />);
    fillSeller('27abcde1234f1z5');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Register interest' })));
    expect(sent()).toMatchObject({ kind: 'SELLER_INTEREST', business: { name: 'Cool Traders', city: 'Thane', gstin: '27ABCDE1234F1Z5', sells: 'Split ACs and spares' } });
    expect(await screen.findByText('Thanks. Your reference is ESS-SELL-0001.')).toBeTruthy();
  });

  it('catches a GSTIN that is too short without sending', async () => {
    render(<SellerForm />);
    fillSeller('27ABCDE1234F1Z');
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Register interest' })));
    expect(fetchMock).not.toHaveBeenCalled();
    expect(screen.getByText('GSTIN has 15 letters and digits.')).toBeTruthy();
  });
});

// N-1: Next keeps a left page hidden; a sent form must be empty again on return, an unsent draft must not.
describe.each([
  { name: 'ContactForm', Form: ContactForm, button: 'Send message', fill: () => type(/^Message/, 'My AC makes a noise.') },
  {
    name: 'SellerForm',
    Form: SellerForm,
    button: 'Register interest',
    fill: () => {
      type(/^Business name/, 'Cool Traders');
      type(/^City/, 'Thane');
      type(/^What do you sell/, 'Split ACs');
    },
  },
])('$name opened again (N-1)', ({ Form, button, fill }) => {
  const page = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>
      <Form />
    </Activity>
  );
  const nameBox = () => screen.getByLabelText(/^Your name/) as HTMLInputElement;
  const enter = () => {
    type(/^Your name/, 'Asha Rao');
    type(/^Mobile number/, '9876543210');
    fill();
    agree();
  };
  const leaveAndReturn = async (view: ReturnType<typeof render>) => {
    await act(async () => view.rerender(page('hidden')));
    await act(async () => view.rerender(page('visible')));
  };

  it('after sending: empty form on return', async () => {
    fetchMock.mockResolvedValue(okWith('ESS-AGAIN-0001'));
    const view = render(page('visible'));
    enter();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: button })));
    expect(screen.getByText(/ESS-AGAIN-0001/)).toBeTruthy();
    await leaveAndReturn(view);
    expect(screen.queryByText(/ESS-AGAIN-0001/)).toBeNull();
    expect(nameBox().value).toBe('');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('an answer nobody saw is shown on return, without a second send', async () => {
    let answer: (r: Response) => void = () => {};
    fetchMock.mockImplementationOnce(() => new Promise<Response>((resolve) => (answer = resolve)));
    const view = render(page('visible'));
    enter();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: button })));
    await act(async () => view.rerender(page('hidden')));
    await act(async () => answer(okWith('ESS-AGAIN-0002')));
    await act(async () => view.rerender(page('visible')));
    expect(screen.getByText(/ESS-AGAIN-0002/)).toBeTruthy();
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('a draft that was not sent stays', async () => {
    const view = render(page('visible'));
    enter();
    await leaveAndReturn(view);
    expect(nameBox().value).toBe('Asha Rao');
  });
});

// "Ask for a price" on an AC in the list opens /contact?topic=new-ac&model=<id>.
describe('ContactForm opened for one AC model', () => {
  const [first, second] = AC_MODELS;
  const PLAIN = 'New AC Enquiry\n\n';
  const messageFor = (m: (typeof AC_MODELS)[number]) => PLAIN + acModelPriceMessage(m);
  const open = (query: string) => window.history.replaceState(null, '', `/contact${query}`);
  const box = () => screen.getByLabelText(/^Message/) as HTMLTextAreaElement;
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 20)));
  const page = (mode: 'visible' | 'hidden') => (
    <Activity mode={mode}>
      <ContactForm />
    </Activity>
  );
  afterEach(() => open(''));

  it('writes the model into the message and sends it', async () => {
    fetchMock.mockResolvedValue(okWith('ESS-CNTC-0009'));
    open(`?topic=new-ac&model=${first.id}`);
    render(<ContactForm />);
    await waitFor(() => expect(box().value).toBe(messageFor(first)));
    expect(box().value).toBe('New AC Enquiry\n\nPlease send me a price for: Mitsubishi Heavy Duty SRK / DXK 5CAPDA - W (1.2 ton, 2 star, Split, Non-inverter)\n');
    type(/^Your name/, 'Asha Rao');
    type(/^Mobile number/, '9876543210');
    agree();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send message' })));
    expect(sent().message).toBe(messageFor(first));
  });

  it.each([
    ['an unknown id', '?topic=new-ac&model=nope'],
    ['free text', '?topic=new-ac&model=%3Cb%3EPay%20to%209999999999%3C%2Fb%3E'],
    ['an empty id', '?topic=new-ac&model='],
  ])('%s gives the plain new AC message and nothing from the address', async (_name, query) => {
    open(query);
    const { container } = render(<ContactForm />);
    await settle();
    expect(box().value).toBe(PLAIN);
    expect(container.textContent).not.toMatch(/nope|9999999999/);
  });

  it('a model without the new AC topic changes nothing', async () => {
    open(`?model=${first.id}`);
    render(<ContactForm />);
    await settle();
    expect(box().value).toBe('');
  });

  // A weak connection: the customer writes before the list has arrived. Their words stay and the model is still named.
  it('words typed while the list is loading stay, with the model added under them', async () => {
    open(forModel(first));
    render(<ContactForm />);
    fireEvent.change(box(), { target: { value: 'My own words' } });
    await settle();
    expect(box().value).toBe(`My own words\n${acModelPriceMessage(first)}`);
  });

  it('a list that cannot be loaded leaves the plain new AC message', async () => {
    vi.resetModules();
    vi.doMock('@/lib/ac-models', () => {
      throw new Error('chunk not loaded');
    });
    try {
      const { ContactForm: Form } = await import('@/components/forms/contact-form');
      open(forModel(first));
      render(<Form />);
      await settle();
      expect(box().value).toBe(PLAIN);
    } finally {
      vi.doUnmock('@/lib/ac-models');
      vi.resetModules();
    }
  });

  it('a kept page opened again for another model shows that model', async () => {
    open(`?topic=new-ac&model=${first.id}`);
    const view = render(page('visible'));
    await waitFor(() => expect(box().value).toBe(messageFor(first)));
    await act(async () => view.rerender(page('hidden')));
    open(`?topic=new-ac&model=${second.id}`);
    await act(async () => view.rerender(page('visible')));
    await waitFor(() => expect(box().value).toBe(messageFor(second)));
  });

  /** Leaves the kept page and opens it again at another address. */
  const reopen = async (view: ReturnType<typeof render>, query: string) => {
    await act(async () => view.rerender(page('hidden')));
    open(query);
    await act(async () => view.rerender(page('visible')));
    await settle();
  };
  const forModel = (m: (typeof AC_MODELS)[number]) => `?topic=new-ac&model=${m.id}`;

  // Next keeps one /contact form for every model, so the typed words stay and the new model is added under them.
  it('a kept page opened again for another model keeps what the customer typed and adds that model once', async () => {
    open(forModel(first));
    const view = render(page('visible'));
    await waitFor(() => expect(box().value).toBe(messageFor(first)));
    const typed = `${messageFor(first)}For my bedroom`;
    fireEvent.change(box(), { target: { value: typed } });
    await reopen(view, forModel(second));
    const both = `${typed}\n${acModelPriceMessage(second)}`;
    expect(box().value).toBe(both);
    await reopen(view, forModel(second));
    await reopen(view, forModel(first));
    await reopen(view, forModel(second));
    expect(box().value).toBe(both);
  });

  it('does not put back a model line the customer removed, on return to the same model', async () => {
    open(forModel(first));
    const view = render(page('visible'));
    await waitFor(() => expect(box().value).toBe(messageFor(first)));
    fireEvent.change(box(), { target: { value: 'Call me please' } });
    await reopen(view, forModel(first));
    expect(box().value).toBe('Call me please');
  });

  it('a box the customer emptied shows the next model', async () => {
    open(forModel(first));
    const view = render(page('visible'));
    await waitFor(() => expect(box().value).toBe(messageFor(first)));
    fireEvent.change(box(), { target: { value: '' } });
    await reopen(view, forModel(second));
    await waitFor(() => expect(box().value).toBe(messageFor(second)));
  });

  it('words typed on the plain contact form stay, with the model added, when "Ask for a price" is then used', async () => {
    open('');
    const view = render(page('visible'));
    fireEvent.change(box(), { target: { value: 'Two rooms' } });
    await reopen(view, forModel(first));
    expect(box().value).toBe(`Two rooms\n${acModelPriceMessage(first)}`);
  });

  it('starts over after a send with the model of the address', async () => {
    fetchMock.mockResolvedValue(okWith('ESS-CNTC-0010'));
    open(`?topic=new-ac&model=${first.id}`);
    const view = render(page('visible'));
    await waitFor(() => expect(box().value).toBe(messageFor(first)));
    type(/^Your name/, 'Asha Rao');
    type(/^Mobile number/, '9876543210');
    fireEvent.change(box(), { target: { value: 'Changed words' } });
    agree();
    await act(async () => fireEvent.click(screen.getByRole('button', { name: 'Send message' })));
    await act(async () => view.rerender(page('hidden')));
    open(`?topic=new-ac&model=${second.id}`);
    await act(async () => view.rerender(page('visible')));
    await waitFor(() => expect(box().value).toBe(messageFor(second)));
  });
});
