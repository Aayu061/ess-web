'use client';

import Link from 'next/link';
import { useSitePath } from '@/lib/site-path';
import { useEffect, useState } from 'react';
import { Phone } from 'lucide-react';
import { buttonStyles } from '@/components/ui/button';
import { cn } from '@/lib/cn';
import { SHOP_OPEN } from '@/lib/shop-mode';
import { WhatsAppIcon } from './whatsapp-icon';

/**
 * Pages whose first screen has its own contact buttons: the home hero (its Book button, #hero-book) and, while the
 * AC shop is closed, the coming-soon /shop (its button rows, [data-page-cta]). On these pages the floating buttons
 * wait until those buttons have scrolled past (above the screen), so they never cover the first screen's heading,
 * text or buttons, even on a short phone where the buttons start below the first screen.
 */
const PAGES_WITH_OWN_CTA: readonly string[] = SHOP_OPEN ? ['/'] : ['/', '/shop'];

/**
 * Always one tap away: WhatsApp and Call (bottom right), and on phones a yellow Book pill (bottom left). On a page
 * with its own first-screen buttons (PAGES_WITH_OWN_CTA) both wait until those buttons have scrolled out of view:
 * the pill on phones, the WhatsApp/Call pair below 1360 px (narrower than that the 1200 px content leaves too little
 * margin and the pair would sit on it; wider, it stays in the margin and shows at once). Other pages show them at once.
 */
export function FloatingContact({ phone, whatsapp }: { phone: string; whatsapp: string | null }) {
  const pathname = useSitePath();
  const [heroBook, setHeroBook] = useState<{ path: string; visible: boolean; aside: boolean } | null>(null);
  const tel = phone.replace(/[^+\d]/g, '');
  const wa = (whatsapp ?? phone).replace(/\D/g, '');
  const text = encodeURIComponent('Hello Extreme Sales & Services, I need help with my AC.');

  useEffect(() => {
    const targets = [...document.querySelectorAll('#hero-book, [data-page-cta]')];
    // A page may have no first-screen buttons but still mark areas to keep clear (the open shop's toolbar).
    if (targets.length === 0 && !document.querySelector('[data-float-aside]')) return;
    // The page's own button groups. The first one counts as "showing" until it has scrolled past (above the screen):
    // a short phone shows the heading before the buttons. Any later group counts while it is on screen, so the
    // floating buttons never sit on top of the page's own Call / WhatsApp / message buttons. On these pages the site
    // footer counts too: while it is on screen the floating buttons step aside, so its links (Privacy notice, Terms…)
    // are never under them; the footer has the phone number and email itself.
    const footer = targets.length > 0 && PAGES_WITH_OWN_CTA.includes(pathname) ? document.querySelector('footer') : null;
    if (footer) targets.push(footer);
    // Areas marked [data-float-aside] (the coming-soon /shop's "What's coming" cards; the open shop's toolbar and
    // filter chips): on phones only, the floating buttons also step aside while one is on screen, so they never pass
    // over its text or sit on its controls.
    const asides = [...document.querySelectorAll('[data-float-aside]')];
    const showing = new Map<Element, boolean>();
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const first = entry.target === targets[0];
        showing.set(entry.target, entry.isIntersecting || (first && (entry.boundingClientRect?.top ?? -1) > 0));
      }
      setHeroBook({
        path: pathname,
        visible: [...showing].some(([el, on]) => on && !asides.includes(el)),
        aside: asides.some((el) => showing.get(el)),
      });
    });
    for (const t of [...targets, ...asides]) io.observe(t);
    return () => io.disconnect();
  }, [pathname]);

  const ownCtaOffScreen = heroBook?.path === pathname && !heroBook.visible;
  const ownCtaShowing = PAGES_WITH_OWN_CTA.includes(pathname) && !ownCtaOffScreen;
  // Phones only: the Book pill is md:hidden anyway, and the WhatsApp/Call pair below uses `hidden md:flex`.
  const asideShowing = heroBook?.path === pathname && heroBook.aside;
  const showBook = pathname !== '/book' && !ownCtaShowing && !asideShowing;

  return (
    <>
      {showBook && (
        <Link
          href="/book"
          data-testid="floating-book"
          className={cn(buttonStyles({ size: 'md' }), 'pop-in fixed bottom-4 left-4 z-40 md:hidden')}
        >
          Book a service
        </Link>
      )}
      {/* While the page's own buttons show, these wait (below 1360 px), so they never cover them. Over a
          [data-float-aside] section they wait on phones only (below 768 px); tablet and desktop are unchanged. */}
      <div
        className={cn(
          'fixed right-4 bottom-4 z-40 flex-col gap-3 sm:right-6 sm:bottom-6',
          ownCtaShowing ? 'hidden min-[1360px]:flex' : asideShowing ? 'hidden md:flex' : 'flex',
        )}
      >
        <a
          href={`https://wa.me/${wa}?text=${text}`}
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat with us on WhatsApp"
          className="inline-flex size-14 items-center justify-center rounded-full bg-whatsapp text-white shadow-[0_8px_24px_-6px_rgb(8_60_30/0.5)] transition-transform duration-150 hover:scale-105 active:scale-95"
        >
          <WhatsAppIcon size={28} />
        </a>
        <a
          href={`tel:${tel}`}
          aria-label={`Call us on ${phone}`}
          className="glass-strong inline-flex size-14 items-center justify-center rounded-full text-ink transition-transform duration-150 hover:scale-105 active:scale-95"
        >
          <Phone aria-hidden="true" size={24} />
        </a>
      </div>
    </>
  );
}
