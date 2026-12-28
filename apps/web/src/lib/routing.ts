/**
 * Extracts the QR token from a guest table URL path such as "/t/qr-b01-demo".
 */
export function extractQrTokenFromPath(pathname: string): string | null {
  const match = pathname.match(/^\/t\/([^/]+)\/?$/);
  if (!match?.[1]) {
    return null;
  }
  try {
    const decoded = decodeURIComponent(match[1]).trim();
    return decoded.length > 0 ? decoded : null;
  } catch {
    return null;
  }
}

export type AppRoute =
  | { kind: "home" }
  | { kind: "guest"; qrToken: string }
  | { kind: "staff_login" }
  | { kind: "staff_board" }
  | { kind: "admin" };

export function parseAppRoute(pathname: string): AppRoute {
  if (/^\/admin\/?$/.test(pathname)) {
    return { kind: "admin" };
  }
  if (/^\/staff\/login\/?$/.test(pathname)) {
    return { kind: "staff_login" };
  }
  if (/^\/staff\/?$/.test(pathname)) {
    return { kind: "staff_board" };
  }
  const qrToken = extractQrTokenFromPath(pathname);
  if (qrToken) {
    return { kind: "guest", qrToken };
  }
  return { kind: "home" };
}
