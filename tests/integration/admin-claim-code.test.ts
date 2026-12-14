// @vitest-environment node
/**
 * Task 15.5: Admin Claim_Code issuance routes.
 * Validates: Requirements 2.9, 2.17, 21.4, 22.3, 22.4
 */
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { NextRequest } from 'next/server';
import { hashClaimCode } from '@/lib/auth/claim-codes';

type Row = Record<string, unknown>;
const db: Record<string, Row[]> = {};
let session: Row | null = null;
const logged: unknown[][] = [];

vi.mock('@/lib/auth/session-context', () => ({ getSessionContext: async () => session }));

vi.mock('@/lib/supabase/service', () => {
  const from = (table: string) => {
    const filters: Array<[string, unknown]> = [];
    let op = 'select';
    let payload: Row = {};
    const matches = () =>
      (db[table] ?? []).filter((r) => filters.every(([k, v]) => r[k] === v));
    const b: Record<string, unknown> = {};
    b.select = () => b;
    b.eq = (k: string, v: unknown) => (filters.push([k, v]), b);
    b.is = (k: string, v: unknown) => (filters.push([k, v]), b);
    b.insert = (row: Row) => ((op = 'insert'), (payload = row), b);
    b.update = (row: Row) => ((op = 'update'), (payload = row), b);
    const run = () => {
      if (op === 'insert') {
        (db[table] ??= []).push({ id: `id-${(db[table] ?? []).length + 1}`, used_at: null, ...payload });
      } else if (op === 'update') {
        for (const r of matches()) Object.assign(r, payload);
      }
      return { data: null, error: null };
    };
    b.maybeSingle = async () => ({ data: matches()[0] ?? null, error: null });
    b.then = (f: (v: unknown) => unknown) => Promise.resolve(run()).then(f);
    return b;
  };
  return { createServiceClient: () => ({ from }) };
});

import { POST as postCustomer } from '@/app/api/admin/customers/[id]/claim-code/route';
import { POST as postCollector } from '@/app/api/admin/collectors/[id]/claim-code/route';

const ADMIN = { userId: 'admin-1', role: 'ADMIN', customerId: null, collectorId: null, collectorStatus: null };
const call = (h: typeof postCustomer, id: string) =>
  h(new NextRequest('http://localhost/api/admin/x/claim-code', { method: 'POST' }), {
    params: Promise.resolve({ id }),
  });

beforeEach(() => {
  for (const k of Object.keys(db)) delete db[k];
  db.customers = [{ id: 'cust-1' }, { id: 'cust-2' }];
  db.collectors = [{ id: 'col-1' }];
  db.account_links = [{ id: 'l1', customer_id: 'cust-2', collector_id: null }];
  db.claim_codes = [];
  db.activity_log = [];
  session = ADMIN;
  logged.length = 0;
  for (const m of ['log', 'info', 'warn', 'error'] as const) {
    vi.spyOn(console, m).mockImplementation((...a: unknown[]) => void logged.push(a));
  }
});

describe('admin claim-code issuance', () => {
  it('issues for an unclaimed customer, storing only the hash', async () => {
    const res = await call(postCustomer, 'cust-1');
    expect(res.status).toBe(201);
    const body = await res.json();
    expect(body.code).toMatch(/^[A-Z0-9]{12}$/);
    const rows = db.claim_codes;
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ record_kind: 'CUSTOMER', customer_id: 'cust-1', code_hash: hashClaimCode(body.code) });
    expect(JSON.stringify(rows)).not.toContain(body.code);
    const ttl = new Date(rows[0].expires_at as string).getTime() - Date.now();
    expect(ttl).toBeGreaterThan(71.9 * 3600_000);
    expect(ttl).toBeLessThanOrEqual(72 * 3600_000);
  });

  it('issues for an unclaimed collector', async () => {
    const res = await call(postCollector, 'col-1');
    expect(res.status).toBe(201);
    expect(db.claim_codes[0]).toMatchObject({ record_kind: 'COLLECTOR', collector_id: 'col-1' });
  });

  it('rejects an already linked record with 409 and stores nothing', async () => {
    const res = await call(postCustomer, 'cust-2');
    expect(res.status).toBe(409);
    expect(db.claim_codes).toHaveLength(0);
  });

  it('returns 404 for a nonexistent record', async () => {
    expect((await call(postCustomer, 'nope')).status).toBe(404);
    expect((await call(postCollector, 'nope')).status).toBe(404);
    expect(db.claim_codes).toHaveLength(0);
  });

  it('reissue invalidates the earlier unused code', async () => {
    const first = await (await call(postCustomer, 'cust-1')).json();
    const second = await (await call(postCustomer, 'cust-1')).json();
    expect(first.code).not.toBe(second.code);
    const [a, b] = db.claim_codes;
    expect(a.used_at).not.toBeNull();
    expect(b.used_at).toBeNull();
    expect(b.code_hash).toBe(hashClaimCode(second.code));
  });

  it('records claim_code_issued with the admin actor and no code or hash', async () => {
    const body = await (await call(postCustomer, 'cust-1')).json();
    expect(db.activity_log).toHaveLength(1);
    const entry = db.activity_log[0];
    expect(entry).toMatchObject({
      action_type: 'claim_code_issued',
      actor_user_id: 'admin-1',
      actor_role: 'ADMIN',
    });
    expect(entry.metadata).toMatchObject({ record_kind: 'CUSTOMER', record_id: 'cust-1' });
    const dump = JSON.stringify(entry);
    expect(dump).not.toContain(body.code);
    expect(dump).not.toContain(hashClaimCode(body.code));
    expect(JSON.stringify(logged)).not.toContain(body.code);
  });

  it('returns 401 without a session and 403 for non-admin roles', async () => {
    session = null;
    expect((await call(postCustomer, 'cust-1')).status).toBe(401);
    session = { ...ADMIN, role: 'CUSTOMER', customerId: 'cust-1' };
    expect((await call(postCustomer, 'cust-1')).status).toBe(403);
    session = { ...ADMIN, role: 'WASTE_MANAGER', collectorId: 'col-1' };
    expect((await call(postCollector, 'col-1')).status).toBe(403);
    expect(db.claim_codes).toHaveLength(0);
  });
});
