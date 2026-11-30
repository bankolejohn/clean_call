import { describe, it, expect } from 'vitest'
import {
  parseArgs,
  matchUsersByEmail,
  mergeAdminRole,
  decideRestore,
  buildDiagnosis,
  formatDiagnosis,
  redactSecrets,
  NEXT_STEPS,
} from '../../scripts/lib/break-glass'

const user = (id: string, email: string, app_metadata: Record<string, unknown> = {}) => ({ id, email, app_metadata })

describe('break-glass parseArgs', () => {
  it('parses diagnose and restore with --confirm', () => {
    expect(parseArgs(['diagnose', 'A@x.com'])).toEqual({ ok: true, args: { mode: 'diagnose', email: 'a@x.com', confirm: false } })
    expect(parseArgs(['restore', 'a@x.com', '--confirm'])).toEqual({ ok: true, args: { mode: 'restore', email: 'a@x.com', confirm: true } })
  })
  it('accepts --check --email as diagnose alias', () => {
    expect(parseArgs(['--check', '--email', 'a@x.com'])).toMatchObject({ ok: true, args: { mode: 'diagnose' } })
  })
  it('rejects missing mode, bad email, unknown flags, stray confirm', () => {
    expect(parseArgs(['a@x.com']).ok).toBe(false)
    expect(parseArgs(['diagnose']).ok).toBe(false)
    expect(parseArgs(['diagnose', 'nope']).ok).toBe(false)
    expect(parseArgs(['diagnose', 'a@x.com', '--force']).ok).toBe(false)
    expect(parseArgs(['diagnose', 'a@x.com', '--confirm']).ok).toBe(false)
  })
})

describe('break-glass restore safety', () => {
  const u = user('1', 'a@x.com', { provider: 'email', providers: ['email'] })
  it('requires --confirm', () => {
    expect(decideRestore({ confirm: false, matches: [u], hasAccountLink: false }).ok).toBe(false)
  })
  it('refuses 0 or multiple matches', () => {
    expect(decideRestore({ confirm: true, matches: [], hasAccountLink: false }).ok).toBe(false)
    expect(decideRestore({ confirm: true, matches: [u, user('2', 'a@x.com')], hasAccountLink: false }).ok).toBe(false)
  })
  it('refuses a user with an account_links row', () => {
    expect(decideRestore({ confirm: true, matches: [u], hasAccountLink: true }).ok).toBe(false)
  })
  it('merges role without overwriting provider data', () => {
    const d = decideRestore({ confirm: true, matches: [u], hasAccountLink: false })
    expect(d).toEqual({ ok: true, alreadyAdmin: false, newAppMetadata: { provider: 'email', providers: ['email'], role: 'admin' } })
    expect(mergeAdminRole(null)).toEqual({ role: 'admin' })
    expect(mergeAdminRole({ role: 'customer', x: 1 })).toEqual({ role: 'admin', x: 1 })
  })
})

describe('break-glass helpers', () => {
  it('matches email exactly and case-insensitively', () => {
    const us = [user('1', 'A@x.com'), user('2', 'aa@x.com'), user('3', 'b@x.com')]
    expect(matchUsersByEmail(us, 'a@X.com').map((x) => x.id)).toEqual(['1'])
  })
  it('diagnosis reports claim, link, provider', () => {
    const d = buildDiagnosis({ id: '1', app_metadata: { provider: 'email', role: 'admin' }, last_sign_in_at: null }, false)
    expect(d).toMatchObject({ provider: 'email', isAdminClaim: true, hasAccountLink: false, lastSignInAt: null })
    expect(formatDiagnosis(d)).toContain('YES')
  })
  it('redacts secrets and next steps cover sign out/in/verify', () => {
    expect(redactSecrets('boom sekret-key-123 end', ['sekret-key-123'])).not.toContain('sekret')
    expect(NEXT_STEPS).toMatch(/Sign out[\s\S]*Sign in[\s\S]*\/admin/)
  })
})
