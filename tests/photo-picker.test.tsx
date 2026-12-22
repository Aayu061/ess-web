// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { useState } from 'react';
import { PhotoPicker, type GetUploadLink } from '@/components/admin/photo-picker';
import { ProductArt } from '@/components/shop/product-art';

const BUCKET = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/ess-product-photos';
const A = `${BUCKET}/2026-12-10/aaaaaaaa-4f0c-4a45-9a49-2b7f9b0c1d11.jpg`;
const B = `${BUCKET}/2026-12-10/bbbbbbbb-4f0c-4a45-9a49-2b7f9b0c1d11.jpg`;
const C = `${BUCKET}/2026-12-09/cccccccc-4f0c-4a45-9a49-2b7f9b0c1d11.jpg`;
const NEW = `${BUCKET}/2026-12-23/dddddddd-4f0c-4a45-9a49-2b7f9b0c1d11.jpg`;
const SELLER = `${BUCKET}/sellers/COOLCO/2026-12-10/eeeeeeee-4f0c-4a45-9a49-2b7f9b0c1d11.jpg`;
const DELETE_A = 'Delete uploaded photo (2026-12-10), photo 1 of 2';
const DELETE_B = 'Delete uploaded photo (2026-12-10), photo 2 of 2';
const DELETE_C = 'Delete uploaded photo (2026-12-09)';

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });

beforeEach(() => {
  // jsdom has no modal dialogs: the open attribute is enough to show or hide the box
  HTMLDialogElement.prototype.showModal = function () {
    this.open = true;
  };
  HTMLDialogElement.prototype.close = function () {
    this.open = false;
    this.dispatchEvent(new Event('close'));
  };
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => json({ deleted: true }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const link: GetUploadLink = async () => ({ signedUrl: 'https://abcdefghijklmnopqrst.supabase.co/put', publicUrl: NEW });

function Harness({ start = '', list = [A, B, C], canDelete = true, savedAs, getUploadLink = link }: { start?: string; list?: string[]; canDelete?: boolean; savedAs?: string; getUploadLink?: GetUploadLink }) {
  const [uploaded, setUploaded] = useState(list);
  const [value, setValue] = useState(start);
  return (
    <>
      <span data-testid="value">{value}</span>
      <PhotoPicker
        photos={['voltas-185v.jpg']}
        uploaded={uploaded}
        onUploaded={(url) => setUploaded((l) => [url, ...l])}
        onDeleted={canDelete ? (url) => setUploaded((l) => l.filter((u) => u !== url)) : undefined}
        savedAs={savedAs}
        getUploadLink={getUploadLink}
        value={value}
        onChange={setValue}
      />
    </>
  );
}

const value = () => screen.getByTestId('value').textContent;
const button = (name: string) => screen.getByRole('button', { name }) as HTMLButtonElement;
const dialog = () => screen.queryByRole('dialog');
const radios = () => screen.getAllByRole('radio') as HTMLInputElement[];
const radioOf = (url: string) => radios().find((r) => r.value === url);
const confirm = async (name: string) => {
  fireEvent.click(button(name));
  await act(async () => {
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'Delete photo' }));
  });
};
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;
const upload = async () => {
  await act(async () => {
    fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'a.jpg', { type: 'image/jpeg' })] } });
  });
};

describe('PhotoPicker: deleting an uploaded photo', () => {
  it('has a Delete button on ESS uploaded photos only, outside the label, 44px tall', () => {
    render(<Harness list={[A, B, C, SELLER]} />);
    const buttons = screen.getAllByRole('button', { name: /^Delete/ });
    expect(buttons.map((b) => b.getAttribute('aria-label'))).toEqual([DELETE_A, DELETE_B, DELETE_C]);
    for (const b of buttons) {
      expect(b.getAttribute('type')).toBe('button');
      expect(b.closest('label')).toBeNull();
      expect(b.className).toContain('min-h-11');
      expect(b.textContent).toBe('Delete');
    }
  });

  it('has no Delete button without onDeleted', () => {
    render(<Harness canDelete={false} />);
    expect(screen.queryByRole('button', { name: /^Delete/ })).toBeNull();
  });

  it('asks first, does not choose the photo, and sends nothing before the answer', () => {
    render(<Harness />);
    expect(dialog()).toBeNull();
    fireEvent.click(button(DELETE_A));
    expect(dialog()).toBeTruthy();
    expect(within(dialog()!).getByText('Delete this photo?')).toBeTruthy();
    expect(within(dialog()!).getByText('It is removed for good and cannot be brought back.')).toBeTruthy();
    expect(value()).toBe('');
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('"Keep photo" closes the question, keeps everything and puts the focus back', () => {
    render(<Harness start={A} />);
    fireEvent.click(button(DELETE_A));
    fireEvent.click(within(dialog()!).getByRole('button', { name: 'Keep photo' }));
    expect(dialog()).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(value()).toBe(A);
    expect(document.activeElement).toBe(button(DELETE_A));
  });

  it('deletes the chosen photo: DELETE with its address, choice back to none, focus on the chosen radio', async () => {
    render(<Harness start={A} />);
    await confirm(DELETE_A);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/admin/photos');
    expect(init?.method).toBe('DELETE');
    expect(init?.cache).toBe('no-store');
    expect(JSON.parse(init?.body as string)).toEqual({ url: A });
    expect(radioOf(A)).toBeUndefined();
    expect(value()).toBe('');
    expect(dialog()).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Photo deleted.');
    expect(document.activeElement).toBe(radioOf(''));
  });

  it('deleting another photo keeps the choice', async () => {
    render(<Harness start={A} />);
    await confirm(DELETE_C);
    expect(radioOf(C)).toBeUndefined();
    expect(value()).toBe(A);
    expect(document.activeElement).toBe(radioOf(A));
  });

  it('a refusal keeps the photo and shows the message as it is', async () => {
    fetchMock.mockImplementation(async () => json({ error: 'A listing uses this photo.' }, 409));
    render(<Harness start={A} />);
    await confirm(DELETE_A);
    expect(radioOf(A)).toBeTruthy();
    expect(value()).toBe(A);
    expect(screen.getByRole('status').textContent).toBe('A listing uses this photo.');
    expect(dialog()).toBeNull();
    expect(document.activeElement).toBe(button(DELETE_A));
  });

  it('a network failure keeps the photo with a plain message', async () => {
    fetchMock.mockRejectedValue(new TypeError('Failed to fetch'));
    render(<Harness />);
    await confirm(DELETE_A);
    expect(radioOf(A)).toBeTruthy();
    expect(screen.getByRole('status').textContent).toBe('The photo could not be deleted. Please try again.');
  });

  it('while deleting: buttons and upload are off, and it is sent only once', async () => {
    let finish: (r: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (finish = r)));
    render(<Harness />);
    fireEvent.click(button(DELETE_A));
    const yes = within(dialog()!).getByRole('button', { name: 'Delete photo' }) as HTMLButtonElement;
    fireEvent.click(yes);
    fireEvent.click(yes);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(yes.disabled).toBe(true);
    expect((within(dialog()!).getByRole('button', { name: 'Keep photo' }) as HTMLButtonElement).disabled).toBe(true);
    expect(button(DELETE_B).disabled).toBe(true);
    expect(fileInput().disabled).toBe(true);
    await act(async () => finish(json({ deleted: true })));
    expect(fileInput().disabled).toBe(false);
    // one photo is left on that date, so its button needs no position
    expect(button('Delete uploaded photo (2026-12-10)')).toBeTruthy();
  });
});

describe('PhotoPicker: changing the chosen photo', () => {
  const withPut = () => fetchMock.mockImplementation(async () => new Response(null, { status: 200 }));

  it('reads "Upload a photo" until an uploaded photo is chosen, then "Change photo"', () => {
    render(<Harness />);
    expect(screen.getByText('Upload a photo')).toBeTruthy();
    fireEvent.click(radioOf(A)!);
    expect(screen.getByText('Change photo')).toBeTruthy();
    expect(screen.queryByText('Upload a photo')).toBeNull();
    fireEvent.click(radioOf('voltas-185v.jpg')!);
    expect(screen.getByText('Upload a photo')).toBeTruthy();
  });

  it('a change chooses the new photo and says the old one can be deleted', async () => {
    withPut();
    render(<Harness start={A} />);
    await upload();
    await waitFor(() => expect(value()).toBe(NEW));
    expect(screen.getByRole('status').textContent).toBe('New photo chosen. Save the product to use it. The old photo is still in the list and can be deleted.');
    expect(radioOf(A)).toBeTruthy();
  });

  it('without the delete feature the old photo is not mentioned, and the form can name what is saved', async () => {
    withPut();
    render(<Harness start={SELLER} list={[SELLER]} canDelete={false} savedAs="listing" />);
    await upload();
    await waitFor(() => expect(value()).toBe(NEW));
    expect(screen.getByRole('status').textContent).toBe('New photo chosen. Save the listing to use it.');
  });

  it('a first upload keeps the earlier words', async () => {
    withPut();
    render(<Harness />);
    await upload();
    expect(screen.getByRole('status').textContent).toBe('Photo uploaded and chosen. Save the product to use it.');
  });

  it('a failed change keeps the old photo chosen', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 400 }));
    render(<Harness start={A} />);
    await upload();
    expect(value()).toBe(A);
    expect(radioOf(A)!.checked).toBe(true);
    expect(screen.getByRole('status').textContent).toBe('The photo could not be uploaded. Please try again.');
  });
});

describe('a photo that no longer loads', () => {
  it('the picker card says so instead of showing a broken picture', () => {
    render(<Harness list={[A]} />);
    const img = radioOf(A)!.closest('label')!.querySelector('img')!;
    fireEvent.error(img);
    expect(within(radioOf(A)!.closest('label')!).getByText('Photo not available')).toBeTruthy();
    expect(radioOf(A)!.closest('label')!.querySelector('img')).toBeNull();
  });

  it('the product preview falls back to the drawn AC', () => {
    const { container } = render(<ProductArt product={{ name: 'Split AC', imageUrl: A }} sizes="100px" />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('img', { name: 'Split AC' }).tagName.toLowerCase()).toBe('svg');
  });
});
