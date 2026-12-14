// Server-only: uses the service client. Do not import from client components.
import { requireRole } from "@/lib/auth/guard";
import { createServiceClient } from "@/lib/supabase/service";

/** Whitelisted profile values used to pre-fill the request form (Requirement 7.1). */
export interface CustomerPrefill {
  full_name: string;
  phone: string;
  email: string;
  lga: string;
  pickup_address: string;
}

/**
 * Returns the signed-in Customer's own profile values, scoped by the
 * session's customerId. Throws AuthError when not an authenticated CUSTOMER.
 * Returns null if the profile row cannot be read.
 */
export async function getCustomerPrefill(): Promise<CustomerPrefill | null> {
  const ctx = await requireRole("CUSTOMER");
  if (!ctx.customerId) return null;

  const service = createServiceClient();
  const { data, error } = await service
    .from("customers")
    .select("full_name, phone, email, lga, address")
    .eq("id", ctx.customerId)
    .maybeSingle();

  if (error || !data) return null;

  return {
    full_name: data.full_name,
    phone: data.phone,
    email: data.email ?? "",
    lga: data.lga,
    pickup_address: data.address,
  };
}
