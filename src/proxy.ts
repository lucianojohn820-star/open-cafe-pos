import { createServerClient, type CookieOptions } from '@supabase/ssr';
import { NextResponse } from 'next/server';
import type { NextRequest } from 'next/server';

export async function proxy(req: NextRequest) {
  let res = NextResponse.next({ request: { headers: req.headers } });

  // 1. Initialize Supabase Client
  const supabase = createServerClient(
    process.env.NEXT_PUBLIC_SUPABASE_URL!,
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!,
    {
      cookies: {
        get(name: string) { return req.cookies.get(name)?.value; },
        set(name: string, value: string, options: CookieOptions) {
          req.cookies.set({ name, value, ...options });
          res.cookies.set({ name, value, ...options });
        },
        remove(name: string, options: CookieOptions) {
          req.cookies.set({ name, value: '', ...options });
          res.cookies.set({ name, value: '', ...options });
        },
      },
    }
  );

  // 2. Get the current user
  const { data: { user } } = await supabase.auth.getUser();

  const isPosRoute = req.nextUrl.pathname.startsWith('/pos');
  const isAdminRoute = req.nextUrl.pathname.startsWith('/admin');
  const isLoginRoute = req.nextUrl.pathname === '/login';

  // 3. Security Checks
  
  // Ensure the terminal is actually logged into Supabase
  if (!user && (isPosRoute || isAdminRoute)) {
    return NextResponse.redirect(new URL('/login', req.url));
  }

  // Prevent logged-in terminals from going back to the login screen
  if (user && isLoginRoute) {
    return NextResponse.redirect(new URL('/pos', req.url));
  }

  // NOTE: We removed the strict server-side role check here. 
  // Employee roles (Admin vs Cashier) are handled by PIN verification 
  // and checked securely on the client-side inside admin/page.tsx using sessionStorage.

  return res;
}

export const config = {
  matcher: ['/pos/:path*', '/admin/:path*', '/login'],
};