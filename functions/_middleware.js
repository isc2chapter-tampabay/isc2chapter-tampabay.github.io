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

export async function onRequest(context) {
  const { request, env } = context;
  const url = new URL(request.url);

  if (isPublic(request.method, normalizePath(url.pathname), url.searchParams)) {
    return context.next();
  }

  // Local development only: skip auth when Access is not configured
  if (LOCAL_HOSTS.has(url.hostname) && !env.CF_ACCESS_TEAM_DOMAIN) {
    return context.next();
  }

  // Anywhere else, missing configuration must never open the door
  if (!env.CF_ACCESS_TEAM_DOMAIN || !env.CF_ACCESS_AUD) {
    return new Response("Authentication is not configured", { status: 503 });
  }

  const payload = await verifyJwt(request, env);
  if (!payload) {
    return new Response("Unauthorized", { status: 401 });
  }

  // Attach user info to request for downstream handlers
  context.data.user = payload;
  return context.next();
}
