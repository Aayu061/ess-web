'use client';

/*
 * The menu of the signed-in pages: a glass panel when open, a strip of icons when closed (computers), a drawer on
 * phones. Closed is data-menu="rail" on <html>, so CSS does the looks, also for the floating names on hover and focus.
 */
import Image from 'next/image';
import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Suspense, useId, useRef, useState, type ReactNode, type Ref } from 'react';
import {
  AirVent,
  ArrowLeftToLine,
  Calendar,
  ChevronDown,
  ChevronRight,
  CircleCheck,
  Clock,
  Eye,
  Globe,
  House,
  Inbox,
  IndianRupee,
  MapPin,
  MessageSquare,
  Package,
  Palette,
  Phone,
  Search,
  Shield,
  Store,
  Type,
  User,
  Wrench,
  X,
  type LucideIcon,
} from 'lucide-react';
import type { MenuGroup, MenuIcon, MenuItem } from '@/lib/shell/menu';

const ICONS: Record<MenuIcon, LucideIcon> = {
  home: House,
  ac: AirVent,
  inbox: Inbox,
  box: Package,
  check: CircleCheck,
  rupee: IndianRupee,
  shop: Store,
  text: Type,
  eye: Eye,
  pin: MapPin,
  user: User,
  message: MessageSquare,
  clock: Clock,
  wrench: Wrench,
  shield: Shield,
  phone: Phone,
  globe: Globe,
  calendar: Calendar,
};

/** The first page of each area: marked only on itself, never for every page under it. */
const AREA_HOMES = new Set(['/admin', '/seller', '/account', '/']);

/** The longest address in the menu that this page is, or is under. */
function currentHref(path: string, hrefs: readonly string[]): string | null {
  // A customer's report has no menu item of its own: it is part of Service history. A seller's listing is part of Products.
  const at = path.replace(/^\/account\/reports\//, '/account/requests/').replace(/^\/seller\/listings\//, '/seller/products/');
  let best: string | null = null;
  for (const href of hrefs) {
    const match = at === href || (!AREA_HOMES.has(href) && at.startsWith(`${href}/`));
    if (match && (best === null || href.length > best.length)) best = href;
  }
  return best;
}

type Render = (current: string | null) => ReactNode;

function FromPath({ hrefs, render }: { hrefs: readonly string[]; render: Render }) {
  return render(currentHref(usePathname(), hrefs));
}

/**
 * Which item is this page. The address of a page with an id in it is not known while Next prerenders, so only the part
 * that needs it waits (in the meantime the same links show, none marked).
 */
export function CurrentItem({ hrefs, children }: { hrefs: readonly string[]; children: Render }) {
  return (
    <Suspense fallback={children(null)}>
      <FromPath hrefs={hrefs} render={children} />
    </Suspense>
  );
}

export interface LinkOptions {
  current: string | null;
  /** Full page loads with <a> (seller pages: see components/seller/fresh-document). */
  plainLinks: boolean;
  badges?: Record<string, ReactNode>;
  onChoose: () => void;
}

export function MenuLink({ item, current, plainLinks, badges, onChoose }: LinkOptions & { item: MenuItem }) {
  const Icon = ICONS[item.icon];
  const badge = badges?.[item.href];
  const props = { href: item.href, className: 'p-item', 'aria-current': item.href === current ? ('page' as const) : undefined, onClick: onChoose };
  const inside = (
    <>
      <Icon aria-hidden="true" size={20} />
      <span className="p-lb">{item.label}</span>
      {badge ? <span className="p-badge">{badge}</span> : null}
    </>
  );
  return plainLinks ? <a {...props}>{inside}</a> : <Link {...props}>{inside}</Link>;
}

const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => word[0]!.toUpperCase())
    .join('');

interface SideMenuProps {
  ref?: Ref<HTMLElement>;
  id: string;
  groups: MenuGroup[];
  /** The area's name beside the logo, and the name of its list of links. */
  title: string;
  label: string;
  person?: { name: string; detail: string };
  plainLinks: boolean;
  badges?: Record<string, ReactNode>;
  signOut: ReactNode;
  hrefs: readonly string[];
  /** On a phone the menu is a drawer: `drawer` says it is out. */
  phone: boolean;
  drawer: boolean;
  onToggle: () => void;
  onOpenRail: () => void;
  onChoose: () => void;
  onColours: () => void;
  closeRef: Ref<HTMLButtonElement>;
  openRef: Ref<HTMLButtonElement>;
  profileRef: Ref<HTMLDetailsElement>;
  query: string;
  onQuery: (query: string) => void;
}

export function SideMenu(props: SideMenuProps) {
  const { ref, id, groups, title, label, person, plainLinks, badges, signOut, hrefs, phone, drawer, query, onQuery } = props;
  const { onToggle, onOpenRail, onChoose, onColours, closeRef, openRef, profileRef } = props;
  const [shut, setShut] = useState<readonly string[]>([]);
  const searchRef = useRef<HTMLInputElement>(null);
  const searchId = useId();
  const wanted = query.trim().toLowerCase();
  const matches = (i: MenuItem) => i.label.toLowerCase().includes(wanted);
  const found = groups
    .map((g) => ({
      title: g.title,
      items: g.items.flatMap((i) => {
        if (!wanted) return [i];
        if (!i.children) return matches(i) ? [i] : [];
        const children = i.children.filter(matches);
        return children.length ? [{ ...i, children }] : [];
      }),
    }))
    .filter((g) => g.items.length > 0);

  function findFromRail() {
    onOpenRail();
    searchRef.current?.focus();
  }

  return (
    <aside
      ref={ref}
      id={id}
      className="p-side p-menu"
      aria-label="Menu"
      role={drawer ? 'dialog' : undefined}
      aria-modal={drawer || undefined}
      data-open={drawer || undefined}
      inert={phone && !drawer}
    >
      <div className="p-brand">
        <Image src="/brand/ess-icon-192.png" alt="" width={42} height={42} />
        <p className="p-brand-name">
          {title}
          <span>Extreme Sales</span>
        </p>
        <button ref={closeRef} type="button" className="p-tg" aria-label="Close menu" title="Close menu" onClick={onToggle}>
          {phone ? <X aria-hidden="true" size={20} /> : <ArrowLeftToLine aria-hidden="true" size={20} />}
        </button>
      </div>
      <button ref={openRef} type="button" className="p-edge" aria-label="Open menu" title="Open menu" onClick={onToggle}>
        <span>
          <ChevronRight aria-hidden="true" size={18} />
        </span>
      </button>

      <button type="button" className="p-item p-find-rail" onClick={findFromRail}>
        <Search aria-hidden="true" size={20} />
        <span className="p-lb">Find a page</span>
      </button>
      <label className="p-find" htmlFor={searchId}>
        <Search aria-hidden="true" size={18} />
        <input
          ref={searchRef}
          id={searchId}
          type="search"
          autoComplete="off"
          placeholder="Find a page"
          aria-label="Find a page"
          value={query}
          onChange={(e) => onQuery(e.target.value)}
        />
      </label>

      <CurrentItem hrefs={hrefs}>
        {(current) => (
          <nav className="p-nav" aria-label={label}>
            {found.map((group) => (
              <div key={group.title} className="p-grp">
                <p className="p-grp-title">{group.title}</p>
                <ul>
                  {group.items.map((i) => {
                    if (!i.children) {
                      return (
                        <li key={i.href}>
                          <MenuLink item={i} current={current} plainLinks={plainLinks} badges={badges} onChoose={onChoose} />
                        </li>
                      );
                    }
                    const Icon = ICONS[i.icon];
                    // Held open while searching, and while the page shown is one of these: a click then changes nothing.
                    const held = wanted !== '' || i.children.some((child) => child.href === current);
                    const open = held || !shut.includes(i.label);
                    return (
                      <li key={i.label}>
                        <button
                          type="button"
                          className="p-item p-fold"
                          aria-expanded={open}
                          aria-disabled={held || undefined}
                          onClick={() => {
                            if (!held) setShut((s) => (s.includes(i.label) ? s.filter((l) => l !== i.label) : [...s, i.label]));
                          }}
                        >
                          <Icon aria-hidden="true" size={20} />
                          <span className="p-lb">{i.label}</span>
                          <ChevronDown aria-hidden="true" size={18} className="p-chev" />
                        </button>
                        <ul className="p-kids" data-shut={!open || undefined}>
                          {i.children.map((child) => (
                            <li key={child.href}>
                              <MenuLink item={child} current={current} plainLinks={plainLinks} badges={badges} onChoose={onChoose} />
                            </li>
                          ))}
                        </ul>
                      </li>
                    );
                  })}
                </ul>
              </div>
            ))}
            {found.length === 0 && <p className="p-none">No page with that name</p>}
          </nav>
        )}
      </CurrentItem>

      <details ref={profileRef} className="p-who">
        <summary className="p-item">
          <span className="p-avatar" aria-hidden="true">
            {person ? initials(person.name) : <User size={20} />}
          </span>
          <span className="p-lb">
            <b>{person?.name ?? 'Your account'}</b>
            {person && <small>{person.detail}</small>}
          </span>
          <ChevronRight aria-hidden="true" size={18} className="p-chev" />
        </summary>
        <div className="p-pop">
          <button type="button" onClick={onColours}>
            <Palette aria-hidden="true" size={20} />
            Colours
          </button>
          {signOut}
        </div>
      </details>
    </aside>
  );
}
