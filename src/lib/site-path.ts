import { usePathname } from 'next/navigation';

/**
 * usePathname() for the public menu and floating buttons. When Vercel prerenders the home page the server
 * reads "/index" while the browser reads "/"; rendering different HTML for the two breaks hydration
 * (React error #418). Treat both as home.
 */
export function useSitePath(): string {
  const pathname = usePathname();
  return pathname === '/index' ? '/' : pathname;
}
