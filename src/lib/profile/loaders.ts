// Server-only profile loaders (Requirement 20). Uses the service client; do not
// import from client components. Own record only: the id comes from the verified
// session, never from input. Columns are explicit. The account email comes from
// the Auth_User, not from a table.
import { requireRole } from "@/lib/auth/guard";
import { createClient } from "@/lib/supabase/server";
import { createServiceClient } from "@/lib/supabase/service";

export interface CustomerProfile {
  full_name: string;
  phone: string;
  address: string;
  lga: string;
  /** Account (login) email from Supabase Auth. Read-only here. */
  account_email: string | null;
}

export interface WasteManagerProfile {
  business_name: string;
  contact_person: string;
  phone: string;
  business_address: string;
  service_areas: string[];
  waste_types: string[];
  staff_count: number;
  vehicle_count: number;
  years_in_operation: number;
  cac_number: string | null;
  /** Read-only information; never editable by the Waste Manager. */
  status: string;
  /** Account (login) email from Supabase Auth. Read-only here. */
  account_email: string | null;
}

async function accountEmail(): Promise<string | null> {
  const supabase = await createClient();
  const { data } = await supabase.auth.getUser();
  return data?.user?.email ?? null;
}

/** Throws AuthError when not an authenticated CUSTOMER. Null if unreadable. */
export async function getCustomerProfile(): Promise<CustomerProfile | null> {
  const ctx = await requireRole("CUSTOMER");
  if (!ctx.customerId) return null;
  const { data, error } = await createServiceClient()
    .from("customers")
    .select("full_name, phone, address, lga")
    .eq("id", ctx.customerId)
    .maybeSingle();
  if (error || !data) return null;
  return {
    full_name: data.full_name,
    phone: data.phone,
    address: data.address,
    lga: data.lga,
    account_email: await accountEmail(),
  };
}

/** Throws AuthError when not an authenticated WASTE_MANAGER. Null if unreadable. */
export async function getWasteManagerProfile(): Promise<WasteManagerProfile | null> {
  const ctx = await requireRole("WASTE_MANAGER");
  if (!ctx.collectorId) return null;
  const { data, error } = await createServiceClient()
    .from("collectors")
    .select(
      "business_name, contact_person, phone, business_address, service_areas, waste_types, staff_count, vehicle_count, years_in_operation, cac_number, status"
    )
    .eq("id", ctx.collectorId)
    .maybeSingle();
  if (error || !data) return null;
  return {
    business_name: data.business_name,
    contact_person: data.contact_person,
    phone: data.phone,
    business_address: data.business_address,
    service_areas: data.service_areas ?? [],
    waste_types: data.waste_types ?? [],
    staff_count: data.staff_count,
    vehicle_count: data.vehicle_count,
    years_in_operation: data.years_in_operation,
    cac_number: data.cac_number ?? null,
    status: data.status,
    account_email: await accountEmail(),
  };
}
