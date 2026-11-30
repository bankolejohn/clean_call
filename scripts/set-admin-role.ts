// One-off operator script: grant app_metadata.role = 'admin' to exactly one Auth user.
// WRITE-ONLY artifact: run by a human operator (Phase 4 operator checklist, step 2).
//
// Run (Node 22, no extra dependency; env vars come from the shell, never from arguments):
//   set -a; source <env-file>; set +a
//   node --experimental-strip-types scripts/set-admin-role.ts --email <admin-email>           # dry run (default)
//   node --experimental-strip-types scripts/set-admin-role.ts --email <admin-email> --apply   # writes
//
// Requires NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY in the environment.
// Idempotent. Merges into existing app_metadata. After applying, the admin must
// sign out and back in to refresh the JWT.

import { createClient } from '@supabase/supabase-js';
import { parseArgs, readEnv, runSetAdminRole } from './lib/admin-role.ts';
import type { AdminClientLike } from './lib/admin-role.ts';

const USAGE =
  'Usage: node --experimental-strip-types scripts/set-admin-role.ts --email <admin-email> [--apply | --dry-run]';

async function main(): Promise<number> {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`ERROR: ${parsed.error}`);
    console.error(USAGE);
    return 2;
  }
  if (parsed.args.help) {
    console.log(USAGE);
    return 0;
  }

  const env = readEnv(process.env);
  if (!env.ok) {
    console.error(`ERROR: ${env.error}`);
    return 2;
  }

  const client = createClient(env.url, env.serviceKey, {
    auth: { autoRefreshToken: false, persistSession: false },
  });

  return runSetAdminRole(client as unknown as AdminClientLike, {
    email: parsed.args.email,
    apply: parsed.args.apply,
    log: (line) => console.log(line),
  });
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  () => {
    // Never print the raw error: it could embed request details.
    console.error('ERROR: unexpected failure.');
    process.exitCode = 1;
  },
);
