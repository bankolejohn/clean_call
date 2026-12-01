import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { guardApi } from "@/lib/auth/guard";
import { createServiceClient } from "@/lib/supabase/service";
import { deriveAccountState, fetchLinkedIds } from "@/lib/utils/account-state";
import type { Customer, PaginatedResponse } from "@/types";

export async function GET(request: NextRequest) {
  // Require a verified ADMIN session (401 unauthenticated, 403 wrong role)
  const guard = await guardApi("ADMIN");
  if (!guard.ok) return guard.response;

  const supabase = await createClient();

  // Parse query parameters
  const { searchParams } = request.nextUrl;
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const pageSize = Math.max(1, Math.min(100, parseInt(searchParams.get("pageSize") || "20", 10)));
  const search = searchParams.get("search") || "";
  const lga = searchParams.get("lga") || "";
  const category = searchParams.get("category") || "";
  const willingnessToPay = searchParams.get("willingness_to_pay") || "";
  const hasExistingCollection = searchParams.get("has_existing_collection") || "";
  const status = searchParams.get("status") || "";
  const dateFrom = searchParams.get("dateFrom") || "";
  const dateTo = searchParams.get("dateTo") || "";
  const interested = searchParams.get("interested") || "";

  // Build query
  let query = supabase
    .from("customers")
    .select("*", { count: "exact" });

  // Apply search filter (minimum 2 characters, case-insensitive)
  if (search.length >= 2) {
    const searchPattern = `%${search}%`;
    query = query.or(
      `full_name.ilike.${searchPattern},phone.ilike.${searchPattern},email.ilike.${searchPattern},address.ilike.${searchPattern}`
    );
  }

  // Apply LGA filter (exact match)
  if (lga) {
    query = query.eq("lga", lga);
  }

  // Apply category filter (exact match)
  if (category) {
    query = query.eq("category", category);
  }

  // Apply "Interested in Service" sub-view filter (willingness in {Yes, Maybe})
  // (Requirement 15.4). Handled at the API layer via .in(...).
  if (interested === "true") {
    query = query.in("willingness_to_pay", ["Yes", "Maybe - Depends on price"]);
  }

  // Apply willingness-to-pay filter (exact match)
  if (willingnessToPay) {
    query = query.eq("willingness_to_pay", willingnessToPay);
  }

  // Apply has-existing-collection filter (exact match)
  if (hasExistingCollection) {
    query = query.eq("has_existing_collection", hasExistingCollection);
  }

  // Apply status filter (exact match)
  if (status) {
    query = query.eq("status", status);
  }

  // Apply registration-date range filters
  if (dateFrom) {
    query = query.gte("created_at", dateFrom);
  }

  if (dateTo) {
    query = query.lte("created_at", dateTo);
  }

  // Apply ordering
  query = query.order("created_at", { ascending: false });

  // Apply pagination
  const from = (page - 1) * pageSize;
  const to = from + pageSize - 1;
  query = query.range(from, to);

  const { data, count, error } = await query;

  if (error) {
    return NextResponse.json(
      { error: "An unexpected error occurred. Please try again." },
      { status: 500 }
    );
  }

  // Additive: derive account_state with ONE batched lookup (service client).
  const rows = (data as Customer[]) || [];
  const linked = await fetchLinkedIds(
    () => createServiceClient(),
    "CUSTOMER",
    rows.map((r) => r.id)
  );
  const withState = rows.map((r) => {
    const hasLink = linked.has(r.id);
    return {
      ...r,
      has_account: hasLink,
      account_state: deriveAccountState("CUSTOMER", hasLink, null),
    };
  });

  const response: PaginatedResponse<Customer> = {
    data: withState,
    total: count || 0,
    page,
    pageSize,
  };

  return NextResponse.json(response);
}
