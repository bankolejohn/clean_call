// BREAK-GLASS operator script: diagnose or restore the admin claim when the admin is locked out.
// WRITE-ONLY artifact: run by a human operator in an emergency (Phase 4 design.md, operator
// checklist step 8; Requirements 24.13, 24.14). Never run by automated tasks or agents.
//
// Uses the service role, so it bypasses every login flow and every RLS policy. Run it only from a
// trusted terminal. Env vars come from the shell, never from arguments:
//   set -a; source <env-file>; set +a
//   node --experimental-strip-types scripts/break-glass-admin-access.ts diagnose <email>
//   node --experimental-strip-types scripts/break-glass-admin-access.ts restore <email> --confirm
//
// Requires Node 22 and NEXT_PUBLIC_SUPABASE_URL + SUPABASE_SERVICE_ROLE_KEY only.
//   diagnose: read-only. Prints user id, provider, admin claim, account_links presence, last sign-in.
//   restore:  merges app_metadata.role='admin' (provider data preserved). Needs --confirm. Refuses
//             on 0 or >1 matching users, or when the user has an account_links row.
import { createClient } from '@supabase/supabase-js';
import {
  NEXT_STEPS,
  USAGE,
  buildDiagnosis,
  decideRestore,
  formatDiagnosis,
  matchUsersByEmail,
  parseArgs,
  redactSecrets,
} from './lib/break-glass.ts';
import type { MinimalUser } from './lib/break-glass.ts';

const PER_PAGE = 200;
const MAX_PAGES = 50;

async function main(): Promise<number> {
  const parsed = parseArgs(process.argv.slice(2));
  if (!parsed.ok) {
    console.error(`ERROR: ${parsed.error}`);
    console.error(USAGE);
    return 2;
  }
  const { mode, email, confirm } = parsed.args;

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SERVICE_ROLE_KEY;
  if (!url || !key) {
    console.error('ERROR: NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY must be set in the environment.');
    return 2;
  }

  const supabase = createClient(url, key, { auth: { autoRefreshToken: false, persistSession: false } });

  // Find users by exact (case-insensitive) email, paging through Auth users.
  const matches: MinimalUser[] = [];
  for (let page = 1; page <= MAX_PAGES; page++) {
    const { data, error } = await supabase.auth.admin.listUsers({ page, perPage: PER_PAGE });
    if (error) {
      console.error(`ERROR: could not list users: ${error.message}`);
      return 1;
    }
    const users = data?.users ?? [];
    matches.push(...matchUsersByEmail(users as MinimalUser[], email));
    if (users.length < PER_PAGE) break;
  }

  console.log(`Mode: ${mode}   Email: ${email}   Matching users: ${matches.length}`);

  if (matches.length !== 1) {
    // diagnose reports; restore refuses (decideRestore handles both cases).
    if (mode === 'restore') {
      const d = decideRestore({ confirm, matches, hasAccountLink: false });
      console.error(`REFUSED: ${d.ok ? 'unexpected state' : d.reason}`);
    } else {
      console.error(matches.length === 0 ? 'No user matches that email.' : 'More than one user matches; resolve manually.');
    }
    return 1;
  }

  const user = matches[0];
  const { data: links, error: linkError } = await supabase
    .from('account_links')
    .select('id')
    .eq('auth_user_id', user.id)
    .limit(1);
  if (linkError) {
    console.error(`ERROR: could not read account_links: ${linkError.message}`);
    return 1;
  }
  const hasAccountLink = (links?.length ?? 0) > 0;

  if (mode === 'diagnose') {
    console.log(formatDiagnosis(buildDiagnosis(user, hasAccountLink)));
    return 0;
  }

  const decision = decideRestore({ confirm, matches, hasAccountLink });
  if (!decision.ok) {
    console.error(`REFUSED: ${decision.reason}`);
    return 1;
  }

  const { error: updateError } = await supabase.auth.admin.updateUserById(user.id, {
    app_metadata: decision.newAppMetadata,
  });
  if (updateError) {
    console.error(`ERROR: update failed: ${redactSecrets(updateError.message, [key])}`);
    return 1;
  }

  console.log(
    decision.alreadyAdmin
      ? `Claim already present; re-applied for user ${user.id}.`
      : `Restored app_metadata.role = 'admin' for user ${user.id}.`,
  );
  console.log('');
  console.log(NEXT_STEPS);
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`ERROR: ${redactSecrets(msg, [process.env.SUPABASE_SERVICE_ROLE_KEY])}`);
    process.exitCode = 1;
  },
);
