// Pure + injectable logic for scripts/set-admin-role.ts.
// Must stay runnable under `node --experimental-strip-types`: no enums,
// no parameter properties, `import type` for types, explicit .ts extensions.

export type AppMetadata = Record<string, unknown>;

export interface AuthUserLike {
  id: string;
  email?: string | null;
  app_metadata?: AppMetadata | null;
}

export interface AdminClientLike {
  auth: {
    admin: {
      listUsers(params: { page: number; perPage: number }): Promise<{
        data: { users: AuthUserLike[] } | null;
        error: { message: string } | null;
      }>;
      updateUserById(
        id: string,
        attrs: { app_metadata: AppMetadata },
      ): Promise<{ error: { message: string } | null }>;
    };
  };
}

export interface ParsedArgs {
  email: string;
  apply: boolean;
  help: boolean;
}

export type ParseResult =
  | { ok: true; args: ParsedArgs }
  | { ok: false; error: string };

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export function isValidEmail(email: string): boolean {
  return EMAIL_RE.test(email);
}

/** Default is dry run. `--apply` writes. `--dry-run` is accepted explicitly but conflicts with `--apply`. */
export function parseArgs(argv: string[]): ParseResult {
  let email: string | undefined;
  let apply = false;
  let dryRun = false;
  let help = false;

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') {
      help = true;
    } else if (a === '--apply') {
      apply = true;
    } else if (a === '--dry-run') {
      dryRun = true;
    } else if (a === '--email') {
      const v = argv[++i];
      if (v === undefined || v.startsWith('--')) {
        return { ok: false, error: '--email requires a value.' };
      }
      email = v;
    } else if (a.startsWith('--email=')) {
      email = a.slice('--email='.length);
    } else {
      return { ok: false, error: `Unknown argument: ${a}` };
    }
  }

  if (help) return { ok: true, args: { email: '', apply: false, help: true } };
  if (apply && dryRun) {
    return { ok: false, error: '--apply and --dry-run cannot be combined.' };
  }
  if (!email) return { ok: false, error: '--email <admin-email> is required.' };
  const normalized = normalizeEmail(email);
  if (!isValidEmail(normalized)) {
    return { ok: false, error: 'The value for --email is not a valid email address.' };
  }
  return { ok: true, args: { email: normalized, apply, help: false } };
}

/** Env is read by name only; values are never echoed. */
export function readEnv(
  env: Record<string, string | undefined>,
): { ok: true; url: string; serviceKey: string } | { ok: false; error: string } {
  const url = env.NEXT_PUBLIC_SUPABASE_URL;
  const serviceKey = env.SUPABASE_SERVICE_ROLE_KEY;
  const missing: string[] = [];
  if (!url) missing.push('NEXT_PUBLIC_SUPABASE_URL');
  if (!serviceKey) missing.push('SUPABASE_SERVICE_ROLE_KEY');
  if (missing.length > 0 || !url || !serviceKey) {
    return { ok: false, error: `Missing required environment variable(s): ${missing.join(', ')}` };
  }
  return { ok: true, url, serviceKey };
}

/** Sets role on top of existing app_metadata, preserving provider/providers and everything else. */
export function mergeAppMetadata(
  existing: AppMetadata | null | undefined,
  role: string,
): AppMetadata {
  return { ...(existing ?? {}), role };
}

export function hasRole(user: AuthUserLike, role: string): boolean {
  return user.app_metadata?.role === role;
}

/** Returns all users whose email matches case-insensitively, paging through the Admin API. */
export async function findUsersByEmail(
  client: AdminClientLike,
  email: string,
  perPage = 200,
  maxPages = 50,
): Promise<AuthUserLike[]> {
  const target = normalizeEmail(email);
  const matches: AuthUserLike[] = [];
  for (let page = 1; page <= maxPages; page++) {
    const { data, error } = await client.auth.admin.listUsers({ page, perPage });
    if (error) throw new Error(`Could not list users: ${error.message}`);
    const users = data?.users ?? [];
    for (const u of users) {
      if (u.email && normalizeEmail(u.email) === target) matches.push(u);
    }
    if (users.length < perPage) return matches;
  }
  throw new Error('Stopped after scanning the maximum number of user pages; refusing to guess.');
}

export const JWT_REMINDER =
  'Reminder: the admin must sign out and sign back in so the new JWT carries app_metadata.role = "admin". A role change has no effect until the JWT refreshes.';

export interface RunOptions {
  email: string;
  apply: boolean;
  log: (line: string) => void;
}

/** Returns a process exit code. Never logs credentials. */
export async function runSetAdminRole(
  client: AdminClientLike,
  opts: RunOptions,
): Promise<number> {
  const { email, apply, log } = opts;
  let matches: AuthUserLike[];
  try {
    matches = await findUsersByEmail(client, email);
  } catch (e) {
    log(`ERROR: ${e instanceof Error ? e.message : 'lookup failed'}`);
    return 1;
  }

  if (matches.length === 0) {
    log('ERROR: no user matches that email. Nothing changed.');
    return 1;
  }
  if (matches.length > 1) {
    log(`ERROR: ${matches.length} users match that email. Refusing to continue. Nothing changed.`);
    return 1;
  }

  const user = matches[0];
  const before = user.app_metadata ?? {};
  const after = mergeAppMetadata(before, 'admin');
  log(`User id: ${user.id}`);
  log(`app_metadata before: ${JSON.stringify(before)}`);
  log(`app_metadata after:  ${JSON.stringify(after)}`);

  if (hasRole(user, 'admin')) {
    log('Already has app_metadata.role = "admin". Nothing to change.');
    return 0;
  }
  if (!apply) {
    log('DRY RUN: no changes written. Re-run with --apply to write.');
    log(JWT_REMINDER);
    return 0;
  }

  const { error } = await client.auth.admin.updateUserById(user.id, { app_metadata: after });
  if (error) {
    log(`ERROR: update failed: ${error.message}`);
    return 1;
  }
  log('APPLIED: app_metadata.role set to "admin".');
  log(JWT_REMINDER);
  return 0;
}
