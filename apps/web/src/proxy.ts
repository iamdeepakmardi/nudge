import { NextResponse, type NextRequest } from "next/server";

const PROTECTED_PREFIXES = ["/dashboard", "/action-items", "/meeting", "/settings"];
const AUTH_ROUTES = ["/login", "/signup"];

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  const token = request.cookies.get("motivecho_token")?.value;

  if (PROTECTED_PREFIXES.some((prefix) => pathname.startsWith(prefix)) && !token) {
    return NextResponse.redirect(new URL("/login", request.url));
  }

  if (AUTH_ROUTES.includes(pathname) && token) {
    return NextResponse.redirect(new URL("/dashboard", request.url));
  }

  return NextResponse.next();
}

export const config = {
  matcher: ["/dashboard/:path*", "/action-items/:path*", "/meeting/:path*", "/settings/:path*", "/login", "/signup"],
};
