// @vitest-environment node
import { describe, it, expect, vi, beforeEach } from 'vitest';
import { readdirSync, existsSync } from 'node:fs';
import path from 'node:path';

const getSessionContext = vi.fn();
vi.mock('@/lib/auth/session-context', () => ({ getSessionContext: () => getSessionContext() }));
vi.mock('next/navigation', () => ({
  redirect: (to: string) => {
    throw new Error(`REDIRECT:${to}`);
  },
}));

import { AdminGuard } from '@/components/admin/admin-guard';

const ctx = (role: string | null) => ({ userId: 'u', role, customerId: null, collectorId: null, collectorStatus: null });

beforeEach(() => getSessionContext.mockReset());

describe('AdminGuard', () => {
  it('renders children for ADMIN', async () => {
    getSessionContext.mockResolvedValue(ctx('ADMIN'));
    const out = await AdminGuard({ children: 'kids' });
    expect((out as { props: { children: string } }).props.children).toBe('kids');
  });
  it.each([
    [null, '/admin/login'],
    [ctx('CUSTOMER'), '/customer'],
    [ctx('WASTE_MANAGER'), '/waste-manager'],
    [ctx(null), '/account/no-role'],
  ])('redirects %j to %s', async (c, to) => {
    getSessionContext.mockResolvedValue(c);
    await expect(AdminGuard({ children: 'x' })).rejects.toThrow(`REDIRECT:${to}`);
  });
});

describe('admin sections are all guarded', () => {
  it('every admin subdirectory except login has a guard layout', () => {
    const root = path.resolve(__dirname, '../../src/app/admin');
    const dirs = readdirSync(root, { withFileTypes: true }).filter((d) => d.isDirectory() && d.name !== 'login');
    expect(dirs.length).toBeGreaterThan(0);
    for (const d of dirs) {
      expect(existsSync(path.join(root, d.name, 'layout.tsx')), d.name).toBe(true);
    }
  });
});
