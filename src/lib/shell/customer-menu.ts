/*
 * The customer's menu, in its own file: the error page brings it to the browser, and the admin and seller menus
 * (menu.ts) must not come with it.
 */
import type { MenuGroup, MenuIcon, MenuItem } from './menu';

const item = (href: string, label: string, icon: MenuIcon): MenuItem => ({ href, label, icon });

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
