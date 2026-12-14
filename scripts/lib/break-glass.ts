// Pure logic for scripts/break-glass-admin-access.ts. No I/O, no Supabase, no env access,
// so it is unit-testable (tests/unit/break-glass.test.ts).

export type BreakGlassMode = 'diagnose' | 'restore'

export interface ParsedArgs {
  mode: BreakGlassMode
  email: string
  confirm: boolean
}

export type ParseResult = { ok: true; args: ParsedArgs } | { ok: false; error: string }

export const USAGE = [
  'Usage:',
  '  node --experimental-strip-types scripts/break-glass-admin-access.ts diagnose <email>',
  '  node --experimental-strip-types scripts/break-glass-admin-access.ts restore <email> --confirm',
  '',
  'Environment: NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY (service role).',
].join('\n')

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/

/** Parse process.argv.slice(2). `--check` is accepted as an alias of `diagnose`, `--email` as an alternative to the positional. */
export function parseArgs(argv: readonly string[]): ParseResult {
  let mode: BreakGlassMode | null = null
  let email: string | null = null
  let confirm = false

  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]
    if (a === '--confirm') confirm = true
    else if (a === '--check') mode = mode ?? 'diagnose'
    else if (a === '--email') {
      const v = argv[++i]
      if (!v || v.startsWith('--')) return { ok: false, error: '--email requires a value.' }
      email = v
    } else if (a.startsWith('--')) return { ok: false, error: `Unknown option: ${a}` }
    else if (a === 'diagnose' || a === 'restore') {
      if (mode && mode !== a) return { ok: false, error: 'Specify only one mode.' }
      mode = a
    } else if (email === null) email = a
    else return { ok: false, error: `Unexpected argument: ${a}` }
  }

  if (!mode) return { ok: false, error: 'A mode (diagnose or restore) is required.' }
  if (!email) return { ok: false, error: 'An email address is required.' }
  email = email.trim().toLowerCase()
  if (!EMAIL_RE.test(email)) return { ok: false, error: 'The email address is not valid.' }
  if (mode === 'diagnose' && confirm) return { ok: false, error: '--confirm is only valid with restore.' }

  return { ok: true, args: { mode, email, confirm } }
}

export interface MinimalUser {
  id: string
  email?: string | null
  app_metadata?: Record<string, unknown> | null
  last_sign_in_at?: string | null
}

/** Exact, case-insensitive email match (never a substring match). */
export function matchUsersByEmail<T extends MinimalUser>(users: readonly T[], email: string): T[] {
  const target = email.trim().toLowerCase()
  return users.filter((u) => (u.email ?? '').trim().toLowerCase() === target)
}

export function hasAdminRole(appMetadata: Record<string, unknown> | null | undefined): boolean {
  return appMetadata?.role === 'admin'
}

/** Merge role='admin' into existing app_metadata, preserving provider/providers and every other key. */
export function mergeAdminRole(appMetadata: Record<string, unknown> | null | undefined): Record<string, unknown> {
  return { ...(appMetadata ?? {}), role: 'admin' }
}

export interface Diagnosis {
  userId: string
  provider: string
  isAdminClaim: boolean
  hasAccountLink: boolean
  lastSignInAt: string | null
}

export function buildDiagnosis(user: MinimalUser, hasAccountLink: boolean): Diagnosis {
  const provider = user.app_metadata?.provider
  return {
    userId: user.id,
    provider: typeof provider === 'string' ? provider : 'unknown',
    isAdminClaim: hasAdminRole(user.app_metadata),
    hasAccountLink,
    lastSignInAt: user.last_sign_in_at ?? null,
  }
}

export type RestoreDecision =
  | { ok: true; alreadyAdmin: boolean; newAppMetadata: Record<string, unknown> }
  | { ok: false; reason: string }

/** Safety checks for restore. Order: confirm, match count, account link. */
export function decideRestore(input: {
  confirm: boolean
  matches: readonly MinimalUser[]
  hasAccountLink: boolean
}): RestoreDecision {
  if (!input.confirm) {
    return { ok: false, reason: 'Refusing to write: restore requires the explicit --confirm flag.' }
  }
  if (input.matches.length === 0) return { ok: false, reason: 'Refusing: no user matches that email.' }
  if (input.matches.length > 1) {
    return { ok: false, reason: `Refusing: ${input.matches.length} users match that email; exactly one is required.` }
  }
  if (input.hasAccountLink) {
    return {
      ok: false,
      reason: 'Refusing: this user has an account_links row (a Customer or Waste Manager). An admin must not be one.',
    }
  }
  const user = input.matches[0]
  return {
    ok: true,
    alreadyAdmin: hasAdminRole(user.app_metadata),
    newAppMetadata: mergeAdminRole(user.app_metadata),
  }
}

export function formatDiagnosis(d: Diagnosis): string {
  const lines = [
    `User id:            ${d.userId}`,
    `Provider:           ${d.provider}`,
    `app_metadata.role is 'admin': ${d.isAdminClaim ? 'YES' : 'NO'}`,
    `account_links row:  ${d.hasAccountLink ? 'YES (unexpected for an admin)' : 'no (expected for an admin)'}`,
    `Last sign-in:       ${d.lastSignInAt ?? 'never'}`,
  ]
  if (!d.isAdminClaim) lines.push('', 'The admin claim is missing. Run the restore mode with --confirm to re-apply it.')
  if (d.hasAccountLink) lines.push('', 'WARNING: restore will refuse for this user until the account_links row is resolved.')
  return lines.join('\n')
}

export const NEXT_STEPS = [
  'Next steps:',
  '  1. Sign out of the admin account in the browser (clears the old JWT).',
  '  2. Sign in again at /admin/login so the new JWT carries app_metadata.role = admin.',
  '  3. Verify /admin/dashboard loads and an admin action (e.g. a status change) works.',
  '  4. Re-run: node --experimental-strip-types scripts/break-glass-admin-access.ts diagnose <email> to confirm the claim.',
].join('\n')

/** Remove any occurrence of the given secrets from text before printing. */
export function redactSecrets(text: string, secrets: readonly (string | undefined)[]): string {
  let out = text
  for (const s of secrets) if (s && s.length >= 8) out = out.split(s).join('[REDACTED]')
  return out
}
