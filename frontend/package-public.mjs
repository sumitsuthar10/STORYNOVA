import { rolldown } from "rolldown";
import { copyFile, cp, mkdir } from "node:fs/promises";
await mkdir("release", { recursive: true });
const server = await rolldown({ input: "server.mjs", platform: "node" });
await server.write({ file: "release/server.mjs", format: "esm" });
await server.close();
for (const file of [".dockerignore", "Dockerfile", "DEPLOY.md"])
  await copyFile(file, "release/" + file);
await cp("site", "release/site", { recursive: true });
