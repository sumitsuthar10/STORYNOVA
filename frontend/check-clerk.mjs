import { generateKeyPairSync, sign } from "node:crypto";
import { strict as assert } from "node:assert";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
const dir = await mkdtemp(tmpdir() + "/storynova-clerk-");
const { publicKey, privateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2048,
});
const key =
  "pk_test_" + Buffer.from("test.clerk.accounts.dev$").toString("base64");
const srv = spawn(
  process.execPath,
  ["--import", "./tests/provider-fixture.mjs", process.argv[2] || "server.mjs"],
  {
    env: {
      ...process.env,
      PORT: "14182",
      DATA_DIR: dir,
      PUBLIC_ORIGIN: "",
      CLERK_PUBLISHABLE_KEY: key,
      FIXTURE_JWK: JSON.stringify({
        ...publicKey.export({ format: "jwk" }),
        kid: "test",
      }),
    },
    stdio: ["ignore", "pipe", "inherit"],
  },
);
const origin = "http://127.0.0.1:14182";
const encode = (v) => Buffer.from(JSON.stringify(v)).toString("base64url");
async function session(fields = {}, tamper = false) {
  const now = Math.floor(Date.now() / 1000);
  const data =
    encode({ alg: "RS256", typ: "JWT", cat: "cl_B7d4PD111AAA", kid: "test" }) +
    "." +
    encode({
      iss: "https://test.clerk.accounts.dev",
      sub: "user_1",
      sid: "sess_1",
      azp: origin,
      iat: now,
      nbf: now - 10,
      exp: now + 60,
      ...fields,
    });
  const signature = sign("RSA-SHA256", Buffer.from(data), privateKey).toString(
    "base64url",
  );
  return fetch(origin + "/api/session", {
    headers: {
      authorization: "Bearer " + data + "." + (tamper ? "bad" : signature),
    },
  });
}
try {
  await Promise.race([
    once(srv.stdout, "data"),
    once(srv, "exit").then(() => {
      throw Error("Server startup failed");
    }),
  ]);
  assert.ok((await (await fetch(origin + "/login")).text()).includes(key));
  assert.equal(
    (await fetch(origin + "/api/login", { method: "POST" })).status,
    404,
  );
  assert.equal((await fetch(origin + "/api/session")).status, 401);
  for (const bad of [
    { azp: "https://wrong.example" },
    { iss: "https://wrong.example" },
    { exp: 1 },
    { sts: "pending" },
  ])
    assert.equal((await session(bad)).status, 401);
  assert.equal((await session({}, true)).status, 401);
  const account = async (fields) =>
    (await (await session(fields)).json()).user.id;
  const first = await account();
  assert.equal(first, await account());
  assert.notEqual(first, await account({ sub: "user_2" }));
  console.log(
    "Verified offline Clerk signatures, issuer, origin, expiry, session status, account isolation and password endpoint shutdown",
  );
} finally {
  srv.kill();
  await rm(dir, { recursive: true, force: true });
}
