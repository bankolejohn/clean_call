import { createServerClient, type CookieOptions } from '@supabase/ssr'
import { NextResponse, type NextRequest } from 'next/server'
import { decideRedirect } from '@/lib/auth/route-protection'
import { deriveRole } from '@/lib/auth/derive-role'

/**
 * Shallow route protection (Requirements 26, 21.8). Runs on the Edge runtime:
 * no Node-only modules and no service client.
 *
 * Responsibilities, and nothing more:
 *   1. Refresh the Supabase session cookie.
 *   2. Redirect unauthenticated visitors to the area's login page.
 *   3. Admin area: require the verified app_metadata admin claim.
 *   4. Send an admin away from the Customer / Waste Manager areas.
 *
 * This is NOT the authorization layer. Customer vs Waste Manager comes from
 * account_links (a DB lookup the Edge cannot do), so the exact role check and
 * the "redirect to your own dashboard" behavior live in server components
 * (admin: AdminGuard; portals: getSessionContext/requireRole in their layouts)
 * and in API routes (guardApi). If this middleware is bypassed, those layers
 * still deny access.
 */
export async function middleware(request: NextRequest) {
  // Create a response to modify cookies on
  let supabaseResponse = NextResponse.next({ request })

  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        getAll() {
          return request.cookies.getAll()
        },
        setAll(cookiesToSet: { name: string; value: string; options: CookieOptions }[]) {
          cookiesToSet.forEach(({ name, value }) => request.cookies.set(name, value))
          supabaseResponse = NextResponse.next({ request })
          cookiesToSet.forEach(({ name, value, options }) =>
            supabaseResponse.cookies.set(name, value, options)
          )
        },
      },
    }
  )

  // Refresh the auth session (network-verified user, not the raw cookie).
  const {
    data: { user },
  } = await supabase.auth.getUser()

  const target = decideRedirect({
    pathname: request.nextUrl.pathname,
    authenticated: !!user,
    isAdmin: deriveRole(user?.app_metadata?.role, null) === 'ADMIN',
  })

  if (target) {
    const url = request.nextUrl.clone()
    url.pathname = target
    url.search = ''
    return NextResponse.redirect(url)
  }

  return supabaseResponse
}

export const config = {
  matcher: ['/admin/:path*', '/customer/:path*', '/waste-manager/:path*'],
}
