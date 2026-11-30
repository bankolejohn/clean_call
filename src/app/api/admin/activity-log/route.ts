import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";
import { guardApi } from "@/lib/auth/guard";
import type { ActivityLogEntry } from "@/types";

// Cap the number of entries returned so the log read stays bounded.
const MAX_ENTRIES = 200;

export async function GET() {
  const guard = await guardApi("ADMIN");
  if (!guard.ok) return guard.response;

  const supabase = await createClient();

  // Admins read the activity log via the authenticated SELECT policy.
  const { data, error } = await supabase
    .from("activity_log")
    .select("*")
    .order("created_at", { ascending: false })
    .limit(MAX_ENTRIES);

  if (error) {
    return NextResponse.json(
      { error: "An unexpected error occurred. Please try again." },
      { status: 500 }
    );
  }

  return NextResponse.json((data as ActivityLogEntry[]) || []);
}
