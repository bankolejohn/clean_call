'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { Bell, ClipboardList, LayoutDashboard, PlusCircle, User } from 'lucide-react';
import { cn } from '@/lib/utils';
import type { PortalIconName, PortalNavItem } from './nav-config';

const ICONS = {
  dashboard: LayoutDashboard,
  request: PlusCircle,
  list: ClipboardList,
  bell: Bell,
  profile: User,
} satisfies Record<PortalIconName, unknown>;

export function isActivePath(pathname: string | null, href: string): boolean {
  if (!pathname) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function UnreadBadge({ count }: { count: number }) {
  if (!count || count < 1) return null;
  return (
    <span
      data-testid="unread-badge"
      aria-label={`${count} unread notifications`}
      className="ml-1 inline-flex min-w-5 items-center justify-center rounded-full bg-destructive px-1.5 text-[11px] font-semibold leading-5 text-destructive-foreground"
    >
      {count > 99 ? '99+' : count}
    </span>
  );
}

interface PortalNavProps {
  items: readonly PortalNavItem[];
  unreadCount: number;
  variant: 'top' | 'bottom';
  /** Overrides usePathname (useful for tests and previews). */
  activePath?: string;
}

export function PortalNav({ items, unreadCount, variant, activePath }: PortalNavProps) {
  const pathname = usePathname();
  const current = activePath ?? pathname;
  const bottom = variant === 'bottom';

  return (
    <ul
      className={cn(
        'flex min-w-0 gap-1',
        bottom ? 'w-full items-stretch justify-between' : 'items-center',
      )}
    >
      {items.map((item) => {
        const active = isActivePath(current, item.href);
        const Icon = ICONS[item.icon];
        return (
          <li key={item.href} className={cn(bottom && 'min-w-0 flex-1')}>
            <Link
              href={item.href}
              aria-current={active ? 'page' : undefined}
              className={cn(
                'relative flex min-h-11 min-w-11 items-center justify-center rounded-md text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                bottom ? 'flex-col gap-0.5 px-1 py-1 text-[11px]' : 'gap-2 px-3 py-2',
                active
                  ? 'bg-primary/10 text-primary'
                  : 'text-muted-foreground hover:bg-accent hover:text-accent-foreground',
              )}
            >
              <span className="relative inline-flex">
                <Icon className="size-5 shrink-0" aria-hidden="true" />
                {bottom && item.isNotifications && unreadCount > 0 && (
                  <span className="absolute -right-2 -top-1">
                    <UnreadBadge count={unreadCount} />
                  </span>
                )}
              </span>
              <span className={cn(bottom && 'max-w-full truncate')}>{item.label}</span>
              {!bottom && item.isNotifications && <UnreadBadge count={unreadCount} />}
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
