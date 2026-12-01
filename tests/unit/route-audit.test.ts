import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = path.resolve(__dirname, '../..');
const APP = path.join(ROOT, 'src/app');

function walk(dir: string, out: string[] = []): string[] {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) walk(p, out);
    else out.push(p);
  }
  return out;
}

/** Existing routes as segment arrays (page.tsx and route.ts handlers, excluding /api). */
function buildRoutes(): string[][] {
  const routes: string[][] = [];
  for (const f of walk(APP)) {
    const base = path.basename(f);
    if (!/^(page\.tsx|route\.ts)$/.test(base)) continue;
    const rel = path.relative(APP, path.dirname(f));
    const segs = rel === '' ? [] : rel.split(path.sep);
    if (segs[0] === 'api') continue;
    routes.push(segs.filter((s) => !/^\(.*\)$/.test(s)));
  }
  return routes;
}

function resolves(target: string, routes: string[][]): boolean {
  const pathname = target.split(/[?#]/)[0];
  const segs = pathname.split('/').filter(Boolean);
  return routes.some(
    (r) =>
      r.length === segs.length &&
      r.every((s, i) => /^\[.+\]$/.test(s) || s === segs[i] || segs[i] === '__dyn__'),
  );
}

/**
 * Reserved public-page allowlist entries in PUBLIC_AUTH_PAGES (middleware-tested).
 * No page exists and nothing links to them; the shared /login page is used instead.
 */
const RESERVED_UNLINKED = new Set(['/customer/login', '/waste-manager/login']);

const SOURCE_ROOTS = [
  'src/components/portal/nav-config.ts',
  'src/lib/constants/routes.ts',
  'src/lib/auth/home.ts',
  'src/app/login',
  'src/app/register/account',
  'src/app/claim',
  'src/app/forgot-password',
  'src/app/reset-password',
  'src/app/account',
  'src/app/customer',
  'src/app/waste-manager',
  'src/components/auth',
  'src/components/customer',
  'src/components/waste-manager',
  'src/components/portal',
  'src/lib/actions/user-auth.ts',
  'src/lib/actions/complete-registration.ts',
];

function collectFiles(): string[] {
  const files: string[] = [];
  for (const r of SOURCE_ROOTS) {
    const abs = path.join(ROOT, r);
    if (!fs.existsSync(abs)) continue;
    if (fs.statSync(abs).isDirectory()) files.push(...walk(abs));
    else files.push(abs);
  }
  const actionsDir = path.join(ROOT, 'src/lib/actions');
  for (const f of fs.readdirSync(actionsDir)) {
    if (/^claim-.*\.ts$/.test(f)) files.push(path.join(actionsDir, f));
  }
  return files.filter((f) => /\.(ts|tsx)$/.test(f));
}

/** Static internal route-like string literals: '/foo/bar?x=1', "/foo", `/foo/${id}`. */
const LITERAL = /(['"`])(\/[a-z][a-z0-9\-/]*(?:\$\{[^}]*\}[a-z0-9\-/]*)*(?:\?[^'"`]*)?)\1/gi;

function extractTargets(file: string): string[] {
  const src = fs.readFileSync(file, 'utf8');
  const out: string[] = [];
  for (const m of src.matchAll(LITERAL)) {
    const raw = m[2];
    if (raw.startsWith('/api/') || raw === '/api') continue;
    out.push(raw.replace(/\$\{[^}]*\}/g, '__dyn__'));
  }
  return out;
}

describe('route audit: Phase 4 UI internal links resolve to existing routes', () => {
  const routes = buildRoutes();

  it('finds the expected Phase 4 pages', () => {
    for (const r of ['/login', '/claim', '/register/account', '/customer/dashboard', '/waste-manager/jobs/x']) {
      expect(resolves(r, routes), r).toBe(true);
    }
  });

  it('every internal href/redirect/push target exists', () => {
    const broken: string[] = [];
    let checked = 0;
    for (const file of collectFiles()) {
      for (const t of extractTargets(file)) {
        checked++;
        if (!RESERVED_UNLINKED.has(t) && !resolves(t, routes)) broken.push(`${path.relative(ROOT, file)} -> ${t}`);
      }
    }
    expect(checked).toBeGreaterThan(20);
    expect(broken).toEqual([]);
  });
});
