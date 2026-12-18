import { execFileSync } from "node:child_process";
import { test, expect } from "@playwright/test";
import path from "node:path";
const blocked = new WeakMap<object, string[]>();
test.beforeEach(async ({ page }) => {
  if (!process.env.DEVICE_TEST) return;
  if (process.env.PUBLIC_TEST) {
    await page.request
      .post("/api/signup", {
        headers: { Origin: "http://127.0.0.1:13030" },
        data: {
          name: "test_" + crypto.randomUUID().slice(0, 16),
          password: crypto.randomUUID(),
        },
      })
      .then((res) => expect(res.ok()).toBeTruthy());
  }
  const calls: string[] = [];
  blocked.set(page, calls);
  await page.context().route("**/*", (route) => {
    const req = route.request(),
      u = new URL(req.url());
    if (["blob:", "data:"].includes(u.protocol)) return route.continue();
    if (
      u.origin !== "http://127.0.0.1:13030" ||
      req.method() !== "GET" ||
      (u.pathname.startsWith("/api/") &&
        !(process.env.PUBLIC_TEST && u.pathname === "/api/session"))
    ) {
      calls.push(req.method() + " " + u.origin + u.pathname);
      return route.abort();
    }
    return route.continue();
  });
  page.on("websocket", (ws) => calls.push(ws.url()));
  page.on("console", (m) => {
    if (m.type() === "error") console.log(m.text().slice(0, 300));
  });
});
test.afterEach(async ({ page }) => {
  if (process.env.DEVICE_TEST) expect(blocked.get(page)).toEqual([]);
});
test("guided comic editor to playable MP4", async ({ page }) => {
  page.on("pageerror", (e) => console.error(e));
  const pick = (name: string) =>
    page.getByRole("button", { name, exact: true });
  const snap = async (name: string) =>
    page.screenshot({ path: test.info().outputPath(name + ".png") });
  await page.goto("/");
  await page.evaluate(() => document.fonts.ready);
  await expect(page.getByRole("link", { name: "New project" })).toBeVisible();
  await snap("welcome");
  await page.getByRole("link", { name: "New project" }).click();
  await page.getByPlaceholder("Untitled project").fill("Night on the ridge");
  await pick("Continue to pages").click();
  const file = page.locator("input[type=file]").first();
  await file.setInputFiles(path.join(process.env.FIXTURES!, "ridge.pdf"));
  await expect(
    page.locator(".step0").getByText("2 panels", { exact: true }),
  ).toBeVisible();
  await pick("Split left/right").click();
  await expect(page.getByText("3 panels", { exact: true })).toBeVisible();
  await pick("Merge next").click();
  await pick("Continue to narration").click();
  await file.setInputFiles(path.join(process.env.FIXTURES!, "take.wav"));
  await pick("Play recording").click();
  await expect(pick("Pause")).toBeVisible();
  await pick("Continue to script").click();
  await file.setInputFiles({
    name: "voice.txt",
    mimeType: "text/plain",
    buffer: Buffer.from("The moon rises. The traveler turns."),
  });
  await expect(page.getByLabel("Explanation script")).toHaveValue(/moon/);
  await expect(
    page.getByLabel("Auto-sync script, voiceover and panels"),
  ).toBeChecked();
  await expect(page.getByText("Panel 1 of 2")).toBeVisible();
  await pick("Next panel").click();
  await expect(page.getByText("Panel 2 of 2")).toBeVisible();
  await page.setViewportSize({ width: 1050, height: 740 });
  await snap("script");
  await page.setViewportSize({ width: 1440, height: 900 });
  await pick("Continue to style").click();
  await snap("style");
  await pick("Build timeline").click();
  await expect(page.getByText("Shot 1 · framing")).toBeVisible();
  await expect(
    page.getByText(/^(Visual clue · moon|Estimated · reading order)$/),
  ).toBeVisible();
  await pick("Storyboard").click();
  await page
    .getByLabel("Panel style", { exact: true })
    .first()
    .selectOption("Dark Arrival");
  await expect(
    page.getByLabel("Sound cue", { exact: true }).first(),
  ).toHaveValue("Heartbeat");
  await page
    .getByLabel("Panel style", { exact: true })
    .last()
    .selectOption("Power Reveal");
  await snap("storyboard");
  await pick("Back to timeline").click();
  await expect(page.getByLabel("Voice tone", { exact: true })).toHaveValue(
    "Deep",
  );
  await page.getByLabel("Motion", { exact: true }).selectOption("Left");
  await page
    .getByLabel("Transition", { exact: true })
    .selectOption("Wipe left");
  await page.getByLabel("Transition duration").fill("0.6");
  await pick("Apply transition to all shots").click();
  await expect(pick("Saved")).toBeVisible();
  await page.reload();
  await expect(page.getByLabel("Motion", { exact: true })).toHaveValue("Left");
  await expect(page.getByLabel("Transition", { exact: true })).toHaveValue(
    "Wipe left",
  );
  await expect(page.getByLabel("Transition duration")).toHaveValue("0.6");
  await snap("timeline");
  await pick("Preview").click();
  const vid = page.locator("video");
  await expect(vid).toBeVisible();
  await vid.evaluate(async (v: HTMLVideoElement) => {
    v.muted = true;
    await v.play();
  });
  await expect
    .poll(() => vid.evaluate((v: HTMLVideoElement) => v.currentTime))
    .toBeGreaterThan(0);
  await page
    .locator(".tabs")
    .getByRole("button", { name: "Export", exact: true })
    .click();
  await page.getByLabel("Resolution").selectOption("720");
  await expect(page.getByText("Source permissions")).toHaveCount(0);
  await expect(pick("Render MP4")).toBeEnabled();
  await pick("Render MP4").click();
  await expect(page.getByText("Latest render", { exact: true })).toBeVisible({
    timeout: 40000,
  });
  await expect(page.getByText(/1280 × 720/)).toBeVisible();
  await expect(page.getByText(/captions.srt/)).toBeVisible();
  const download = page.waitForEvent("download");
  await page.getByText(/video.mp4/).click();
  expect((await download).suggestedFilename()).toBe("video.mp4");
  if (process.env.DEVICE_FFPROBE) {
    const probe = JSON.parse(
      execFileSync(
        process.env.DEVICE_FFPROBE,
        [
          "-v",
          "error",
          "-show_streams",
          "-of",
          "json",
          await (await download).path(),
        ],
        { encoding: "utf8" },
      ),
    );
    const video = probe.streams.find(
      (s: { codec_type: string }) => s.codec_type === "video",
    );
    const audio = probe.streams.find(
      (s: { codec_type: string }) => s.codec_type === "audio",
    );
    expect(video.codec_name).toBe("h264");
    expect(audio.codec_name).toBe("aac");
    expect(video.width).toBe(1280);
    expect(video.height).toBe(720);
    expect(
      Math.abs(Number(audio.duration) - Number(video.duration)),
    ).toBeLessThan(0.1);
  }
  await expect
    .poll(() => vid.evaluate((v: HTMLVideoElement) => v.duration))
    .toBeCloseTo(4, 0);
  await page.goto("/exports");
  page.once("dialog", (dialog) => dialog.accept());
  await page.getByRole("button", { name: "Delete preview" }).click();
  await expect(page.getByText("preview · done")).toHaveCount(0);
  await expect(page.getByText("render · done")).toBeVisible();
});

test("import a comic on mobile and handle a broken image", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  await expect(page.getByRole("link", { name: "New project" })).toBeVisible();
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page
    .locator(".projectsView input[type=file]")
    .setInputFiles(path.join(process.env.FIXTURES!, "ridge.pdf"));
  await expect(
    page.locator(".step0").getByText("2 panels", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Script", exact: true }).click();
  await expect(page.getByLabel("Explanation script")).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("phone.png") });
  expect(
    await page.evaluate(() => document.documentElement.scrollWidth),
  ).toBeLessThanOrEqual(390);
  await page.getByRole("button", { name: "Pages", exact: true }).click();
  await page
    .locator("input[type=file]")
    .first()
    .setInputFiles({
      name: "broken.png",
      mimeType: "image/png",
      buffer: Buffer.from("broken"),
    });
  await expect(page.getByRole("alert").first()).toBeVisible();
  await expect(
    page.locator(".step0").getByText("2 panels", { exact: true }),
  ).toBeVisible();
});

test("device export stays in this browser profile", async ({
  page,
  browser,
}) => {
  test.skip(!process.env.DEVICE_TEST);
  await page.goto("/settings");
  await expect(page.getByText(/MP4 · |WebM · /)).toBeVisible();
  console.log("Device probe", await page.locator("article h3").innerText());
  await page.goto("/");
  await page
    .locator(".projectsView input[type=file]")
    .setInputFiles(path.join(process.env.FIXTURES!, "ridge.pdf"));
  await expect(
    page.locator(".step0").getByText("2 panels", { exact: true }),
  ).toBeVisible();
  await page.getByRole("button", { name: "Script", exact: true }).click();
  await page
    .getByLabel("Explanation script")
    .fill("A traveler arrives. Another leaves.");
  await page.getByRole("button", { name: "Continue to style" }).click();
  await page.getByRole("button", { name: "Build timeline" }).click();
  await expect(page.getByText("Shot 1 · framing")).toBeVisible();
  await page
    .locator(".tabs")
    .getByRole("button", { name: "Export", exact: true })
    .click();
  await page.getByLabel("Codec").selectOption("webm");
  await page.getByLabel("Resolution").selectOption("480");
  await page.getByRole("button", { name: "Render WebM" }).click();
  await expect(page.getByText("Latest render", { exact: true })).toBeVisible({
    timeout: 50000,
  });
  await page.goto("/exports");
  await expect(page.getByText(/video.webm/)).toBeVisible();
  const other = await browser.newContext();
  try {
    if (process.env.PUBLIC_TEST)
      await other.addCookies(await page.context().cookies());
    const view = await other.newPage();
    await view.goto("http://127.0.0.1:13030/exports");
    await expect(view.getByText(/Preview or export a project/)).toBeVisible();
  } finally {
    await other.close();
  }
});

test("Pasted panel directions pin narration and subtitles to shots", async ({
  page,
}) => {
  const pick = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await page.getByRole("link", { name: "New project" }).click();
  await page.getByPlaceholder("Untitled project").fill("Panel directions");
  await pick("Continue to pages").click();
  const file = page.locator("input[type=file]").first();
  await file.setInputFiles(path.join(process.env.FIXTURES!, "ridge.pdf"));
  await expect(
    page.locator(".step0").getByText("2 panels", { exact: true }),
  ).toBeVisible();
  await pick("Continue to narration").click();
  await file.setInputFiles(path.join(process.env.FIXTURES!, "take.wav"));
  await expect(pick("Play recording")).toBeVisible();
  await pick("Continue to script").click();
  await page.getByLabel("Explanation script").fill("First line.\nSecond line.");
  await pick("Continue to style").click();
  const box = page.getByLabel("Panel editing instructions");
  await box.fill("Panel 99\nEditing: Fog");
  await expect(pick("Build timeline")).toBeDisabled();
  await box.fill("Panel 2\nEditing: Fog\nPanel 1\nEditing: Action");
  await expect(page.locator(".planItem").first()).toContainText("Second line.");
  await pick("Script").click();
  await page.getByLabel("Explanation script").fill("");
  await pick("Continue to style").click();
  await box.fill(
    'Panel 2 — The return\n00:00–00:01.5\nVoiceover: "The moon rises."\nSubtitle: First caption\nEditing: Slow zoom, drifting fog, heartbeat sound.\n\nPanel 1 — The signal\n00:01.5–00:04\nVoiceover: The traveler turns.\nEditing: Eye glow, camera shake, bass impact.',
  );
  await expect(page.locator(".planItem").first()).toContainText("Heartbeat");
  await pick("Build timeline").click();
  const shots = page.locator(".sceneRow");
  await expect(shots).toHaveCount(2);
  await expect(shots.first()).toContainText("Shot 1 · Panel 2");
  await expect(shots.first()).toContainText("Voiceover · The moon rises.");
  await expect(shots.first()).toContainText("Subtitle · First caption");
  await expect(shots.first()).toContainText("Drifting fog");
  await expect(shots.last()).toContainText("Shake · Glow");
  await expect(shots.last()).toContainText("Shot 2 · Panel 1");
  await expect(shots.last()).toContainText("Subtitle · The traveler turns.");
  await pick("Subtitles").click();
  const times = page.locator(".caption input[type=number]");
  await expect(times.nth(1)).toHaveValue("1.5");
  await expect(times.nth(2)).toHaveValue("1.5");
  await expect(times.nth(3)).toHaveValue("4");
});

test("library actions preserve project media and the chosen layout", async ({
  page,
}) => {
  await page.goto("/");
  await expect(page.getByText("Open template")).toHaveCount(0);
  await page
    .locator(".projectsView input[type=file]")
    .setInputFiles(path.join(process.env.FIXTURES!, "ridge.pdf"));
  await expect(
    page.locator(".step0").getByText("2 panels", { exact: true }),
  ).toBeVisible();
  await page.getByLabel("Project name").fill("Archive check");
  await page.getByRole("link", { name: "Back to projects" }).click();
  const actions = page.getByRole("button", {
    name: "Actions for Archive check",
  });
  await expect(actions).toBeVisible();
  await page.screenshot({ path: test.info().outputPath("library.png") });
  await actions.click();
  await page.getByRole("button", { name: "Rename", exact: true }).click();
  await page
    .getByRole("dialog")
    .getByLabel("Project name")
    .fill("Archive check renamed");
  await page.getByRole("button", { name: "Save changes" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(
    page.getByRole("heading", { name: "Archive check renamed" }),
  ).toBeVisible();
  await page.getByLabel("List view").click();
  await actions.click();
  await page.getByRole("button", { name: "Archive", exact: true }).click();
  await expect(actions).toHaveCount(0);
  await page.getByRole("link", { name: "Archive", exact: true }).click();
  await expect(page.locator(".listView")).toBeVisible();
  await actions.click();
  await page.getByRole("button", { name: "Restore" }).click();
  await expect(actions).toHaveCount(0);
  await page.goto("/");
  await page.getByRole("link", { name: /Archive check/ }).click();
  await expect(
    page.locator(".step0").getByText("2 panels", { exact: true }),
  ).toBeVisible();
});
