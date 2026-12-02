import { filterPublicHtml, publicContentIds } from "./_lib/public-content.js";

// Cloudflare Access JWT verification middleware
// Denies by default: every write, and every /api/* or /admin/* request, needs a
// valid Access token unless it is explicitly listed as public below.
// Requires CF_ACCESS_TEAM_DOMAIN (secret) and CF_ACCESS_AUD (wrangler.toml).

// Public read endpoints (build-time fetch and public pages)
const PUBLIC_GET_ROUTES = new Set([
  "/api/events",
  "/api/presentations",
  "/api/sponsors",
  "/api/updates",
  "/api/volunteer-roles",
  "/api/calendar.ics"
]);

// Public write endpoints: protected by Cloudflare Turnstile bot check
const PUBLIC_POST_ROUTES = new Set([
  "/api/subscribe",
  "/api/rsvps",
  "/api/mentorship",
  "/api/sponsor-inquiries",
  "/api/volunteer-applications"
]);

const LOCAL_HOSTS = new Set(["localhost", "127.0.0.1", "[::1]"]);

// Pages routing ignores case and trailing slashes, so auth checks must too.
function normalizePath(pathname) {
  let path = pathname;
  try {
    path = decodeURIComponent(path);
  } catch {
    // Keep the raw path if it is not valid percent-encoding
  }
  return path.toLowerCase().replace(/\/{2,}/g, "/").replace(/\/+$/, "") || "/";
}

// JWT segments are base64url (no padding, "-" and "_"), not plain base64.
function decodeBase64Url(segment) {
  const binary = atob(segment.replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function decodeJson(segment) {
  return JSON.parse(new TextDecoder().decode(decodeBase64Url(segment)));
}

async function verifyJwt(request, env) {
  const token =
    request.headers.get("Cf-Access-Jwt-Assertion") ||
    getCookie(request, "CF_Authorization");
  if (!token) return false;

  try {
    const parts = token.split(".");
    if (parts.length !== 3) return false;

    const header = decodeJson(parts[0]);
    if (header.alg !== "RS256") return false;

    const issuer = `https://${env.CF_ACCESS_TEAM_DOMAIN}.cloudflareaccess.com`;
    const certsResp = await fetch(`${issuer}/cdn-cgi/access/certs`);
    const { keys } = await certsResp.json();
    const key = keys.find((k) => k.kid === header.kid);
    if (!key) return false;

    const cryptoKey = await crypto.subtle.importKey(
      "jwk",
      key,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"]
    );

    const data = new TextEncoder().encode(`${parts[0]}.${parts[1]}`);
    const signature = decodeBase64Url(parts[2]);
    const valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", cryptoKey, signature, data);
    if (!valid) return false;

    const payload = decodeJson(parts[1]);
    const now = Date.now() / 1000;
    if (typeof payload.exp !== "number" || now >= payload.exp) return false;
    if (payload.nbf && now + 60 < payload.nbf) return false;
    if (payload.iss !== issuer) return false;

    // Only accept tokens issued for this Access application
    const audiences = Array.isArray(payload.aud) ? payload.aud : [payload.aud];
    if (!audiences.includes(env.CF_ACCESS_AUD)) return false;

    return payload;
  } catch {
    return false;
  }
}

function getCookie(request, name) {
  const cookies = request.headers.get("Cookie") || "";
  const match = cookies.match(new RegExp(`(?:^|;\\s*)${name}=([^;]*)`));
  return match ? match[1] : null;
}

function isPublic(method, path, searchParams) {
  if (method === "POST") return PUBLIC_POST_ROUTES.has(path);
  if (method !== "GET" && method !== "HEAD") return false;
  // ?all=1 includes hidden, unpublished, or closed items, so it is admin-only
  if (path.startsWith("/api/") && searchParams.has("all")) return false;
  if (PUBLIC_GET_ROUTES.has(path)) return true;
  return !path.startsWith("/api/") && path !== "/api" && !path.startsWith("/admin");
}

const SECURITY_POLICY = "frame-ancestors 'none'; object-src 'none'; base-uri 'self'";
const REPORT_ONLY_POLICY = "default-src 'self'; script-src 'self' 'unsafe-inline' https://challenges.cloudflare.com; style-src 'self' 'unsafe-inline' https://fonts.googleapis.com; font-src 'self' https://fonts.gstatic.com; img-src 'self' https: data:; connect-src 'self' https://challenges.cloudflare.com; frame-src https://challenges.cloudflare.com https://www.youtube.com https://www.youtube-nocookie.com; object-src 'none'; base-uri 'self'; frame-ancestors 'none'; form-action 'self'";

function secureResponse(response, privateResponse = false) {
  const headers = new Headers(response.headers);
  // Keep stronger per-route policies, including the upload sandbox.
  if (!headers.has('Content-Security-Policy')) headers.set('Content-Security-Policy', SECURITY_POLICY);
  headers.set('X-Content-Type-Options', 'nosniff');
  headers.set('Referrer-Policy', 'strict-origin-when-cross-origin');
  headers.set('X-Frame-Options', 'DENY');
  if ((headers.get('Content-Type') || '').toLowerCase().includes('text/html')) {
    headers.set('Content-Security-Policy-Report-Only', REPORT_ONLY_POLICY);
    headers.delete('Content-Length');
  }
  if (privateResponse) {
    headers.set('Cache-Control', 'private, no-store');
    headers.set('CDN-Cache-Control', 'no-store');
    headers.set('Cloudflare-CDN-Cache-Control', 'no-store');
    headers.delete('ETag');
    headers.delete('Last-Modified');
  }
  return new Response(response.body, { status: response.status, statusText: response.statusText, headers });
}

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);
  const path = normalizePath(url.pathname);
  const local = LOCAL_HOSTS.has(url.hostname);
  const publicRequest = isPublic(request.method, path, url.searchParams);

  if (!publicRequest && !(local && !env.CF_ACCESS_TEAM_DOMAIN)) {
    if (!env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) {
      return secureResponse(new Response('Authentication is not configured', { status: 503 }), true);
    }
    const payload = await verifyJwt(request, env);
    if (!payload) return secureResponse(new Response('Unauthorized', { status: 401 }), true);
    context.data.user = payload;
  }

  // Always fetch a complete page so a stale conditional response cannot bypass filtering.
  let nextRequest = request;
  if (publicRequest && ['GET', 'HEAD'].includes(request.method) && !path.startsWith('/api/') && /(?:\/[^.]*|\.html)$/.test(path)) {
    const headers = new Headers(request.headers);
    headers.delete('If-None-Match');
    headers.delete('If-Modified-Since');
    nextRequest = new Request(request, { headers });
  }
  let response = await context.next(nextRequest);
  const isHtml = (response.headers.get('Content-Type') || '').toLowerCase().includes('text/html');
  if (publicRequest && isHtml && ['GET', 'HEAD'].includes(request.method) && !(local && !env.DB)) {
    try {
      const ids = await publicContentIds(env.DB);
      if (request.method === 'HEAD') {
        response = new Response(null, { status: response.status, statusText: response.statusText, headers: response.headers });
      } else {
        response = filterPublicHtml(response, ids);
      }
    } catch {
      return secureResponse(new Response(request.method === 'HEAD' ? null : 'Content is temporarily unavailable.', { status: 503 }), true);
    }
  }
  return secureResponse(response, !publicRequest || isHtml);
}
