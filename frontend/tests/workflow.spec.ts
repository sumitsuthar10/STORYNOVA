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
  await pick(
    process.env.DEVICE_TEST ? "Open Quick Create" : "Continue to pages",
  ).click();
  if (process.env.DEVICE_TEST) await pick("Pages").click();
  const file = page.locator("input[type=file]").first();
  await file.setInputFiles(path.join(process.env.FIXTURES!, "ridge.pdf"));
  await expect(
    page
      .locator(".step0, .quickSync")
      .getByText(/^2 panels( · Silent draft)?$/),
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
  if (!process.env.DEVICE_TEST)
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
    page
      .locator(".step0, .quickSync")
      .getByText(/^2 panels( · Silent draft)?$/),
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
    page
      .locator(".step0, .quickSync")
      .getByText(/^2 panels( · Silent draft)?$/),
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
    page
      .locator(".step0, .quickSync")
      .getByText(/^2 panels( · Silent draft)?$/),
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
  await pick(
    process.env.DEVICE_TEST ? "Open Quick Create" : "Continue to pages",
  ).click();
  if (process.env.DEVICE_TEST) await pick("Pages").click();
  const file = page.locator("input[type=file]").first();
  await file.setInputFiles(path.join(process.env.FIXTURES!, "ridge.pdf"));
  await expect(
    page
      .locator(".step0, .quickSync")
      .getByText(/^2 panels( · Silent draft)?$/),
  ).toBeVisible();
  await pick("Continue to narration").click();
  await file.setInputFiles(path.join(process.env.FIXTURES!, "take.wav"));
  await expect(pick("Play recording")).toBeVisible();
  await pick("Continue to script").click();
  await page.getByLabel("Explanation script").fill("First line.\nSecond line.");
  await pick("Continue to style").click();
  await expect(page.getByText("Panel-by-panel editing")).toHaveCount(0);
  await expect(page.locator(".styles button")).toHaveCount(8);
  await expect(page.getByLabel(/Effect intensity/)).toBeVisible();
  await pick("Script").click();
  const box = page.getByLabel("Explanation script");
  await box.fill("Panel 99\nNarration: Missing panel.");
  await pick("Continue to style").click();
  await expect(pick("Build timeline")).toBeDisabled();
  await pick("Script").click();
  await box.fill(
    'Panel 2 — The return\n00:00–00:01.5\nVoiceover: "The moon rises."\nSubtitle: First caption\nEditing: Slow zoom, drifting fog, heartbeat sound.\n\nPanel 1 — The signal\n00:01.5–00:04\nVoiceover: The traveler turns.\nEditing: Eye glow, camera shake, bass impact.',
  );
  await pick("Continue to style").click();
  await pick("Build timeline").click();
  await pick("Storyboard").click();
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
    page
      .locator(".step0, .quickSync")
      .getByText(/^2 panels( · Silent draft)?$/),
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
    page
      .locator(".step0, .quickSync")
      .getByText(/^2 panels( · Silent draft)?$/),
  ).toBeVisible();
});

test("Quick Create synchronizes six numbered panels and a 24.22 second recording", async ({
  page,
}) => {
  test.skip(!process.env.DEVICE_TEST);
  const pick = (name: string) =>
    page.getByRole("button", { name, exact: true });
  await page.goto("/");
  await page.getByRole("link", { name: "New project" }).click();
  await page.getByPlaceholder("Untitled project").fill("Sync verification");
  await pick("Open Quick Create").click();
  const images = await page.evaluate(() =>
    Array.from({ length: 6 }, (_, i) => {
      const cv = document.createElement("canvas");
      cv.width = 320;
      cv.height = 180;
      const ctx = cv.getContext("2d")!;
      ctx.fillStyle = "hsl(" + i * 50 + " 60% 30%)";
      ctx.fillRect(0, 0, 320, 180);
      ctx.fillStyle = "white";
      ctx.font = "36px sans-serif";
      ctx.fillText(String(i + 1), 150, 90);
      return cv.toDataURL().split(",")[1];
    }),
  );
  const inputs = page.locator("input[type=file]");
  await inputs.nth(0).setInputFiles(
    images.map((img, i) => ({
      name: i + ".png",
      mimeType: "image/png",
      buffer: Buffer.from(img, "base64"),
    })),
  );
  await expect(page.getByText(/6 panels · Silent/)).toBeVisible();
  const n = 2422 * 160,
    buf = Buffer.alloc(44 + 2 * n);
  buf.write("RIFF");
  buf.writeUInt32LE(buf.length - 8, 4);
  buf.write("WAVEfmt ", 8);
  buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20);
  buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(16000, 24);
  buf.writeUInt32LE(32000, 28);
  buf.writeUInt16LE(2, 32);
  buf.writeUInt16LE(16, 34);
  buf.write("data", 36);
  buf.writeUInt32LE(2 * n, 40);
  for (let i = 0; i < n; i++)
    if (i % 64000 < 58000)
      buf.writeInt16LE(Math.round(6000 * Math.sin(i * 0.17)), 44 + i * 2);
  await inputs
    .nth(1)
    .setInputFiles({ name: "timing.wav", mimeType: "audio/wav", buffer: buf });
  await expect(page.getByText(/6 panels · 24.22/)).toBeVisible();
  await page
    .getByLabel("Narration script", { exact: true })
    .fill(
      images
        .map(
          (_, i) =>
            "[Panel " +
            (i + 1) +
            "]\nNarration: Hello दुनिया " +
            (i + 1) +
            ".\nEditing:\n- Slow zoom.\n- Fog.\n- Bass impact.",
        )
        .join("\n"),
    );
  await page.getByLabel("Panel 2 style").selectOption("Action");
  await page.screenshot({ path: test.info().outputPath("quick.png") });
  await expect(page.getByText(/Synced automatically/)).toBeVisible();
  await pick("Open timeline").click();
  await expect(page.locator(".shots>div")).toHaveCount(6);
  await expect(page.locator(".lane button")).toHaveCount(6);
  await expect(page.locator(".screen")).toBeVisible();
  expect(
    (await page.locator(".stageImage").boundingBox())!.width,
  ).toBeGreaterThan(200);
  // Simulate a project saved before panel headers were parsed.
  await page.evaluate(async () => {
    const dbName = (await indexedDB.databases()).find((x) =>
      x.name?.startsWith("storynova-device"),
    )!.name!;
    await new Promise<void>((resolve, reject) => {
      const req = indexedDB.open(dbName);
      req.onerror = () => reject(req.error);
      req.onsuccess = () => {
        const db = req.result;
        const tx = db.transaction("projects", "readwrite");
        const store = tx.objectStore("projects");
        const read = store.get(location.pathname.split("/").pop()!);
        read.onsuccess = () => {
          const project = read.result;
          project.data.clips = Array.from({ length: 53 }, (_, i) => ({
            ...project.data.clips[i % 6],
            id: crypto.randomUUID(),
          }));
          project.data.captions[0].text = "[Panel 1 | 00:00–00:04.00]";
          store.put(project, project.id);
        };
        tx.oncomplete = () => {
          db.close();
          resolve();
        };
        tx.onabort = () => reject(tx.error);
      };
    });
  });
  await page.reload();
  await expect(page.getByText("53 saved shots · 6 panels")).toBeVisible();
  await expect(page.getByLabel("Panel 2 style")).toHaveValue("Action");
  page.once("dialog", (d) => d.accept());
  await pick("Rebuild as 6 shots").click();
  await expect(page.locator(".shots>div")).toHaveCount(6);
  await expect(page.locator(".screen span")).toHaveText("Hello दुनिया 1.");
  await page.getByTitle("Shot 3", { exact: true }).click();
  await expect(page.locator(".screen span")).toHaveText("Hello दुनिया 3.");
  await expect(page.locator(".props small").first()).toContainText(
    "8.00–12.00",
  );
  await page.screenshot({ path: test.info().outputPath("six.png") });
  page.on("dialog", (dialog) => dialog.accept());
  for (const name of ["Sync settings", "Sync selected", "Re-Sync"])
    await expect(pick(name)).toHaveCount(0);
  await pick("Quick Create").click();
  const script = page.getByLabel("Narration script", { exact: true });
  await script.fill(
    (await script.inputValue()).replace("Hello दुनिया 1.", "Updated narration."),
  );
  await pick("Timeline").click();
  await expect(page.locator(".screen span")).toHaveText("Updated narration.");
  await pick("Narration").click();
  await page.getByLabel("Narration pace").selectOption("1.2");
  await pick("Timeline").click();
  await expect(page.getByLabel("Timeline position")).toHaveAttribute(
    "max",
    /^20\.18/,
  );
  await pick("Narration").click();
  await page.getByLabel("Narration pace").selectOption("1");
  await page.getByLabel("Trim start (s)").fill("1");
  await pick("Timeline").click();
  await expect(page.getByLabel("Timeline position")).toHaveAttribute(
    "max",
    /^23\.2/,
  );
  await pick("Narration").click();
  await page.getByLabel("Trim start (s)").fill("0");
  await pick("Timeline").click();
  await pick("Preview").click();
  await expect
    .poll(
      () => page.locator("video").evaluate((v: HTMLVideoElement) => v.duration),
      { timeout: 45000 },
    )
    .toBeCloseTo(24.22, 1);
  await page
    .locator(".tabs")
    .getByRole("button", { name: "Export", exact: true })
    .click();
  await page.getByLabel("Resolution").selectOption("720");
  await pick("Render MP4").click();
  await expect(page.getByText("Latest render", { exact: true })).toBeVisible({
    timeout: 50000,
  });
  const download = page.waitForEvent("download");
  await page.getByText(/video.mp4/).click();
  const probe = JSON.parse(
    execFileSync(
      process.env.DEVICE_FFPROBE!,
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
  for (const stream of probe.streams) {
    console.log(stream.codec_name, stream.duration);
    expect(+stream.duration).toBeCloseTo(24.22, 1);
  }
});
