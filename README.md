This is a [Next.js](https://nextjs.org) project bootstrapped with [`create-next-app`](https://nextjs.org/docs/app/api-reference/cli/create-next-app).

## Getting Started

First, run the development server:

```bash
npm run dev
# or
yarn dev
# or
pnpm dev
# or
bun dev
```

Open [http://localhost:3000](http://localhost:3000) with your browser to see the result.

You can start editing the page by modifying `app/page.tsx`. The page auto-updates as you edit the file.

This project uses [`next/font`](https://nextjs.org/docs/app/building-your-application/optimizing/fonts) to automatically optimize and load [Geist](https://vercel.com/font), a new font family for Vercel.

## Phase 4: Authentication and Self-Service

Phase 4 adds account sign-in, self-service registration, and role-based areas for customers and waste managers. Full details, including the release order, are in [docs/phase-4-auth-self-service.md](docs/phase-4-auth-self-service.md).

### Routes

| Route | Purpose |
| --- | --- |
| `/login` | Sign in |
| `/register/account` | Create an account |
| `/claim` | Claim an existing registration |
| `/customer/*` | Customer area |
| `/waste-manager/*` | Waste manager area |

### Environment variables

Set these in `.env.local` (never commit real values).

| Variable | Required | Description |
| --- | --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | Yes | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Yes | Supabase anon (public) key |
| `SUPABASE_SERVICE_ROLE_KEY` | Yes | Supabase service role key. Server-side only. |
| `SELF_SERVICE_ENABLED` | No | Defaults to off. Only the exact value `true` enables self-service. |
| `NEXT_PUBLIC_SITE_URL` | No | Public site URL, used when building absolute links |

### Local RLS tests

Row-level security policies are tested against a throwaway local Postgres. Use it for local testing only, never against production. See [tests/rls/README.md](tests/rls/README.md).

```bash
bash tests/rls/harness.sh up
RLS_TEST_DATABASE_URL=postgresql://postgres:rls_test_only@127.0.0.1:54329/cleancall_rls_test npx vitest run tests/rls
bash tests/rls/harness.sh down
```

### Operator scripts

```bash
node --experimental-strip-types scripts/set-admin-role.ts
node --experimental-strip-types scripts/break-glass-admin-access.ts
```

`set-admin-role.ts` grants the admin role claim. `break-glass-admin-access.ts` recovers access for a locked-out admin. See the Phase 4 doc for arguments and usage.

## Learn More

To learn more about Next.js, take a look at the following resources:

- [Next.js Documentation](https://nextjs.org/docs) - learn about Next.js features and API.
- [Learn Next.js](https://nextjs.org/learn) - an interactive Next.js tutorial.

You can check out [the Next.js GitHub repository](https://github.com/vercel/next.js) - your feedback and contributions are welcome!

## Deploy on Vercel

The easiest way to deploy your Next.js app is to use the [Vercel Platform](https://vercel.com/new?utm_medium=default-template&filter=next.js&utm_source=create-next-app&utm_campaign=create-next-app-readme) from the creators of Next.js.

Check out our [Next.js deployment documentation](https://nextjs.org/docs/app/building-your-application/deploying) for more details.
