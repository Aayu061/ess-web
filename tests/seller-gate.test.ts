import { describe, expect, it } from 'vitest';
import { SELLER_RESPONSE_HEADERS, isSellerPath, safeSellerNext, sellerGate } from '@/lib/seller/gate';

describe('sellerGate', () => {
  it('sends a visitor with no session to sign in, remembering the page', () => {
    expect(sellerGate('/seller', false)).toEqual({ redirect: '/seller/login?next=%2Fseller' });
    expect(sellerGate('/seller/anything', false)).toEqual({ redirect: '/seller/login?next=%2Fseller%2Fanything' });
  });

  it('lets a signed-in person through', () => {
    expect(sellerGate('/seller', true)).toBeNull();
  });

  it('opens sign-in, the invite link page and sign-out for everyone', () => {
    for (const path of ['/seller/login', '/seller/welcome', '/seller/sign-out']) {
      expect(sellerGate(path, false)).toBeNull();
      expect(sellerGate(path, true)).toBeNull();
    }
  });

  it('ignores addresses outside /seller', () => {
    expect(isSellerPath('/seller')).toBe(true);
    expect(isSellerPath('/seller/x')).toBe(true);
    expect(isSellerPath('/sellers')).toBe(false);
    expect(isSellerPath('/admin')).toBe(false);
    expect(sellerGate('/admin', false)).toBeNull();
  });
});

describe('safeSellerNext', () => {
  it('keeps only /seller pages on this site', () => {
    expect(safeSellerNext('/seller')).toBe('/seller');
    expect(safeSellerNext('/seller/listings?x=1')).toBe('/seller/listings?x=1');
  });

  it('drops everything else', () => {
    for (const bad of ['https://evil.example/seller', '//evil.example', '/admin', '/shop', '/seller\\evil', '/seller/login', '/seller/welcome?token_hash=abc', '/seller/sign-out', '', null, undefined, 5]) {
      expect(safeSellerNext(bad)).toBeNull();
    }
  });
});

describe('seller response headers', () => {
  it('are never cached, send no referrer and are not indexed', () => {
    expect(SELLER_RESPONSE_HEADERS['Cache-Control']).toBe('no-store');
    expect(SELLER_RESPONSE_HEADERS['Referrer-Policy']).toBe('no-referrer');
    expect(SELLER_RESPONSE_HEADERS['X-Robots-Tag']).toContain('noindex');
  });
});
