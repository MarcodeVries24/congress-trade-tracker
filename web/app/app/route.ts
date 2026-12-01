import { NextRequest, NextResponse } from "next/server";
import { APP_STORE_URL, GET_THE_APP_HREF, PLAY_STORE_URL } from "@/lib/appLinks";

/**
 * congtrade.com/app: one link for a bio or a post that sends each visitor to
 * their own store. An iPhone or iPad goes to the App Store, an Android phone to
 * Google Play, and anything else (a computer, a crawler) to the home page's app
 * section, which shows both.
 *
 * Read from the User-Agent, which Instagram's and TikTok's in-app browsers
 * send like any other. An iPad asking for the desktop site says "Macintosh"
 * and lands on the home page, where the App Store badge is one tap away.
 *
 * `?utm_source=instagram` (or any utm_*) is handed to Play as its install
 * referrer, so Play Console can tell which channel brought an install. Apple's
 * campaign links need a provider token as well, so the App Store link is left
 * as it is.
 *
 * Never cached: the answer depends on who asks, and a cached redirect would
 * send every visitor to the store of whoever asked first.
 */
export const dynamic = "force-dynamic";

const UTM_KEYS = ["utm_source", "utm_medium", "utm_campaign", "utm_content"];

function storeFor(userAgent: string, params: URLSearchParams): string | null {
  if (/android/i.test(userAgent)) {
    const referrer = new URLSearchParams();
    for (const key of UTM_KEYS) {
      const value = params.get(key);
      if (value) referrer.set(key, value);
    }
    const tail = referrer.size ? `&referrer=${encodeURIComponent(referrer.toString())}` : "";
    return PLAY_STORE_URL + tail;
  }
  if (/iphone|ipad|ipod/i.test(userAgent)) return APP_STORE_URL;
  return null;
}

export function GET(req: NextRequest) {
  const target = storeFor(req.headers.get("user-agent") ?? "", req.nextUrl.searchParams);
  const res = NextResponse.redirect(target ?? new URL(GET_THE_APP_HREF, req.nextUrl.origin), 302);
  res.headers.set("cache-control", "private, no-store");
  res.headers.set("vary", "User-Agent");
  return res;
}
