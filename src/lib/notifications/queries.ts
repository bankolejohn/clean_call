// Notification list and read-state loaders (Requirements 19.6, 19.7, 25.4).
//
// Reads and writes run on the Service_Client but are ALWAYS scoped by
// `recipient_user_id = <verified session user id>`. The user id is never taken
// from client input. Another user's notification is indistinguishable from a
// nonexistent one. Marking read changes `read_at` only.

import { createServiceClient } from '@/lib/supabase/service';
import { requireRole } from '@/lib/auth/guard';
import type { Notification } from '@/types';

export const NOTIFICATION_PAGE_SIZE = 20;

/** Explicit column list. */
const NOTIFICATION_COLUMNS = 'id, recipient_user_id, type, title, message, request_id, read_at, created_at';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export interface NotificationPage {
  items: Notification[];
  total: number;
  unread: number;
  page: number;
  pageSize: number;
}

function normalizePage(page: number): number {
  return Number.isInteger(page) && page >= 1 ? page : 1;
}

// ---- User-id scoped cores (the id MUST come from the verified session) ------

export async function countUnreadForUser(userId: string): Promise<number> {
  if (!userId) return 0;
  try {
    const { count, error } = await createServiceClient()
      .from('notifications')
      .select('id', { count: 'exact', head: true })
      .eq('recipient_user_id', userId)
      .is('read_at', null);
    return error ? 0 : (count ?? 0);
  } catch {
    return 0;
  }
}

export async function listRecentNotificationsForUser(userId: string, limit = 5): Promise<Notification[]> {
  if (!userId) return [];
  try {
    const { data, error } = await createServiceClient()
      .from('notifications')
      .select(NOTIFICATION_COLUMNS)
      .eq('recipient_user_id', userId)
      .order('created_at', { ascending: false })
      .limit(limit);
    if (error || !data) return [];
    return data as unknown as Notification[];
  } catch {
    return [];
  }
}

export async function listNotificationsForUser(userId: string, page = 1): Promise<NotificationPage> {
  const p = normalizePage(page);
  const empty: NotificationPage = { items: [], total: 0, unread: 0, page: p, pageSize: NOTIFICATION_PAGE_SIZE };
  if (!userId) return empty;
  try {
    const from = (p - 1) * NOTIFICATION_PAGE_SIZE;
    const { data, count, error } = await createServiceClient()
      .from('notifications')
      .select(NOTIFICATION_COLUMNS, { count: 'exact' })
      .eq('recipient_user_id', userId)
      .order('created_at', { ascending: false })
      .range(from, from + NOTIFICATION_PAGE_SIZE - 1);
    if (error || !data) return empty;
    const items = data as unknown as Notification[];
    return {
      items,
      total: count ?? items.length,
      unread: await countUnreadForUser(userId),
      page: p,
      pageSize: NOTIFICATION_PAGE_SIZE,
    };
  } catch {
    return empty;
  }
}

/**
 * Marks one of the user's own notifications read (idempotent). Returns false
 * for a nonexistent, malformed or foreign id (all identical to the caller).
 */
export async function markReadForUser(userId: string, id: string): Promise<boolean> {
  if (!userId || typeof id !== 'string' || !UUID_RE.test(id)) return false;
  try {
    const service = createServiceClient();
    const { data: own, error } = await service
      .from('notifications')
      .select('id')
      .eq('id', id)
      .eq('recipient_user_id', userId)
      .maybeSingle();
    if (error || !own) return false;
    // Only read_at changes; already-read rows are left untouched.
    await service
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('id', id)
      .eq('recipient_user_id', userId)
      .is('read_at', null);
    return true;
  } catch {
    return false;
  }
}

export async function markAllReadForUser(userId: string): Promise<void> {
  if (!userId) return;
  try {
    await createServiceClient()
      .from('notifications')
      .update({ read_at: new Date().toISOString() })
      .eq('recipient_user_id', userId)
      .is('read_at', null);
  } catch {
    // best-effort
  }
}

// ---- Session-scoped wrappers (CUSTOMER or WASTE_MANAGER) --------------------

export async function listMyNotifications(page = 1): Promise<NotificationPage> {
  const ctx = await requireRole('CUSTOMER', 'WASTE_MANAGER');
  return listNotificationsForUser(ctx.userId, page);
}

export async function countUnread(): Promise<number> {
  const ctx = await requireRole('CUSTOMER', 'WASTE_MANAGER');
  return countUnreadForUser(ctx.userId);
}

export async function markRead(id: string): Promise<boolean> {
  const ctx = await requireRole('CUSTOMER', 'WASTE_MANAGER');
  return markReadForUser(ctx.userId, id);
}

export async function markAllRead(): Promise<void> {
  const ctx = await requireRole('CUSTOMER', 'WASTE_MANAGER');
  await markAllReadForUser(ctx.userId);
}
