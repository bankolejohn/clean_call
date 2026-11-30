import { NextRequest, NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { guardApi } from "@/lib/auth/guard";
import type { Collector, PaginatedResponse } from "@/types";

export async function GET(request: NextRequest) {
  // Require a verified ADMIN session (401 unauthenticated, 403 wrong role)
  const guard = await guardApi("ADMIN");
  if (!guard.ok) return guard.response;

  const supabase = await createClient();

  const searchParams = request.nextUrl.searchParams;
  const page = Math.max(1, parseInt(searchParams.get("page") || "1", 10));
  const pageSize = Math.max(1, Math.min(100, parseInt(searchParams.get("pageSize") || "20", 10)));
  const search = searchParams.get("search") || "";
  const lga = searchParams.get("lga") || "";
  const status = searchParams.get("status") || "";
  const wantsMoreCustomers = searchParams.get("wants_more_customers") || "";

  // Build query
  let query = supabase
    .from("collectors")
    .select("*", { count: "exact" });

  // Apply search filter (case-insensitive, minimum 2 characters)
  if (search.length >= 2) {
    const searchPattern = `%${search}%`;
    query = query.or(
      `business_name.ilike.${searchPattern},contact_person.ilike.${searchPattern},phone.ilike.${searchPattern},email.ilike.${searchPattern},business_address.ilike.${searchPattern}`
    );
  }

  // Apply LGA filter (matches service_areas array contains)
  if (lga) {
    query = query.contains("service_areas", [lga]);
  }

  // Apply status filter (exact match)
  if (status) {
    query = query.eq("status", status);
  }

  // Apply wants-more-customers filter (exact match)
  if (wantsMoreCustomers) {
    query = query.eq("wants_more_customers", wantsMoreCustomers);
  }

  // Apply ordering and pagination
  const from = (page - 1) * pageSize;
  const to = page * pageSize - 1;

  query = query.order("created_at", { ascending: false }).range(from, to);

  const { data, count, error } = await query;

  if (error) {
    return NextResponse.json(
      { error: "An unexpected error occurred. Please try again." },
      { status: 500 }
    );
  }

  const response: PaginatedResponse<Collector> = {
    data: (data as Collector[]) || [],
    total: count || 0,
    page,
    pageSize,
  };

  return NextResponse.json(response);
}
