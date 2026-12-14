import { createServiceClient } from "@/lib/supabase/service";
import { getSessionContext } from "@/lib/auth/session-context";
import { getDeclinedRequestIds } from "@/lib/requests/declined-requests";
import { isEligibleRequest, type EligibilityCollector } from "@/lib/utils/eligibility";
import { MESSAGES } from "@/lib/constants/messages";
import type { EligibleRequestView } from "@/types";

/** Explicit projection. Never add internal_notes, tracking_token or customer fields. */
export const AVAILABLE_REQUEST_COLUMNS =
  "id, request_number, lga, waste_type, estimated_quantity, bin_bag_count, preferred_pickup_date, preferred_pickup_time, additional_notes, status, created_at";

export const AVAILABLE_FETCH_LIMIT = 200;
export const AVAILABLE_PAGE_SIZE = 20;

export interface AvailableRequestsResult {
  items: EligibleRequestView[];
  /** Eligible count within the bounded candidate set (for the dashboard). */
  total: number;
  page: number;
  pageSize: number;
  message: string | null;
}

const empty = (page: number, message: string | null): AvailableRequestsResult => ({
  items: [],
  total: 0,
  page,
  pageSize: AVAILABLE_PAGE_SIZE,
  message,
});

type Candidate = EligibleRequestView;

async function loadCandidates(
  collectorId: string,
  collector: EligibilityCollector,
  extra?: { id: string }
): Promise<Candidate[]> {
  const areas = collector.service_areas ?? [];
  if (areas.length === 0) return [];
  const service = createServiceClient();
  let q = service
    .from("collection_requests")
    .select(AVAILABLE_REQUEST_COLUMNS)
    .is("collector_id", null)
    .in("status", ["PENDING", "UNDER_REVIEW"])
    .in("lga", areas);
  if (extra) q = q.eq("id", extra.id);
  const { data, error } = await q
    .order("created_at", { ascending: true })
    .limit(AVAILABLE_FETCH_LIMIT);
  if (error) throw new Error("Failed to load available requests");
  const rows = (data ?? []) as unknown as Candidate[];
  const declined = await getDeclinedRequestIds(collectorId);
  return rows
    .filter((r) =>
      isEligibleRequest({ ...r, collector_id: null }, collector, declined)
    )
    .map(toView);
}

function toView(r: Candidate): EligibleRequestView {
  return {
    id: r.id,
    request_number: r.request_number,
    lga: r.lga,
    waste_type: r.waste_type,
    estimated_quantity: r.estimated_quantity,
    bin_bag_count: r.bin_bag_count,
    preferred_pickup_date: r.preferred_pickup_date,
    preferred_pickup_time: r.preferred_pickup_time,
    additional_notes: r.additional_notes,
    status: r.status,
    created_at: r.created_at,
  };
}

async function loadCollector(collectorId: string): Promise<EligibilityCollector | null> {
  const service = createServiceClient();
  const { data, error } = await service
    .from("collectors")
    .select("status, service_areas, waste_types")
    .eq("id", collectorId)
    .maybeSingle();
  if (error || !data) return null;
  return data as EligibilityCollector;
}

/** Eligible requests for the session's Waste Manager (Requirements 13, 25.6, 31). */
export async function listAvailableRequests(page = 1): Promise<AvailableRequestsResult> {
  const p = Number.isInteger(page) && page >= 1 ? page : 1;
  const ctx = await getSessionContext();
  if (!ctx || ctx.role !== "WASTE_MANAGER" || !ctx.collectorId) return empty(p, null);
  if (ctx.collectorStatus !== "Active") {
    return empty(p, MESSAGES.WASTE_MANAGER_NOT_APPROVED);
  }
  const collector = await loadCollector(ctx.collectorId);
  if (!collector || collector.status !== "Active") {
    return empty(p, MESSAGES.WASTE_MANAGER_NOT_APPROVED);
  }
  const all = await loadCandidates(ctx.collectorId, collector);
  const start = (p - 1) * AVAILABLE_PAGE_SIZE;
  return {
    items: all.slice(start, start + AVAILABLE_PAGE_SIZE),
    total: all.length,
    page: p,
    pageSize: AVAILABLE_PAGE_SIZE,
    message: null,
  };
}

/** Id-scoped variant: the safe view if the request is eligible for the session collector, else null. */
export async function getAvailableRequestById(
  requestId: string
): Promise<EligibleRequestView | null> {
  if (!requestId || typeof requestId !== "string") return null;
  const ctx = await getSessionContext();
  if (!ctx || ctx.role !== "WASTE_MANAGER" || !ctx.collectorId) return null;
  if (ctx.collectorStatus !== "Active") return null;
  const collector = await loadCollector(ctx.collectorId);
  if (!collector || collector.status !== "Active") return null;
  const rows = await loadCandidates(ctx.collectorId, collector, { id: requestId });
  return rows[0] ?? null;
}
