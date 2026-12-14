import { createServiceClient } from "@/lib/supabase/service";

/**
 * Server-side loader: ids of requests this Waste Manager has declined
 * (Requirements 13.4, 15.5). Uses the Service_Client, so it must only be
 * called from server code. Not a "use server" module on purpose: it is not a
 * client-callable action. Returns a Set for `isEligibleRequest`.
 */
export async function getDeclinedRequestIds(
  collectorId: string
): Promise<Set<string>> {
  if (!collectorId) return new Set();
  const service = createServiceClient();
  const { data, error } = await service
    .from("collection_request_responses")
    .select("request_id")
    .eq("collector_id", collectorId)
    .eq("decision", "DECLINED");
  if (error) throw new Error("Failed to load declined requests");
  return new Set((data ?? []).map((r: { request_id: string }) => r.request_id));
}
