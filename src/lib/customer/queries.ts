// Customer portal read loaders (Requirements 6.2, 6.3, 9.1-9.5, 10.1-10.4, 25.4, 25.6).
//
// Customers have no direct SELECT on collection_requests (RLS), so reads run on the
// Service_Client, scoped by the server-derived customerId, with EXPLICIT column lists.
// internal_notes and tracking_token are never selected; collector_id is selected only to
// resolve the Waste Manager business name and is stripped by the mapper.

import { createServiceClient } from '@/lib/supabase/service';
import { requireRole } from '@/lib/auth/guard';
import { REQUEST_STATUSES, type RequestStatus } from '@/lib/constants/request-status';
import { inCustomerView, type CustomerViewBucket } from '@/lib/utils/request-views';
import { listRecentNotificationsForUser } from '@/lib/notifications/queries';
import type { CustomerRequestView, Notification } from '@/types';

export type CustomerView = 'All' | Exclude<CustomerViewBucket, 'All-only'>;
export const CUSTOMER_VIEWS: readonly CustomerView[] = ['All', 'Pending', 'Active', 'Completed', 'Cancelled'];
export const CUSTOMER_PAGE_SIZE = 10;

/** Statuses for which the assigned Waste Manager's business name is shown. */
const COLLECTOR_VISIBLE_STATUSES: readonly RequestStatus[] = ['ASSIGNED', 'ACCEPTED', 'EN_ROUTE', 'COMPLETED'];

/** Explicit column list. Deliberately excludes internal_notes, tracking_token, full_name, phone, email. */
const CUSTOMER_COLUMNS =
  'id, request_number, pickup_address, lga, waste_type, estimated_quantity, bin_bag_count, ' +
  'preferred_pickup_date, preferred_pickup_time, additional_notes, status, collector_id, ' +
  'created_at, reviewed_at, assigned_at, accepted_at, en_route_at, completed_at, cancelled_at';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface CustomerRequestRow extends CustomerRequestView {
  collector_id: string | null;
}

/** Customer-facing request: the view plus the Waste Manager business name (never contact details). */
export interface CustomerRequestItem extends CustomerRequestView {
  waste_manager_business_name: string | null;
}

export interface CustomerTimelineEntry {
  status: RequestStatus;
  at: string;
}

export interface CustomerRequestDetail extends CustomerRequestItem {
  timeline: CustomerTimelineEntry[];
}

export interface CustomerRequestPage {
  items: CustomerRequestItem[];
  total: number;
  page: number;
  pageSize: number;
  view: CustomerView;
}

export interface CustomerDashboard {
  activeCount: number;
  pendingCount: number;
  currentCollection: CustomerRequestItem | null;
  nextCollection: CustomerRequestItem | null;
  recentlyCompleted: CustomerRequestItem[];
  /** The session user's most recent notifications. */
  recentNotifications: Notification[];
}

/** Maps a DB row to the customer-safe shape. Whitelist copy: unknown columns never pass through. */
export function toCustomerRequestView(row: CustomerRequestRow | CustomerRequestView): CustomerRequestView {
  return {
    id: row.id,
    request_number: row.request_number,
    pickup_address: row.pickup_address,
    lga: row.lga,
    waste_type: row.waste_type,
    estimated_quantity: row.estimated_quantity,
    bin_bag_count: row.bin_bag_count,
    preferred_pickup_date: row.preferred_pickup_date,
    preferred_pickup_time: row.preferred_pickup_time,
    additional_notes: row.additional_notes,
    status: row.status,
    created_at: row.created_at,
    reviewed_at: row.reviewed_at,
    assigned_at: row.assigned_at,
    accepted_at: row.accepted_at,
    en_route_at: row.en_route_at,
    completed_at: row.completed_at,
    cancelled_at: row.cancelled_at,
  };
}

export function buildCustomerTimeline(v: CustomerRequestView): CustomerTimelineEntry[] {
  const steps: Array<[RequestStatus, string | null]> = [
    ['PENDING', v.created_at],
    ['UNDER_REVIEW', v.reviewed_at],
    ['ASSIGNED', v.assigned_at],
    ['ACCEPTED', v.accepted_at],
    ['EN_ROUTE', v.en_route_at],
    ['COMPLETED', v.completed_at],
    ['CANCELLED', v.cancelled_at],
  ];
  return steps.filter((s): s is [RequestStatus, string] => !!s[1]).map(([status, at]) => ({ status, at }));
}

async function resolveBusinessNames(rows: CustomerRequestRow[]): Promise<Map<string, string>> {
  const ids = [
    ...new Set(
      rows
        .filter((r) => r.collector_id && COLLECTOR_VISIBLE_STATUSES.includes(r.status))
        .map((r) => r.collector_id as string),
    ),
  ];
  const names = new Map<string, string>();
  if (ids.length === 0) return names;
  const { data } = await createServiceClient().from('collectors').select('id, business_name').in('id', ids);
  for (const c of (data ?? []) as Array<{ id: string; business_name: string }>) names.set(c.id, c.business_name);
  return names;
}

function toItem(row: CustomerRequestRow, names: Map<string, string>): CustomerRequestItem {
  const show = !!row.collector_id && COLLECTOR_VISIBLE_STATUSES.includes(row.status);
  return {
    ...toCustomerRequestView(row),
    waste_manager_business_name: show ? (names.get(row.collector_id as string) ?? null) : null,
  };
}

function normalizeView(view: string): CustomerView {
  return (CUSTOMER_VIEWS as readonly string[]).includes(view) ? (view as CustomerView) : 'All';
}

/** Scoped list. `customerId` must be server-derived (session context), never client input. */
export async function listRequestsForCustomer(
  customerId: string,
  view: string = 'All',
  page = 1,
): Promise<CustomerRequestPage> {
  const v = normalizeView(view);
  const p = Number.isFinite(page) ? Math.max(1, Math.floor(page)) : 1;
  const empty = { items: [], total: 0, page: p, pageSize: CUSTOMER_PAGE_SIZE, view: v };
  if (!customerId) return empty;

  let q = createServiceClient()
    .from('collection_requests')
    .select(CUSTOMER_COLUMNS, { count: 'exact' })
    .eq('customer_id', customerId);
  if (v !== 'All') {
    q = q.in('status', REQUEST_STATUSES.filter((s) => inCustomerView(s, v)));
  }
  const from = (p - 1) * CUSTOMER_PAGE_SIZE;
  const { data, count, error } = await q
    .order('created_at', { ascending: false })
    .range(from, from + CUSTOMER_PAGE_SIZE - 1);
  if (error || !data) return empty;

  const rows = data as unknown as CustomerRequestRow[];
  const names = await resolveBusinessNames(rows);
  return { items: rows.map((r) => toItem(r, names)), total: count ?? rows.length, page: p, pageSize: CUSTOMER_PAGE_SIZE, view: v };
}

/** Own request only. Foreign, guest, malformed and nonexistent ids all yield null. */
export async function getRequestDetailForCustomer(
  customerId: string,
  id: string,
): Promise<CustomerRequestDetail | null> {
  if (!customerId || !UUID_RE.test(id)) return null;
  const { data, error } = await createServiceClient()
    .from('collection_requests')
    .select(CUSTOMER_COLUMNS)
    .eq('id', id)
    .eq('customer_id', customerId)
    .maybeSingle();
  if (error || !data) return null;
  const row = data as unknown as CustomerRequestRow;
  const names = await resolveBusinessNames([row]);
  const item = toItem(row, names);
  return { ...item, timeline: buildCustomerTimeline(item) };
}

const DASHBOARD_SCAN_LIMIT = 500;

/** `userId` (session-derived) enables the recent notifications panel; omitted -> empty list. */
export async function getDashboardForCustomer(customerId: string, userId?: string): Promise<CustomerDashboard> {
  const result: CustomerDashboard = {
    activeCount: 0,
    pendingCount: 0,
    currentCollection: null,
    nextCollection: null,
    recentlyCompleted: [],
    recentNotifications: [],
  };
  if (!customerId) return result;

  if (userId) result.recentNotifications = await listRecentNotificationsForUser(userId);

  const { data, error } = await createServiceClient()
    .from('collection_requests')
    .select(CUSTOMER_COLUMNS)
    .eq('customer_id', customerId)
    .order('created_at', { ascending: false })
    .limit(DASHBOARD_SCAN_LIMIT);
  if (error || !data) return result;

  const rows = data as unknown as CustomerRequestRow[];
  const names = await resolveBusinessNames(rows);
  const items = rows.map((r) => toItem(r, names));

  result.pendingCount = items.filter((i) => inCustomerView(i.status, 'Pending')).length;
  const active = items.filter((i) => inCustomerView(i.status, 'Active'));
  result.activeCount = active.length;
  result.currentCollection = active.find((i) => i.status === 'EN_ROUTE') ?? null;
  const upcoming = active
    .filter((i) => i.status === 'ASSIGNED' || i.status === 'ACCEPTED')
    .sort((a, b) => a.preferred_pickup_date.localeCompare(b.preferred_pickup_date));
  result.nextCollection = upcoming[0] ?? null;
  result.recentlyCompleted = items
    .filter((i) => i.status === 'COMPLETED')
    .sort((a, b) => (b.completed_at ?? '').localeCompare(a.completed_at ?? ''))
    .slice(0, 5);
  return result;
}

// Session-scoped wrappers: the customerId comes only from the server-verified session.

export async function listCustomerRequests(view: string = 'All', page = 1): Promise<CustomerRequestPage> {
  const ctx = await requireRole('CUSTOMER');
  return listRequestsForCustomer(ctx.customerId ?? '', view, page);
}

export async function getCustomerRequestDetail(id: string): Promise<CustomerRequestDetail | null> {
  const ctx = await requireRole('CUSTOMER');
  return getRequestDetailForCustomer(ctx.customerId ?? '', id);
}

export async function getCustomerDashboard(): Promise<CustomerDashboard> {
  const ctx = await requireRole('CUSTOMER');
  return getDashboardForCustomer(ctx.customerId ?? '', ctx.userId);
}
