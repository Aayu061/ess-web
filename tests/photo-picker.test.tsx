// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { PhotoPicker, type GetUploadLink } from '@/components/admin/photo-picker';
import { ProductArt } from '@/components/shop/product-art';

const BUCKET = 'https://abcdefghijklmnopqrst.supabase.co/storage/v1/object/public/ess-product-photos';
const A = `${BUCKET}/2026-12-10/aaaaaaaa-4f0c-4a45-9a49-2b7f9b0c1d11.jpg`;
const NEW = `${BUCKET}/2026-12-23/dddddddd-4f0c-4a45-9a49-2b7f9b0c1d11.jpg`;

const fetchMock = vi.fn<(url: string, init?: RequestInit) => Promise<Response>>();
beforeEach(() => {
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => new Response(null, { status: 200 }));
  vi.stubGlobal('fetch', fetchMock);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const link: GetUploadLink = async () => ({ signedUrl: 'https://abcdefghijklmnopqrst.supabase.co/put', publicUrl: NEW });
const onUploading = vi.fn();

function Harness({ start = '', ...props }: { start?: string; savedAs?: string; getUploadLink?: GetUploadLink; drawing?: string; error?: string }) {
  const [value, setValue] = useState(start);
  return (
    <form>
      <PhotoPicker getUploadLink={link} {...props} value={value} onChange={setValue} onUploading={onUploading} />
    </form>
  );
}

const sent = () => new FormData(document.querySelector('form')!).get('photo');
const pictures = () => Array.from(document.querySelectorAll('img')).map((i) => decodeURIComponent(i.getAttribute('src') ?? ''));
const fileInput = () => document.querySelector('input[type="file"]') as HTMLInputElement;
const choose = (type = 'image/jpeg') => fireEvent.change(fileInput(), { target: { files: [new File(['x'], 'a', { type })] } });
const upload = (type?: string) => act(async () => void choose(type));
const status = () => screen.getByRole('status').textContent;

describe('PhotoPicker: one photo of its own', () => {
  it('without a photo: the drawing and Upload only, no list of photos and nothing to remove', () => {
    render(<Harness drawing="window" />);
    expect(screen.getByLabelText('Upload a photo')).toBe(fileInput());
    expect(document.querySelector('svg[aria-label="window"]')).toBeTruthy();
    expect(pictures()).toEqual([]);
    expect(screen.queryAllByRole('radio')).toEqual([]);
    expect(screen.queryByRole('button', { name: 'Remove photo' })).toBeNull();
    expect(fetchMock).not.toHaveBeenCalled(); // other photos are not even asked for
    expect(sent()).toBe('');
  });

  it('an upload shows the photo, and the form sends it', async () => {
    render(<Harness savedAs="model" />);
    await upload();
    expect(sent()).toBe(NEW);
    expect(pictures()).toHaveLength(1);
    expect(pictures()[0]).toContain(NEW);
    expect(status()).toBe('Photo uploaded. Save the model to use it.');
  });

  it('a change puts the new photo in place of the old one', async () => {
    render(<Harness start={A} />);
    expect(screen.getByLabelText('Change photo')).toBe(fileInput());
    await upload();
    expect(sent()).toBe(NEW);
    expect(pictures()).toHaveLength(1);
  });

  it('Remove goes back to the drawing and keeps the keyboard in the box', () => {
    render(<Harness start={A} />);
    fireEvent.click(screen.getByRole('button', { name: 'Remove photo' }));
    expect(sent()).toBe('');
    expect(pictures()).toEqual([]);
    expect(document.activeElement).toBe(fileInput());
  });

  it('a failed or refused upload keeps the old photo and says why', async () => {
    fetchMock.mockImplementation(async () => new Response(null, { status: 400 }));
    render(<Harness start={A} />);
    await upload();
    expect(status()).toBe('The photo could not be uploaded. Please try again.');
    await upload('image/gif');
    expect(status()).toBe('Use a JPEG, PNG or WebP photo.');
    expect(sent()).toBe(A);
    expect(onUploading).toHaveBeenLastCalledWith(false);
  });

  it('tells the form while a photo is on its way', async () => {
    let finish: (r: Response) => void = () => {};
    fetchMock.mockImplementation(() => new Promise<Response>((r) => (finish = r)));
    render(<Harness start={A} />);
    await upload();
    expect(onUploading).toHaveBeenLastCalledWith(true);
    expect(fileInput().disabled).toBe(true);
    expect((screen.getByRole('button', { name: 'Remove photo' }) as HTMLButtonElement).disabled).toBe(true);
    await act(async () => finish(new Response(null, { status: 200 })));
    expect(onUploading).toHaveBeenLastCalledWith(false);
    expect(fileInput().disabled).toBe(false);
  });

  it('the message of the form is tied to the upload button', () => {
    render(<Harness error="Upload a photo before sending for review" />);
    expect(fileInput().getAttribute('aria-invalid')).toBe('true');
    const ids = fileInput().getAttribute('aria-describedby')!.split(' ');
    expect(document.getElementById(ids[1])!.textContent).toBe('Upload a photo before sending for review');
  });

  it('an old site photo is still shown and kept', () => {
    render(<Harness start="voltas-185v.jpg" />);
    expect(sent()).toBe('voltas-185v.jpg');
    expect(pictures()[0]).toContain('/images/products/voltas-185v.jpg');
  });
});

describe('a photo that no longer loads', () => {
  it('the picker says so instead of showing a broken picture', () => {
    render(<Harness start={A} />);
    fireEvent.error(document.querySelector('img')!);
    expect(screen.getByText('Photo not available')).toBeTruthy();
    expect(document.querySelector('img')).toBeNull();
  });

  it('the product preview falls back to the drawn AC', () => {
    const { container } = render(<ProductArt product={{ name: 'Split AC', imageUrl: A }} sizes="100px" />);
    fireEvent.error(container.querySelector('img')!);
    expect(container.querySelector('img')).toBeNull();
    expect(screen.getByRole('img', { name: 'Split AC' }).tagName.toLowerCase()).toBe('svg');
  });
});
