import { verifyToken } from "@clerk/backend";
import { createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import { createServer } from "node:http";
import { DatabaseSync } from "node:sqlite";
import {
  randomUUID,
  randomBytes,
  createHash,
  scrypt,
  timingSafeEqual,
} from "node:crypto";
import { promisify } from "node:util";
import { mkdirSync, existsSync, createReadStream } from "node:fs";
import { fileURLToPath } from "node:url";
import { join, extname } from "node:path";
const root = fileURLToPath(new URL("./site/", import.meta.url));
if (!existsSync(join(root, "index.html")))
  throw Error("Run npm run build:public first");
const port = Number(process.env.PORT || 4180);
const origin = process.env.PUBLIC_ORIGIN || "http://127.0.0.1:" + port;
const secure = origin.startsWith("https://");
if (
  new URL(origin).origin !== origin ||
  (!secure &&
    (process.env.NODE_ENV === "production" || process.env.PUBLIC_ORIGIN))
)
  throw Error(
    "Set PUBLIC_ORIGIN to your HTTPS origin without a trailing slash",
  );
const dir =
  process.env.DATA_DIR ||
  fileURLToPath(new URL("./.accounts/", import.meta.url));
mkdirSync(dir, { recursive: true, mode: 0o700 });
const db = new DatabaseSync(join(dir, "accounts.sqlite"));
db.exec(`CREATE TABLE IF NOT EXISTS users(id TEXT PRIMARY KEY,name TEXT UNIQUE,salt TEXT,digest BLOB);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY,owner TEXT,expires INTEGER);
CREATE INDEX IF NOT EXISTS expiry ON sessions(expires)`);
const publishableKey = process.env.CLERK_PUBLISHABLE_KEY?.trim() || "";
const host = Buffer.from(
  publishableKey.split("_")[2] || "",
  "base64",
).toString();
if (
  (secure && !publishableKey.startsWith("pk_live_")) ||
  (publishableKey &&
    (!/^pk_(test|live)_[A-Za-z0-9+/]+=*$/.test(publishableKey) ||
      !/^([a-z0-9-]+\.)+[a-z]+\$$/.test(host)))
)
  throw Error("Set CLERK_PUBLISHABLE_KEY. Production requires a live key.");
const base = "https://" + host.slice(0, -1);
let html = readFileSync(join(root, "index.html"), "utf8");
if (publishableKey) {
  const protect = "https://*.protect.clerk.com";
  const captcha = "https://challenges.cloudflare.com";
  html = html
    .replace(
      "script-src 'self'",
      "script-src 'self' " + base + " " + captcha + " " + protect,
    )
    .replace(
      "connect-src 'self'",
      "connect-src 'self' " +
        base +
        " " +
        protect +
        ":* https://clerk-telemetry.com https://*.clerk-telemetry.com https://img.clerk.com",
    )
    .replace("img-src 'self'", "img-src 'self' https://img.clerk.com " + base)
    .replace(
      "form-action 'none'",
      "frame-src 'self' " +
        captcha +
        " " +
        protect +
        " " +
        base +
        "; form-action 'self' " +
        base,
    )
    .replace(
      "</head>",
      '<meta name="clerk-key" content="' + publishableKey + '"></head>',
    );
}
let keys = new Map(),
  refreshed = 0,
  loading;
async function signingKey(kid) {
  const age = Date.now() - refreshed;
  if (age > 300000 || (!keys.has(kid) && age > 10000)) {
    loading ??= (async () => {
      const r = await fetch(base + "/.well-known/jwks.json", {
        redirect: "error",
        signal: AbortSignal.timeout(7000),
      });
      if (!r.ok) throw Error("Key service unavailable");
      const data = await r.json();
      keys = new Map(
        data.keys
          .filter((k) => k.kty === "RSA" && (!k.alg || k.alg === "RS256"))
          .map((k) => [
            k.kid,
            createPublicKey({ key: k, format: "jwk" }).export({
              type: "spki",
              format: "pem",
            }),
          ]),
      );
      refreshed = Date.now();
    })().finally(() => {
      loading = undefined;
    });
    await loading;
  }
  return keys.get(kid);
}
async function clerkSession(req) {
  const token = req.headers.authorization?.match(
    /^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/,
  )?.[1];
  if (!token) return null;
  const header = JSON.parse(
    Buffer.from(token.split(".")[0], "base64url").toString(),
  );
  if (header.alg !== "RS256" || !header.kid) return null;
  const jwtKey = await signingKey(header.kid);
  if (!jwtKey) return null;
  const claims = await verifyToken(token, {
    jwtKey,
    issuer: base,
    authorizedParties: [origin],
  });
  if (
    claims.iss !== base ||
    claims.azp !== origin ||
    !claims.sid ||
    claims.sts === "pending" ||
    !claims.sub?.startsWith("user_")
  )
    return null;
  return { id: externalOwner(claims.sub), subject: claims.sub };
}
db.exec(
  "CREATE TABLE IF NOT EXISTS identities(issuer TEXT, subject TEXT, owner TEXT UNIQUE, PRIMARY KEY(issuer,subject))",
);
function externalOwner(subject) {
  const exists = db
    .prepare("SELECT owner FROM identities WHERE issuer=? AND subject=?")
    .get(base, subject);
  if (exists) return exists.owner;
  const id = randomUUID();
  db.exec("BEGIN");
  try {
    // A dot keeps generated names out of the password username namespace.
    db.prepare("INSERT INTO users(id,name) VALUES(?,?)").run(
      id,
      "creator." + id.slice(0, 12),
    );
    db.prepare("INSERT INTO identities VALUES(?,?,?)").run(base, subject, id);
    db.exec("COMMIT");
    return id;
  } catch (e) {
    db.exec("ROLLBACK");
    throw e;
  }
}
const cookie = secure ? "__Host-storynova" : "storynova";
const hash = (t) => createHash("sha256").update(t).digest("hex");
const derive = promisify(scrypt);
const limits = new Map();
let active = 0;
function limited(key, max) {
  const now = Date.now();
  if (!limits.has(key) || limits.get(key).until < now)
    limits.set(key, { until: now + 60000, count: 0 });
  return ++limits.get(key).count > max;
}
setInterval(() => {
  for (const [key, v] of limits) if (v.until < Date.now()) limits.delete(key);
  db.prepare("DELETE FROM sessions WHERE expires<=?").run(Date.now());
}, 60000).unref();
async function auth(req, res, path) {
  res.setHeader("Content-Type", "application/json");
  const send = (status, data) => {
    res.statusCode = status;
    res.end(JSON.stringify(data));
  };
  const fail = (status, error) => send(status, { error });
  if (publishableKey) {
    if (path !== "/api/session" || req.method !== "GET")
      return fail(404, "Unknown action");
    try {
      const user = await clerkSession(req);
      if (user) return send(200, { user });
    } catch {}
    return fail(401, "Could not verify your Clerk session. Sign in again.");
  }
  // Password login is only available for unconfigured loopback development.
  const token =
    (req.headers.cookie || "")
      .split(";")
      .map((x) => x.trim())
      .find((x) => x.startsWith(cookie + "="))
      ?.slice(cookie.length + 1) || "";
  const key = hash(token);
  if (path === "/api/session" && req.method === "GET") {
    const user = db
      .prepare(
        "SELECT id,name FROM users JOIN sessions ON owner=id WHERE token=? AND expires>?",
      )
      .get(key, Date.now());
    return send(200, { user: user || null });
  }
  const set = (value, age, suffix = "") =>
    res.appendHeader(
      "Set-Cookie",
      cookie +
        suffix +
        "=" +
        value +
        "; Path=/; HttpOnly; SameSite=Lax; Max-Age=" +
        age +
        (secure ? "; Secure" : ""),
    );
  const revoke = () =>
    db.prepare("DELETE FROM sessions WHERE token=?").run(key);
  const finish = (owner) => {
    revoke();
    const next = randomBytes(32).toString("hex");
    db.prepare("INSERT INTO sessions VALUES(?,?,?)").run(
      hash(next),
      owner,
      Date.now() + 604800000,
    );
    set(next, 604800);
  };
  if (
    req.method !== "POST" ||
    req.headers.origin !== origin ||
    req.headers["content-type"] !== "application/json"
  )
    return fail(403, "Check your site address and refresh.");
  if (path === "/api/logout") {
    revoke();
    set("", 0);
    return send(200, { ok: true });
  }
  if (!["/api/login", "/api/signup"].includes(path))
    return fail(404, "Unknown action");
  if (
    limited("ip:" + req.socket.remoteAddress, secure ? 120 : 30) ||
    active >= 3
  )
    return fail(429, "Please try again in a minute.");
  let body = "";
  req.setEncoding("utf8");
  for await (const part of req) {
    body += part;
    if (body.length > 2048) return fail(413, "Request too large");
  }
  let data;
  try {
    data = JSON.parse(body);
  } catch {
    return fail(400, "Invalid request");
  }
  const name =
    typeof data?.name === "string" ? data.name.trim().toLowerCase() : "";
  const password = data?.password;
  if (
    !/^[a-z0-9_-]{3,32}$/.test(name) ||
    typeof password !== "string" ||
    password.length < 12 ||
    password.length > 128
  )
    return fail(
      400,
      "Use a valid username and a password of 12–128 characters.",
    );
  if (limited("name:" + name, 8))
    return fail(429, "Please try again in a minute.");
  const signup = path === "/api/signup";
  let user = db.prepare("SELECT * FROM users WHERE name=?").get(name);
  const salt = user?.salt || randomBytes(16).toString("hex");
  active++;
  let digest;
  try {
    digest = await derive(password, salt, 64, {
      N: 131072,
      r: 8,
      p: 1,
      maxmem: 160 * 1024 * 1024,
    });
  } finally {
    active--;
  }
  if (signup) {
    const id = randomUUID();
    if (
      !db
        .prepare("INSERT OR IGNORE INTO users VALUES(?,?,?,?)")
        .run(id, name, salt, digest).changes
    )
      return fail(409, "That username is taken.");
    user = { id, name };
  } else if (!user || !timingSafeEqual(user.digest, digest))
    return fail(401, "Incorrect username or password.");
  finish(user.id);
  send(200, { ok: true });
}
const mime = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript",
  ".mjs": "text/javascript",
  ".css": "text/css",
  ".svg": "image/svg+xml",
  ".woff2": "font/woff2",
  ".woff": "font/woff",
  ".txt": "text/plain",
  ".wasm": "application/wasm",
};
createServer(async (req, res) => {
  res.setHeader("Cache-Control", "no-store");
  res.setHeader("X-Content-Type-Options", "nosniff");
  res.setHeader("Content-Security-Policy", "frame-ancestors 'none'");
  res.setHeader("Referrer-Policy", "same-origin");
  try {
    const path = new URL(req.url, origin).pathname;
    if (path.startsWith("/api/")) return await auth(req, res, path);
    const file =
      /^\/(assets\/[\w.-]+|studio\.svg|pdf\.worker\.min\.mjs|THIRD-PARTY-NOTICES\.txt)$/.test(
        path,
      )
        ? path.slice(1)
        : "index.html";
    if (
      !["GET", "HEAD"].includes(req.method) ||
      !mime[extname(file)] ||
      !existsSync(join(root, file))
    ) {
      res.writeHead(404);
      return res.end();
    }
    res.setHeader("Content-Type", mime[extname(file)]);
    if (file === "index.html") return res.end(html);
    createReadStream(join(root, file))
      .on("error", () => res.destroy())
      .pipe(res);
  } catch {
    res.writeHead(500);
    res.end();
  }
}).listen(port, secure ? "0.0.0.0" : "127.0.0.1", () =>
  console.log("STORYNOVA " + origin),
);
