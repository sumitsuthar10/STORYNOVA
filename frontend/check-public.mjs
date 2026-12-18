import { chromium, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { once } from "node:events";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
const dir = await mkdtemp(tmpdir() + "/storynova-auth-");
const srv = spawn(process.execPath, ["server.mjs"], {
  env: {
    ...process.env,
    CLERK_PUBLISHABLE_KEY: "",
    PORT: "14181",
    DATA_DIR: dir,
    PUBLIC_ORIGIN: "",
  },
  stdio: ["ignore", "pipe", "inherit"],
});
let browser;
try {
  await Promise.race([
    once(srv.stdout, "data"),
    once(srv, "exit").then(() => {
      throw Error("Failed to start");
    }),
  ]);
  browser = await chromium.launch({ channel: "chrome" });
  const p = await browser.newPage({
    baseURL: "http://127.0.0.1:14181",
    viewport: { width: 1440, height: 900 },
  });
  p.setDefaultTimeout(6000);
  p.on("pageerror", (e) => console.error(e.message));
  p.on("console", (e) => {
    if (e.type() === "error") console.error(e.text().slice(0, 150));
  });
  const click = (name) => p.getByRole("button", { name, exact: true }).click();
  await p.goto("/");
  await p.locator(".land").waitFor();
  await p.evaluate(() => document.fonts.ready);
  await p.screenshot({ path: dir + "/home.png" });
  if (process.env.SHOTS) await p.screenshot({ path: "/tmp/snova-home.png" });
  await click("Play preview");
  await click("Pause preview");
  await p.setViewportSize({ width: 360, height: 800 });
  if (process.env.SHOTS) await p.screenshot({ path: "/tmp/snova-mobile.png" });
  expect(await p.evaluate(() => document.body.scrollWidth)).toBe(360);
  await p.goto("/dashboard");
  await p.waitForURL("**/login");
  const account = async (
    name,
    signup = true,
    password = "correct-test-only",
  ) => {
    await p.goto(signup ? "/signup" : "/login");
    await p.getByLabel("Username").fill(name);
    await p.locator("#pass").fill(password);
    await click(signup ? "Create account" : "Sign in");
  };
  await account("artist_1");
  await p.waitForURL("**/dashboard");
  await p.setViewportSize({ width: 1440, height: 900 });
  await p.getByRole("link", { name: "New project" }).click();
  await p.getByPlaceholder("Untitled project").fill("Private draft");
  await click("Continue to pages");
  await p.waitForURL("**/editor/**");
  await p.goto("/drafts");
  await p.getByText("Private draft").first().waitFor();
  await click("Sign out");
  await p.waitForURL("**/");
  await account("artist_2");
  await p.waitForURL("**/dashboard");
  await p.goto("/drafts");
  await p.getByText("No empty drafts").waitFor();
  await click("Sign out");
  await p.waitForURL("**/");
  await account("artist_1", false, "invalid-password");
  await p.getByRole("alert").waitFor();
  await account("artist_1", false);
  await p.waitForURL("**/dashboard");
  await p.goto("/drafts");
  await p.getByText("Private draft").first().waitFor();
  console.log(
    "Passed landing, preview, mobile, login, logout and two account draft isolation",
  );
  await click("Sign out");
  await p.waitForURL("**/");
} finally {
  await browser?.close();
  srv.kill();
  await rm(dir, { recursive: true, force: true });
}
