import { describe, it, expect, vi } from 'vitest';
import {
  parseArgs,
  readEnv,
  mergeAppMetadata,
  findUsersByEmail,
  runSetAdminRole,
} from '../../scripts/lib/admin-role';
import type { AdminClientLike, AuthUserLike } from '../../scripts/lib/admin-role';

const KEY = 'service-role-secret-key-123';

function mockClient(users: AuthUserLike[], updateError: { message: string } | null = null) {
  const updateUserById = vi.fn(async () => ({ error: updateError }));
  const listUsers = vi.fn(async ({ page, perPage }: { page: number; perPage: number }) => ({
    data: { users: users.slice((page - 1) * perPage, page * perPage) },
    error: null,
  }));
  const client: AdminClientLike = { auth: { admin: { listUsers, updateUserById } } };
  return { client, updateUserById, listUsers };
}

async function run(users: AuthUserLike[], apply: boolean) {
  const m = mockClient(users);
  const lines: string[] = [];
  const code = await runSetAdminRole(m.client, {
    email: 'admin@example.com',
    apply,
    log: (l) => lines.push(l),
  });
  return { ...m, code, out: lines.join('\n') };
}

const provider = { provider: 'email', providers: ['email'] };
const admin = (extra: Partial<AuthUserLike> = {}): AuthUserLike => ({
  id: 'u1',
  email: 'Admin@Example.com',
  app_metadata: provider,
  ...extra,
});

describe('parseArgs', () => {
  it('defaults to dry run and normalizes email', () => {
    const r = parseArgs(['--email', ' Admin@Example.com ']);
    expect(r).toEqual({ ok: true, args: { email: 'admin@example.com', apply: false, help: false } });
  });
  it('requires --apply to write', () => {
    const r = parseArgs(['--email=a@b.co', '--apply']);
    expect(r.ok && r.args.apply).toBe(true);
  });
  it('rejects missing/invalid email, unknown flags, and apply+dry-run', () => {
    expect(parseArgs([]).ok).toBe(false);
    expect(parseArgs(['--email']).ok).toBe(false);
    expect(parseArgs(['--email', 'nope']).ok).toBe(false);
    expect(parseArgs(['--email', 'a@b.co', '--force']).ok).toBe(false);
    expect(parseArgs(['--email', 'a@b.co', '--apply', '--dry-run']).ok).toBe(false);
  });
});

describe('readEnv', () => {
  it('reports missing variable names without values', () => {
    const r = readEnv({ NEXT_PUBLIC_SUPABASE_URL: 'https://x.supabase.co' });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.error).toContain('SUPABASE_SERVICE_ROLE_KEY');
  });
  it('accepts both variables', () => {
    expect(readEnv({ NEXT_PUBLIC_SUPABASE_URL: 'u', SUPABASE_SERVICE_ROLE_KEY: 'k' }).ok).toBe(true);
  });
});

describe('mergeAppMetadata', () => {
  it('preserves provider fields and does not mutate input', () => {
    const existing = { ...provider, custom: 1 };
    const merged = mergeAppMetadata(existing, 'admin');
    expect(merged).toEqual({ provider: 'email', providers: ['email'], custom: 1, role: 'admin' });
    expect(existing).not.toHaveProperty('role');
  });
  it('handles null metadata', () => {
    expect(mergeAppMetadata(null, 'admin')).toEqual({ role: 'admin' });
  });
});

describe('findUsersByEmail', () => {
  it('matches case-insensitively across pages', async () => {
    const users: AuthUserLike[] = Array.from({ length: 5 }, (_, i) => ({ id: `x${i}`, email: `u${i}@e.co` }));
    users.push(admin());
    const { client } = mockClient(users);
    const found = await findUsersByEmail(client, 'ADMIN@example.com', 2);
    expect(found.map((u) => u.id)).toEqual(['u1']);
  });
});

describe('runSetAdminRole', () => {
  it('dry run does not call updateUserById and shows before/after', async () => {
    const r = await run([admin()], false);
    expect(r.code).toBe(0);
    expect(r.updateUserById).not.toHaveBeenCalled();
    expect(r.out).toContain('DRY RUN');
    expect(r.out).toContain('"role":"admin"');
    expect(r.out).toContain('sign out');
  });
  it('apply merges metadata and calls update once', async () => {
    const r = await run([admin()], true);
    expect(r.code).toBe(0);
    expect(r.updateUserById).toHaveBeenCalledTimes(1);
    expect(r.updateUserById).toHaveBeenCalledWith('u1', {
      app_metadata: { provider: 'email', providers: ['email'], role: 'admin' },
    });
    expect(r.out).toContain('sign out');
  });
  it('is idempotent when role already set', async () => {
    const r = await run([admin({ app_metadata: { ...provider, role: 'admin' } })], true);
    expect(r.code).toBe(0);
    expect(r.updateUserById).not.toHaveBeenCalled();
  });
  it('aborts on zero matches', async () => {
    const r = await run([{ id: 'z', email: 'other@e.co' }], true);
    expect(r.code).toBe(1);
    expect(r.updateUserById).not.toHaveBeenCalled();
  });
  it('aborts on multiple matches', async () => {
    const r = await run([admin(), admin({ id: 'u2' })], true);
    expect(r.code).toBe(1);
    expect(r.updateUserById).not.toHaveBeenCalled();
  });
  it('returns failure when update errors, and output never contains the key', async () => {
    const m = mockClient([admin()], { message: 'boom' });
    const lines: string[] = [];
    process.env.SUPABASE_SERVICE_ROLE_KEY = KEY;
    const code = await runSetAdminRole(m.client, { email: 'admin@example.com', apply: true, log: (l) => lines.push(l) });
    delete process.env.SUPABASE_SERVICE_ROLE_KEY;
    expect(code).toBe(1);
    expect(lines.join('\n')).not.toContain(KEY);
  });
});
