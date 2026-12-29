/*
 * The three menus of the signed-in pages (new look). Existing addresses only. The icons are names here and drawings in
 * components/shell/side-menu, so these lists can be built on the server and handed to the menu as plain data.
 */
import { visibleNav } from '@/lib/admin/nav';
import type { EssRole } from '@/lib/admin/types';
import { SELLER_ACTIVITY_PATH } from '@/lib/seller/activity';
import { SELLER_COMPANY_PATH } from '@/lib/seller/company';
import { SELLER_ENQUIRIES_PATH } from '@/lib/seller/enquiries';
import { SELLER_PRODUCTS_PATH } from '@/lib/seller/listings';
import { SELLER_MESSAGES_PATH } from '@/lib/seller/messages-page';

export type MenuIcon =
  | 'home'
  | 'ac'
  | 'inbox'
  | 'box'
  | 'check'
  | 'rupee'
  | 'shop'
  | 'text'
  | 'eye'
  | 'pin'
  | 'user'
  | 'message'
  | 'clock'
  | 'wrench'
  | 'shield'
  | 'phone'
  | 'globe'
  | 'calendar';

/** An item with `children` is not a link: it opens and closes them (its `href` only names it). */
export interface MenuItem {
  href: string;
  label: string;
  icon: MenuIcon;
  children?: MenuItem[];
}

export interface MenuGroup {
  title: string;
  items: MenuItem[];
}

const item = (href: string, label: string, icon: MenuIcon): MenuItem => ({ href, label, icon });

const ADMIN_GROUPS: readonly MenuGroup[] = [
  {
    title: 'Every day',
    items: [item('/admin', 'Overview', 'home'), item('/admin/enquiries', 'AC enquiries', 'ac'), item('/admin/requests', 'Requests', 'inbox'), item('/admin/price-calculator', 'Price calculator', 'rupee')],
  },
  {
    title: 'Shop',
    items: [
      {
        ...item('/admin/products', 'Products', 'box'),
        children: [item('/admin/products', 'All products', 'box'), item('/admin/listings', 'Listings to check', 'check'), item('/admin/prices', 'Prices', 'rupee')],
      },
      item('/admin/ac-models', 'AC models', 'ac'),
      item('/admin/sellers', 'Sellers', 'shop'),
    ],
  },
  {
    title: 'Website',
    items: [item('/admin/content', 'Website text', 'text'), item('/admin/display', 'Services shown', 'eye'), item('/admin/areas', 'Pincodes', 'pin')],
  },
  { title: 'Team', items: [item('/admin/users', 'Users', 'user')] },
];

/** The admin menu for this person: only the screens `visibleNav` allows; a group with none left is not shown. */
export function adminMenu(roles: readonly EssRole[]): MenuGroup[] {
  const allowed = new Set(visibleNav(roles).map((n) => n.href));
  const keep = (items: MenuItem[]): MenuItem[] =>
    items.flatMap((i) => {
      if (!i.children) return allowed.has(i.href) ? [i] : [];
      const children = keep(i.children);
      return children.length ? [{ ...i, children }] : [];
    });
  return ADMIN_GROUPS.map((g) => ({ title: g.title, items: keep(g.items) })).filter((g) => g.items.length > 0);
}

const sellerHome = item('/seller', 'Home', 'home');
const sellerEnquiries = item(SELLER_ENQUIRIES_PATH, 'Enquiries', 'ac');
const sellerProducts = item(SELLER_PRODUCTS_PATH, 'Products', 'box');
const sellerMessages = item(SELLER_MESSAGES_PATH, 'Messages', 'message');

export const SELLER_MENU: MenuGroup[] = [
  { title: 'Your shop', items: [sellerHome, sellerEnquiries, sellerProducts, sellerMessages] },
  { title: 'Your account', items: [item(SELLER_ACTIVITY_PATH, 'Activity', 'clock'), item(SELLER_COMPANY_PATH, 'Company', 'shop')] },
];

export const SELLER_BAR: MenuItem[] = [sellerHome, sellerEnquiries, sellerProducts, sellerMessages];

const customerHome = item('/account', 'Home', 'home');
const customerAcs = item('/account/acs', 'My ACs', 'ac');
const customerBills = item('/account/billing', 'Bills', 'rupee');

export const CUSTOMER_MENU: MenuGroup[] = [
  {
    title: 'Your home',
    items: [customerHome, customerAcs, item('/account/requests', 'Service history', 'wrench'), item('/account/amc', 'AMC', 'shield')],
  },
  { title: 'Payments', items: [customerBills] },
  { title: 'Your details', items: [item('/account/profile', 'Profile', 'user')] },
  { title: 'Help', items: [item('/track', 'Track a request', 'pin'), item('/contact', 'Contact ESS', 'phone'), item('/', 'ESS website', 'globe'), item('/legal/privacy', 'Privacy notice', 'text')] },
];

export const CUSTOMER_BAR: MenuItem[] = [customerHome, customerAcs, item('/book', 'Book', 'calendar'), customerBills];
