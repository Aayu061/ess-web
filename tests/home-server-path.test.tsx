import { describe, expect, it, vi } from 'vitest';
import { renderToString } from 'react-dom/server';

// Vercel prerenders the home page with the path "/index"; the browser sees "/". Both must give the same HTML.
let pathname = '/';
vi.mock('next/navigation', () => ({ usePathname: () => pathname }));

describe('home page rendered on the server as "/index"', () => {
  it('gives the same floating buttons as "/"', async () => {
    const { FloatingContact } = await import('@/components/site/floating-contact');
    const html = (path: string) => {
      pathname = path;
      return renderToString(<FloatingContact phone="+91 7977805245" whatsapp={null} />);
    };
    expect(html('/index')).toBe(html('/'));
  });

  it('gives the same header as "/"', async () => {
    const { SiteHeader } = await import('@/components/site/site-header');
    const html = (path: string) => {
      pathname = path;
      return renderToString(<SiteHeader />);
    };
    expect(html('/index')).toBe(html('/'));
  });
});
