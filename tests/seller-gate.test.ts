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

  it('opens the seller privacy notice for everyone (S14 R2.5), and never as a place to go after signing in', () => {
    expect(sellerGate('/seller/privacy', false)).toBeNull();
    expect(sellerGate('/seller/privacy', true)).toBeNull();
    expect(safeSellerNext('/seller/privacy')).toBeNull();
    expect(sellerGate('/seller/privacy/x', false)).not.toBeNull(); // only that page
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
    for (const bad of ['https://evil.example/seller', '//evil.example', '/admin', '/shop', '/seller\\evil', '/seller/login', '/seller/welcome?token_hash=abc', '/seller/sign-out', '', null, undefined, 5,
      '/seller/../admin', '/seller/%2e%2e/admin', '/seller/%2E%2E/admin', '/seller/.%2e/admin', '/seller/%2fadmin', '/seller/%5cevil']) {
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

describe('passwordProblem counts bytes as well as characters (T4-5)', () => {
  it('refuses more than 72 bytes with the plain reason, and accepts exactly 72', async () => {
    const { passwordProblem } = await import('@/lib/seller/messages');
    expect(passwordProblem('é'.repeat(40))).toBe('This password is too long. Some characters count as more than one.');
    expect(passwordProblem('ab'.repeat(36))).toBeNull();
  });
});
