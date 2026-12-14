"use server";

import { requireRole, AuthError } from "@/lib/auth/guard";
import { markReadForUser, markAllReadForUser } from "@/lib/notifications/queries";
import type { ActionResult } from "@/types";

const NOT_FOUND = "Notification not found.";

/** Marks one of the session user's own notifications read. Foreign and missing ids look identical. */
export async function markNotificationRead(id: string): Promise<ActionResult> {
  try {
    const ctx = await requireRole("CUSTOMER", "WASTE_MANAGER");
    const ok = await markReadForUser(ctx.userId, id);
    return ok ? { success: true } : { success: false, error: NOT_FOUND };
  } catch (err) {
    if (err instanceof AuthError) return { success: false, error: NOT_FOUND };
    throw err;
  }
}

/** Marks all of the session user's own notifications read. */
export async function markAllNotificationsRead(): Promise<ActionResult> {
  try {
    const ctx = await requireRole("CUSTOMER", "WASTE_MANAGER");
    await markAllReadForUser(ctx.userId);
    return { success: true };
  } catch (err) {
    if (err instanceof AuthError) return { success: false, error: NOT_FOUND };
    throw err;
  }
}
