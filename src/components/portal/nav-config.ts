import {
  CUSTOMER_ROUTES,
  WASTE_MANAGER_ROUTES,
} from '@/lib/constants/routes';

export type PortalRole = 'CUSTOMER' | 'WASTE_MANAGER';

export type PortalIconName =
  | 'dashboard'
  | 'request'
  | 'list'
  | 'bell'
  | 'profile';

export interface PortalNavItem {
  label: string;
  href: string;
  icon: PortalIconName;
  /** Marks the item that receives the unread notification badge. */
  isNotifications?: boolean;
}

export const CUSTOMER_NAV: readonly PortalNavItem[] = [
  { label: 'Dashboard', href: CUSTOMER_ROUTES.dashboard, icon: 'dashboard' },
  { label: 'Request Pickup', href: CUSTOMER_ROUTES.requestPickup, icon: 'request' },
  { label: 'My Requests', href: CUSTOMER_ROUTES.requests, icon: 'list' },
  { label: 'Notifications', href: CUSTOMER_ROUTES.notifications, icon: 'bell', isNotifications: true },
  { label: 'Profile', href: CUSTOMER_ROUTES.profile, icon: 'profile' },
];

export const WASTE_MANAGER_NAV: readonly PortalNavItem[] = [
  { label: 'Dashboard', href: WASTE_MANAGER_ROUTES.dashboard, icon: 'dashboard' },
  { label: 'Available Requests', href: WASTE_MANAGER_ROUTES.available, icon: 'request' },
  { label: 'My Jobs', href: WASTE_MANAGER_ROUTES.jobs, icon: 'list' },
  { label: 'Notifications', href: WASTE_MANAGER_ROUTES.notifications, icon: 'bell', isNotifications: true },
  { label: 'Profile', href: WASTE_MANAGER_ROUTES.profile, icon: 'profile' },
];

export const PORTAL_ROLE_LABEL: Record<PortalRole, string> = {
  CUSTOMER: 'Customer',
  WASTE_MANAGER: 'Waste Manager',
};

export function getPortalNav(role: PortalRole): readonly PortalNavItem[] {
  return role === 'CUSTOMER' ? CUSTOMER_NAV : WASTE_MANAGER_NAV;
}
