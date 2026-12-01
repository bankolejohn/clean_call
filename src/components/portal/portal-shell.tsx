import Link from 'next/link';
import { LogOut } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { PortalNav } from './portal-nav';
import {
  PORTAL_ROLE_LABEL,
  getPortalNav,
  type PortalNavItem,
  type PortalRole,
} from './nav-config';

export interface PortalShellProps {
  role: PortalRole;
  /** Defaults to the nav for the role. */
  navItems?: readonly PortalNavItem[];
  /** Unread notification count; the badge is hidden when 0. */
  unreadCount?: number;
  /** Server action used as the logout form action (e.g. `logoutUser`). */
  logoutAction: () => void | Promise<void>;
  /** Where the brand links to. Defaults to the first nav item. */
  homeHref?: string;
  /** Test/preview override for the active path. */
  activePath?: string;
  children: React.ReactNode;
}

export function PortalShell({
  role,
  navItems,
  unreadCount = 0,
  logoutAction,
  homeHref,
  activePath,
  children,
}: PortalShellProps) {
  const items = navItems ?? getPortalNav(role);
  const roleLabel = PORTAL_ROLE_LABEL[role];

  return (
    <div className="flex min-h-screen w-full max-w-full flex-col overflow-x-hidden bg-background text-foreground">
      <header className="sticky top-0 z-30 w-full border-b bg-background">
        <div className="mx-auto flex w-full max-w-7xl items-center justify-between gap-2 px-4 py-2">
          <div className="flex min-w-0 items-center gap-3">
            <Link
              href={homeHref ?? items[0]?.href ?? '/'}
              className="flex min-h-11 items-center text-lg font-bold text-primary"
            >
              CleanCall
            </Link>
            <span className="truncate rounded-full bg-primary/10 px-2 py-0.5 text-xs font-medium text-primary">
              {roleLabel}
            </span>
          </div>

          <nav aria-label="Primary" className="hidden min-w-0 md:block">
            <PortalNav items={items} unreadCount={unreadCount} variant="top" activePath={activePath} />
          </nav>

          <form action={logoutAction}>
            <Button type="submit" variant="outline" className="min-h-11 min-w-11 px-3">
              <LogOut aria-hidden="true" />
              <span className="hidden sm:inline">Logout</span>
              <span className="sr-only sm:hidden">Logout</span>
            </Button>
          </form>
        </div>
      </header>

      <main id="main-content" className="mx-auto w-full min-w-0 max-w-7xl flex-1 px-4 py-6 pb-24 md:pb-6">
        {children}
      </main>

      <nav
        aria-label="Primary mobile"
        className="fixed inset-x-0 bottom-0 z-30 border-t bg-background px-1 pb-[env(safe-area-inset-bottom)] md:hidden"
      >
        <PortalNav items={items} unreadCount={unreadCount} variant="bottom" activePath={activePath} />
      </nav>
    </div>
  );
}
