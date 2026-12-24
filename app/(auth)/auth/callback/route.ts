import { type NextRequest, NextResponse } from "next/server";
import { createClient } from "@/utils/supabase/server";

export async function GET(request: NextRequest) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const next = url.searchParams.get("next") ?? "/";
  let destination = new URL("/", url.origin);
  try {
    const candidate = new URL(next, url.origin);
    if (candidate.origin === url.origin) destination = candidate;
  } catch {
    // Invalid return URLs go to the storefront.
  }

  if (code) {
    try {
      const supabase = await createClient();
      const { error } = await supabase.auth.exchangeCodeForSession(code);
      if (!error) return NextResponse.redirect(destination);
    } catch {
      // Failed or expired sign-ins use the existing error page.
    }
  }
  return NextResponse.redirect(new URL("/error", url.origin));
}
