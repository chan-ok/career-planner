// Verifies Cloudflare Access JWTs (Cf-Access-Jwt-Assertion) for deployed workers.
// Browser API routes require a signed-in user email; /mcp also accepts a Service Token.
const decoder = new TextDecoder("utf-8", { fatal: true });
const encoder = new TextEncoder();
const cache = new Map();
const ttlMs = 5 * 60 * 1000;
const refreshCooldownMs = 30 * 1000;

function cleanHost(raw) {
  const trimmed = typeof raw === "string" ? raw.trim().replace(/\/+$/, "") : "";
  if (!trimmed) return "";
  const host = trimmed.startsWith("https://") ? trimmed.slice(8) : trimmed;
  return /^[a-z0-9-]+(?:\.[a-z0-9-]+)+$/i.test(host) ? host.toLowerCase() : "";
}

function decodeBytes(part) {
  if (!/^[A-Za-z0-9_-]+$/.test(part)) throw Error("base64url");
  const padded =
    part.replaceAll("-", "+").replaceAll("_", "/") + "=".repeat((4 - (part.length % 4)) % 4);
  const binary = atob(padded);
  return Uint8Array.from(binary, (c) => c.charCodeAt(0));
}

function decodeJson(part) {
  return JSON.parse(decoder.decode(decodeBytes(part)));
}

export function accessConfig(env) {
  const rawDomain =
    typeof env.CF_ACCESS_TEAM_DOMAIN === "string" ? env.CF_ACCESS_TEAM_DOMAIN.trim() : "";
  const rawAud = typeof env.CF_ACCESS_AUD === "string" ? env.CF_ACCESS_AUD.trim() : "";
  const rawEmail = typeof env.CF_ACCESS_EMAIL === "string" ? env.CF_ACCESS_EMAIL.trim() : "";
  const rawMcpAud = typeof env.CF_ACCESS_MCP_AUD === "string" ? env.CF_ACCESS_MCP_AUD.trim() : "";
  if (!rawDomain && !rawAud && !rawEmail && !rawMcpAud) return null;
  const teamDomain = cleanHost(rawDomain);
  if (!teamDomain || !rawAud) return { invalid: true };
  const emails = rawEmail
    ? rawEmail
        .split(",")
        .map((e) => e.trim().toLowerCase())
        .filter(Boolean)
    : [];
  if (rawEmail && (!emails.length || emails.some((e) => !e.includes("@"))))
    return { invalid: true };
  const mcpAudiences = rawMcpAud
    ? [rawAud, ...rawMcpAud.split(",").map((a) => a.trim()).filter(Boolean)]
    : [rawAud];
  return {
    teamDomain,
    issuer: "https://" + teamDomain,
    audience: rawAud,
    mcpAudiences,
    emails,
  };
}

async function loadKeys(teamDomain, kid, nowMs = Date.now()) {
  const entry = cache.get(teamDomain);
  const hasKid = (keys) => keys.some((k) => k?.kid === kid);
  if (entry && nowMs - entry.at < ttlMs && hasKid(entry.keys)) return entry.keys;
  if (entry && nowMs - entry.at < ttlMs && nowMs - entry.missedAt < refreshCooldownMs)
    return entry.keys;
  if (entry) entry.missedAt = nowMs;
  const res = await fetch(`https://${teamDomain}/cdn-cgi/access/certs`, {
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
  });
  if (!res.ok) throw Error("certs");
  const body = await res.json();
  if (!Array.isArray(body?.keys)) throw Error("certs");
  cache.set(teamDomain, { keys: body.keys, at: nowMs, missedAt: entry ? nowMs : 0 });
  return body.keys;
}

export async function verifyAccess(req, config, { allowService = false } = {}) {
  if (config.invalid) {
    return {
      ok: false,
      status: 403,
      code: "misconfigured",
      message: "Cloudflare Access 설정을 확인하세요.",
    };
  }
  const token = req.headers.get("cf-access-jwt-assertion")?.trim();
  if (!token || token.length > 16384) {
    return {
      ok: false,
      status: 401,
      code: "unauthenticated",
      message: "Cloudflare Access 로그인이 필요합니다.",
    };
  }
  let header, claims, signature, signed;
  try {
    const parts = token.split(".");
    if (parts.length !== 3 || parts.some((p) => !p)) throw Error("jwt");
    header = decodeJson(parts[0]);
    claims = decodeJson(parts[1]);
    signature = decodeBytes(parts[2]);
    signed = encoder.encode(`${parts[0]}.${parts[1]}`);
  } catch {
    return {
      ok: false,
      status: 401,
      code: "unauthenticated",
      message: "Cloudflare Access 로그인이 필요합니다.",
    };
  }
  if (header?.alg !== "RS256" || typeof header.kid !== "string" || !header.kid) {
    return {
      ok: false,
      status: 401,
      code: "unauthenticated",
      message: "Cloudflare Access 로그인이 필요합니다.",
    };
  }
  let keys;
  try {
    keys = await loadKeys(config.teamDomain, header.kid);
  } catch {
    return {
      ok: false,
      status: 503,
      code: "unavailable",
      message: "Cloudflare Access 인증을 확인하지 못했습니다.",
    };
  }
  const jwk = keys.find(
    (k) =>
      k?.kid === header.kid &&
      k.kty === "RSA" &&
      (!k.alg || k.alg === "RS256") &&
      (!k.use || k.use === "sig"),
  );
  if (!jwk) {
    return {
      ok: false,
      status: 401,
      code: "unauthenticated",
      message: "Cloudflare Access 로그인이 필요합니다.",
    };
  }
  let valid = false;
  try {
    const key = await crypto.subtle.importKey(
      "jwk",
      jwk,
      { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
      false,
      ["verify"],
    );
    valid = await crypto.subtle.verify("RSASSA-PKCS1-v1_5", key, signature, signed);
  } catch {
    valid = false;
  }
  if (!valid) {
    return {
      ok: false,
      status: 401,
      code: "unauthenticated",
      message: "Cloudflare Access 로그인이 필요합니다.",
    };
  }
  const now = Math.floor(Date.now() / 1000);
  const audiences = Array.isArray(claims?.aud) ? claims.aud : [claims?.aud];
  const expectedAudiences = allowService ? config.mcpAudiences : [config.audience];
  if (
    claims?.iss !== config.issuer ||
    !audiences.some((aud) => typeof aud === "string" && expectedAudiences.includes(aud)) ||
    typeof claims.exp !== "number" ||
    claims.exp <= now ||
    (claims.nbf !== undefined && (typeof claims.nbf !== "number" || claims.nbf > now + 60))
  ) {
    return {
      ok: false,
      status: 401,
      code: "unauthenticated",
      message: "Cloudflare Access 로그인이 필요합니다.",
    };
  }
  const email = typeof claims.email === "string" ? claims.email.trim() : "";
  if (email && email.includes("@")) {
    if (config.emails.length && !config.emails.includes(email.toLowerCase())) {
      return {
        ok: false,
        status: 403,
        code: "forbidden",
        message: "허용된 계정이 아닙니다.",
      };
    }
    return { ok: true, kind: "user", email, session: "access:" + email.toLowerCase() };
  }
  const service = typeof claims.common_name === "string" ? claims.common_name.trim() : "";
  if (allowService && service) return { ok: true, kind: "service", service };
  return {
    ok: false,
    status: 403,
    code: "forbidden",
    message: "허용된 계정이 아닙니다.",
  };
}
