'use client';

import Link from 'next/link';
import { useSitePath } from '@/lib/site-path';
import { useEffect, useState } from 'react';
import { CalendarCheck, Phone } from 'lucide-react';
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

/** Booking and tracking are the job itself: no phone bar (and no space kept for it) there. */
const PAGES_WITHOUT_BAR: readonly string[] = ['/book', '/track'];

/** A field that brings up the phone keyboard. */
function isTextField(el: EventTarget | null): boolean {
  if (el instanceof HTMLTextAreaElement) return true;
  return el instanceof HTMLInputElement && !['button', 'checkbox', 'color', 'file', 'image', 'radio', 'range', 'reset', 'submit'].includes(el.type);
}

/** How long after a text field is left the phone bar returns. */
const BAR_RETURN_MS = 400;

const BAR_ITEM = 'flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full text-[15px] font-bold transition-transform duration-150 active:scale-95';

/**
 * Always one tap away. Phones (below 768 px): one slim bar along the bottom with Book, WhatsApp and Call, plus the
 * same height of space at the end of the page so it never covers the footer. The bar steps out of the way while a
 * text field is being typed in (so it never sits on the field above the keyboard), and on /book and /track.
 * Computers: round WhatsApp and Call buttons, bottom right.
 *
 * On a page with its own first-screen buttons (PAGES_WITH_OWN_CTA) both wait until those have scrolled out of view.
 * The round buttons only need to wait below 1360 px (wider, they sit in the margin beside the 1200 px content), and
 * they also step aside for the page's later button groups and the footer.
 */
export function FloatingContact({ phone, whatsapp }: { phone: string; whatsapp: string | null }) {
  const pathname = useSitePath();
  const [seen, setSeen] = useState<{ path: string; first: boolean; any: boolean } | null>(null);
  const [typingOn, setTypingOn] = useState<string | null>(null);
  const tel = phone.replace(/[^+\d]/g, '');
  const wa = (whatsapp ?? phone).replace(/\D/g, '');
  const waHref = `https://wa.me/${wa}?text=${encodeURIComponent('Hello Extreme Sales & Services, I need help with my AC.')}`;

  useEffect(() => {
    const targets = [...document.querySelectorAll('#hero-book, [data-page-cta]')];
    if (targets.length === 0) return;
    // The page's own button groups. The first one counts as "showing" until it has scrolled past (above the screen):
    // a short phone shows the heading before the buttons. Any later group counts while it is on screen. On these
    // pages the site footer counts too, for the round buttons, so they are never on its links.
    const footer = PAGES_WITH_OWN_CTA.includes(pathname) ? document.querySelector('footer') : null;
    if (footer) targets.push(footer);
    const showing = new Map<Element, boolean>();
    const io = new IntersectionObserver((entries) => {
      for (const entry of entries) {
        const first = entry.target === targets[0];
        showing.set(entry.target, entry.isIntersecting || (first && (entry.boundingClientRect?.top ?? -1) > 0));
      }
      setSeen({ path: pathname, first: showing.get(targets[0]) ?? false, any: [...showing.values()].some(Boolean) });
    });
    for (const t of targets) io.observe(t);
    return () => io.disconnect();
  }, [pathname]);

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Not at once: a field loses focus while the finger is still on the button the visitor is tapping.
    const off = () => {
      clearTimeout(timer);
      timer = setTimeout(() => setTypingOn(null), BAR_RETURN_MS);
    };
    const on = (e: FocusEvent) => {
      if (!isTextField(e.target)) return off();
      clearTimeout(timer);
      setTypingOn(pathname);
    };
    document.addEventListener('focusin', on);
    document.addEventListener('focusout', off);
    return () => {
      clearTimeout(timer);
      setTypingOn(null);
      document.removeEventListener('focusin', on);
      document.removeEventListener('focusout', off);
    };
  }, [pathname]);

  const ownCta = PAGES_WITH_OWN_CTA.includes(pathname);
  const reported = seen?.path === pathname ? seen : null;
  const computerWaits = ownCta && (reported?.any ?? true);
  const hasBar = !PAGES_WITHOUT_BAR.includes(pathname);
  const showBar = hasBar && typingOn !== pathname && !(ownCta && (reported?.first ?? true));

  return (
    <>
      {hasBar && <div aria-hidden="true" data-phone-bar-space className="h-[calc(4rem+env(safe-area-inset-bottom))] bg-surface md:hidden print:hidden" />}
      {showBar && (
        <nav
          aria-label="Book or contact us"
          data-testid="phone-bar"
          className="pop-in fixed inset-x-0 bottom-0 z-40 flex h-[calc(4rem+env(safe-area-inset-bottom))] items-center gap-2 border-t border-line bg-surface px-3 pb-[env(safe-area-inset-bottom)] text-ink md:hidden [body:has(#page-menu)_&]:hidden"
        >
          <Link href="/book" className={cn(BAR_ITEM, 'bg-taxi text-taxi-ink')}>
            <CalendarCheck aria-hidden="true" size={20} />
            Book
          </Link>
          <a href={waHref} target="_blank" rel="noopener noreferrer" className={cn(BAR_ITEM, 'border border-line')}>
            <WhatsAppIcon size={20} className="text-whatsapp" />
            WhatsApp
          </a>
          <a href={`tel:${tel}`} className={cn(BAR_ITEM, 'border border-line')}>
            <Phone aria-hidden="true" size={20} />
            Call
          </a>
        </nav>
      )}
      <div className={cn('fixed right-6 bottom-6 z-40 hidden flex-col gap-3', computerWaits ? 'min-[1360px]:flex' : 'md:flex')}>
        <a
          href={waHref}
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
