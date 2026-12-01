// Waste Manager My Jobs and dashboard loaders (Requirements 12.2, 12.3, 16.1-16.4, 25.4, 25.6).
//
// Waste Managers have no direct SELECT on collection_requests (RLS), so reads run on the
// Service_Client, scoped by the server-derived collectorId, with EXPLICIT column lists.
// internal_notes and tracking_token are never selected. Customer name and phone are
// selected but only mapped through for ACCEPTED, EN_ROUTE and COMPLETED jobs.
// Reading job history does not require Active status; status-changing actions gate that elsewhere.

import { createServiceClient } from '@/lib/supabase/service';
import { requireRole } from '@/lib/auth/guard';
import { REQUEST_STATUSES, type RequestStatus } from '@/lib/constants/request-status';
import { wasteManagerJobBucket, type WasteManagerJobBucket } from '@/lib/utils/request-views';
import { listAvailableRequests } from '@/lib/waste-manager/available-requests';
import { listRecentNotificationsForUser } from '@/lib/notifications/queries';
import type { Notification, WasteManagerJobView } from '@/types';

export type JobView = WasteManagerJobBucket;
export const JOB_VIEWS: readonly JobView[] = ['Accepted', 'Active', 'Completed', 'Cancelled'];
export const JOB_PAGE_SIZE = 10;

/** Statuses for which the customer's name and phone are shown (Requirement 16.4). */
const CONTACT_VISIBLE_STATUSES: readonly RequestStatus[] = ['ACCEPTED', 'EN_ROUTE', 'COMPLETED'];

/** Explicit column list. Deliberately excludes internal_notes, tracking_token, email, customer_id. */
const JOB_COLUMNS =
  'id, request_number, full_name, phone, pickup_address, lga, waste_type, estimated_quantity, ' +
  'bin_bag_count, preferred_pickup_date, preferred_pickup_time, additional_notes, status, ' +
  'assigned_at, accepted_at, en_route_at, completed_at, cancelled_at, created_at';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

type JobRow = WasteManagerJobView & { created_at: string };

export interface MyJobsPage {
  items: WasteManagerJobView[];
  total: number;
  page: number;
  pageSize: number;
  view: JobView;
}

export interface JobActivityEntry {
  request_id: string;
  request_number: string;
  status: RequestStatus;
  at: string;
}

export interface WasteManagerDashboard {
  /** Eligible open requests (bounded candidate set). */
  eligibleCount: number;
  activeJobs: number;
  completedJobs: number;
  recentActivity: JobActivityEntry[];
  /** The session user's most recent notifications. */
  notifications?: Notification[];
}

/** Whitelist mapper: unknown columns never pass through; contact only for allowed statuses. */
export function toWasteManagerJobView(row: WasteManagerJobView): WasteManagerJobView {
  const showContact = CONTACT_VISIBLE_STATUSES.includes(row.status);
  return {
    id: row.id,
    request_number: row.request_number,
    full_name: showContact ? (row.full_name ?? null) : null,
    phone: showContact ? (row.phone ?? null) : null,
    pickup_address: row.pickup_address,
    lga: row.lga,
    waste_type: row.waste_type,
    estimated_quantity: row.estimated_quantity,
    bin_bag_count: row.bin_bag_count,
    preferred_pickup_date: row.preferred_pickup_date,
    preferred_pickup_time: row.preferred_pickup_time,
    additional_notes: row.additional_notes,
    status: row.status,
    assigned_at: row.assigned_at,
    accepted_at: row.accepted_at,
    en_route_at: row.en_route_at,
    completed_at: row.completed_at,
    cancelled_at: row.cancelled_at,
  };
}

function normalizeView(view: string): JobView {
  return (JOB_VIEWS as readonly string[]).includes(view) ? (view as JobView) : 'Accepted';
}

/** Scoped list. `collectorId` must be server-derived (session context), never client input. */
export async function listJobsForCollector(collectorId: string, view: string = 'Accepted', page = 1): Promise<MyJobsPage> {
  const v = normalizeView(view);
  const p = Number.isInteger(page) && page >= 1 ? page : 1;
  const empty: MyJobsPage = { items: [], total: 0, page: p, pageSize: JOB_PAGE_SIZE, view: v };
  if (!collectorId) return empty;

  const statuses = REQUEST_STATUSES.filter((s) => wasteManagerJobBucket(s) === v);
  const from = (p - 1) * JOB_PAGE_SIZE;
  const { data, count, error } = await createServiceClient()
    .from('collection_requests')
    .select(JOB_COLUMNS, { count: 'exact' })
    .eq('collector_id', collectorId)
    .in('status', statuses)
    .order('created_at', { ascending: false })
    .range(from, from + JOB_PAGE_SIZE - 1);
  if (error || !data) return empty;

  const rows = data as unknown as JobRow[];
  return { items: rows.map(toWasteManagerJobView), total: count ?? rows.length, page: p, pageSize: JOB_PAGE_SIZE, view: v };
}

/** Own job only. Foreign, unassigned, malformed and nonexistent ids all yield null. */
export async function getJobDetailForCollector(collectorId: string, id: string): Promise<WasteManagerJobView | null> {
  if (!collectorId || !UUID_RE.test(id)) return null;
  const { data, error } = await createServiceClient()
    .from('collection_requests')
    .select(JOB_COLUMNS)
    .eq('id', id)
    .eq('collector_id', collectorId)
    .maybeSingle();
  if (error || !data) return null;
  return toWasteManagerJobView(data as unknown as JobRow);
}

const DASHBOARD_SCAN_LIMIT = 500;
const RECENT_ACTIVITY_LIMIT = 5;

function latestEvent(r: WasteManagerJobView): string | null {
  const stamps = [r.assigned_at, r.accepted_at, r.en_route_at, r.completed_at, r.cancelled_at].filter(
    (s): s is string => !!s,
  );
  return stamps.length ? stamps.reduce((a, b) => (a >= b ? a : b)) : null;
}

/** Typed hook for the eligible-request count; any failure yields 0. */
async function countEligibleRequests(): Promise<number> {
  try {
    return (await listAvailableRequests(1)).total;
  } catch {
    return 0;
  }
}

export async function getDashboardForCollector(
  collectorId: string,
  eligibleCount: () => Promise<number> = countEligibleRequests,
  userId?: string,
): Promise<WasteManagerDashboard> {
  const result: WasteManagerDashboard = {
    eligibleCount: 0,
    activeJobs: 0,
    completedJobs: 0,
    recentActivity: [],
    notifications: [],
  };
  if (!collectorId) return result;

  if (userId) result.notifications = await listRecentNotificationsForUser(userId);
  result.eligibleCount = await eligibleCount();

  const { data, error } = await createServiceClient()
    .from('collection_requests')
    .select(JOB_COLUMNS)
    .eq('collector_id', collectorId)
    .order('created_at', { ascending: false })
    .limit(DASHBOARD_SCAN_LIMIT);
  if (error || !data) return result;

  const jobs = (data as unknown as JobRow[]).map(toWasteManagerJobView);
  result.activeJobs = jobs.filter((j) => wasteManagerJobBucket(j.status) === 'Active').length;
  result.completedJobs = jobs.filter((j) => j.status === 'COMPLETED').length;
  result.recentActivity = jobs
    .map((j) => ({ request_id: j.id, request_number: j.request_number, status: j.status, at: latestEvent(j) }))
    .filter((e): e is JobActivityEntry => !!e.at)
    .sort((a, b) => b.at.localeCompare(a.at))
    .slice(0, RECENT_ACTIVITY_LIMIT);
  return result;
}

// Session-scoped wrappers: the collectorId comes only from the server-verified session.

export async function listMyJobs(view: string = 'Accepted', page = 1): Promise<MyJobsPage> {
  const ctx = await requireRole('WASTE_MANAGER');
  return listJobsForCollector(ctx.collectorId ?? '', view, page);
}

export async function getMyJobDetail(id: string): Promise<WasteManagerJobView | null> {
  const ctx = await requireRole('WASTE_MANAGER');
  return getJobDetailForCollector(ctx.collectorId ?? '', id);
}

export async function getWasteManagerDashboard(): Promise<WasteManagerDashboard> {
  const ctx = await requireRole('WASTE_MANAGER');
  return getDashboardForCollector(ctx.collectorId ?? '', undefined, ctx.userId);
}
