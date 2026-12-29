'use client';

/*
 * The frame of the signed-in pages (admin, seller, customer account): menu, phone header, page, bottom bar and the
 * Colours dialog. The device remembers only open or closed ("ess-menu"); nothing about the person is stored.
 */
import { getImageProps } from 'next/image';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { Menu } from 'lucide-react';
import type { MenuGroup, MenuItem } from '@/lib/shell/menu';
import { ColoursPanel } from './colours-panel';
import { CurrentItem, MenuLink, SideMenu } from './side-menu';

const MENU_KEY = 'ess-menu';
const PHONE = '(max-width: 760px)';
const LIST_LABEL = { admin: 'Admin', seller: 'Seller area', customer: 'Your account' } as const;

/** Runs while the page is read, so a closed menu does not first show open and jump. */
const MENU_SCRIPT = `(function(){try{if(localStorage.getItem("${MENU_KEY}")==="rail")document.documentElement.setAttribute("data-menu","rail")}catch(e){}})()`;

function subscribePhone(onChange: () => void) {
  const query = window.matchMedia?.(PHONE);
  query?.addEventListener('change', onChange);
  return () => query?.removeEventListener('change', onChange);
}
const readPhone = () => window.matchMedia?.(PHONE).matches ?? false;

/** On screen. Safari before 17.4 has no checkVisibility, and gives a box to what a shut <details> holds. */
function isShown(element: HTMLElement) {
  if (element.checkVisibility) return element.checkVisibility();
  const shutAway = element.tagName !== 'SUMMARY' && element.closest('details:not([open])');
  return !shutAway && element.getClientRects().length > 0;
}

const isRail = () => document.documentElement.getAttribute('data-menu') === 'rail';
function setRail(rail: boolean) {
  if (rail) document.documentElement.setAttribute('data-menu', 'rail');
  else document.documentElement.removeAttribute('data-menu');
}
function saveRail(rail: boolean) {
  try {
    localStorage.setItem(MENU_KEY, rail ? 'rail' : 'open');
  } catch {
    // Blocked storage: the choice lasts for this visit only.
  }
}

/** The room photo behind the glass (customer pages), served in the size the screen needs. */
export function ShellPhoto() {
  return (
    <div className="p-photo" aria-hidden="true">
      {(['day', 'night'] as const).map((theme) => {
        // The photo is the largest thing on the page, so the day one (the default look) loads first; the night one
        // stays lazy so nobody downloads both by day.
        const common = {
          alt: '',
          sizes: '100vw',
          quality: 70,
          ...(theme === 'day' ? { loading: 'eager' as const, fetchPriority: 'high' as const } : {}),
        };
        const { props: wide } = getImageProps({ ...common, src: `/hero/${theme}.png`, width: 1672, height: 941 });
        const {
          props: { srcSet: tall, ...rest },
        } = getImageProps({ ...common, src: `/hero/${theme}-phone.png`, width: 941, height: 1672 });
        return (
          <picture key={theme} className={theme === 'day' ? 'photo-day' : 'photo-night'}>
            <source media="(min-width: 761px)" srcSet={wide.srcSet} />
            <img {...rest} srcSet={tall} alt="" />
          </picture>
        );
      })}
    </div>
  );
}

export interface PortalShellProps {
  area: 'admin' | 'seller' | 'customer';
  groups: MenuGroup[];
  /** The phone's bottom bar (four items; "More" is added here). */
  bar?: MenuItem[];
  /** The area's name, in the menu and in the phone header. Not a heading: each page has its own. */
  title: string;
  /** Rendered by the server; a page that has to wait for it puts the shell inside <Suspense>. */
  person?: { name: string; detail: string };
  plainLinks?: boolean;
  /** By address. */
  badges?: Record<string, ReactNode>;
  signOut: ReactNode;
  photo?: boolean;
  children: ReactNode;
}

export function PortalShell({ area, groups, bar, title, person, plainLinks = false, badges, signOut, photo = false, children }: PortalShellProps) {
  const menuId = useId();
  const phone = useSyncExternalStore(subscribePhone, readPhone, () => false);
  const [open, setOpen] = useState(false);
  const [colours, setColours] = useState(false);
  const [query, setQuery] = useState('');
  const drawer = phone && open;

  const side = useRef<HTMLElement>(null);
  const closeButton = useRef<HTMLButtonElement>(null);
  const openButton = useRef<HTMLButtonElement>(null);
  const profile = useRef<HTMLDetailsElement>(null);
  /** The phone button that opened the drawer: focus goes back to it. */
  const opener = useRef<HTMLElement | null>(null);
  const was = useRef({ drawer: false, colours: false });

  const hrefs = [...groups.flatMap((g) => g.items.flatMap((i) => i.children ?? [i])), ...(bar ?? [])].map((i) => i.href);

  const closeProfile = () => {
    if (profile.current) profile.current.open = false;
  };
  const choose = () => {
    setOpen(false);
    setQuery('');
    closeProfile();
  };
  const openDrawer = (from: HTMLElement) => {
    opener.current = from;
    setOpen(true);
  };

  /** The one button at the top of the menu: it puts the drawer away on a phone, and closes the menu elsewhere. */
  const toggle = () => {
    if (readPhone()) {
      setOpen(false);
      return;
    }
    const rail = !isRail();
    setRail(rail);
    saveRail(rail);
    if (rail) setQuery('');
    closeProfile();
    // CSS has already swapped the two buttons, so the other one can take the focus.
    (rail ? openButton : closeButton).current?.focus();
  };
  const openRail = () => {
    setRail(false);
    saveRail(false);
  };

  // A page reached without a full load never ran the script (and React's development remount clears the attribute).
  useLayoutEffect(() => {
    try {
      if (localStorage.getItem(MENU_KEY) === 'rail') setRail(true);
    } catch {
      // Blocked storage: the menu stays open.
    }
  }, []);

  // Next keeps a page left behind, hidden (Activity): nothing may be open when it comes back.
  useLayoutEffect(() => {
    const details = profile.current;
    return () => {
      if (details) details.open = false;
      setOpen(false);
      setColours(false);
    };
  }, []);

  useEffect(() => {
    if (!drawer) return;
    const overflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    closeButton.current?.focus();
    return () => {
      document.body.style.overflow = overflow;
    };
  }, [drawer]);

  // After the drawer or the dialog has gone, the focus goes back to where it was opened from.
  useEffect(() => {
    const before = was.current;
    was.current = { drawer, colours };
    const closed = (before.drawer && !drawer && !colours) || (before.colours && !colours);
    if (!closed) return;
    if (readPhone()) opener.current?.focus();
    else profile.current?.querySelector('summary')?.focus();
  }, [drawer, colours]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented) return;
      if (e.key === 'Escape') {
        if (profile.current?.open) {
          profile.current.open = false;
          profile.current.querySelector('summary')?.focus();
        } else setOpen(false);
        return;
      }
      if (e.key !== 'Tab' || !drawer || !side.current) return;
      // Inside the open drawer, Tab goes round.
      const items = [...side.current.querySelectorAll<HTMLElement>('a[href], button, input, summary')].filter(isShown);
      const first = items[0];
      const last = items[items.length - 1];
      const at = document.activeElement;
      const outside = !side.current.contains(at);
      if (e.shiftKey && (at === first || outside)) {
        e.preventDefault();
        last?.focus();
      } else if (!e.shiftKey && (at === last || outside)) {
        e.preventDefault();
        first?.focus();
      }
    };
    const onClick = (e: MouseEvent) => {
      if (profile.current?.open && !profile.current.contains(e.target as Node)) profile.current.open = false;
    };
    const onBack = () => setOpen(false);
    document.addEventListener('keydown', onKey);
    document.addEventListener('click', onClick);
    window.addEventListener('popstate', onBack);
    return () => {
      document.removeEventListener('keydown', onKey);
      document.removeEventListener('click', onClick);
      window.removeEventListener('popstate', onBack);
    };
  }, [drawer]);

  // A screen made wide puts the drawer away, so it does not come back when made narrow again.
  useEffect(() => subscribePhone(() => !readPhone() && setOpen(false)), []);

  const closeColours = useCallback(() => setColours(false), []);

  return (
    <div className="portal p-shell" data-area={area} data-photo={photo || undefined} data-phone-bar-space={bar ? true : undefined}>
      {/* The same element on server and client; only the server's runs (Next guide: preventing flash before hydration). */}
      <script type={typeof window === 'undefined' ? 'text/javascript' : 'text/plain'} suppressHydrationWarning dangerouslySetInnerHTML={{ __html: MENU_SCRIPT }} />
      {photo && <ShellPhoto />}

      {drawer && <div className="p-veil" aria-hidden="true" onClick={() => setOpen(false)} />}
      <SideMenu
        ref={side}
        id={menuId}
        groups={groups}
        title={title}
        label={LIST_LABEL[area]}
        person={person}
        plainLinks={plainLinks}
        badges={badges}
        signOut={signOut}
        hrefs={hrefs}
        phone={phone}
        drawer={drawer}
        onToggle={toggle}
        onOpenRail={openRail}
        onChoose={choose}
        onColours={() => {
          closeProfile();
          setOpen(false);
          setColours(true);
        }}
        closeRef={closeButton}
        openRef={openButton}
        profileRef={profile}
        query={query}
        onQuery={setQuery}
      />

      <div className="p-page" inert={drawer}>
        <header className="p-top">
          <button type="button" className="p-burger" aria-label="Show menu" aria-controls={menuId} aria-expanded={drawer} onClick={(e) => openDrawer(e.currentTarget)}>
            <Menu aria-hidden="true" size={22} />
          </button>
          <p className="p-top-title">{title}</p>
        </header>
        <main id="main" className="p-main">
          {children}
        </main>
      </div>

      {bar && (
        <CurrentItem hrefs={hrefs}>
          {(current) => (
            <nav className="p-bar p-menu" aria-label="Quick links" inert={drawer}>
              {bar.map((item) => (
                <MenuLink key={item.href} item={item} current={current} plainLinks={plainLinks} badges={badges} onChoose={choose} />
              ))}
              <button type="button" className="p-item" aria-controls={menuId} aria-expanded={drawer} onClick={(e) => openDrawer(e.currentTarget)}>
                <Menu aria-hidden="true" size={20} />
                <span className="p-lb">More</span>
              </button>
            </nav>
          )}
        </CurrentItem>
      )}

      <ColoursPanel open={colours} onClose={closeColours} />
    </div>
  );
}
