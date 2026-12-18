import { copyFile, writeFile } from "node:fs/promises";
import { build } from "vite";
const accounts = process.argv.includes("--accounts");
const dir = accounts ? "site" : "dist";
await build({
  build: { outDir: dir },
  define: {
    "process.env.NEXT_PUBLIC_ACCOUNTS": JSON.stringify(accounts ? "1" : "0"),
  },
});
await copyFile(
  "node_modules/pdfjs-dist/build/pdf.worker.min.mjs",
  dir + "/pdf.worker.min.mjs",
);
if (!accounts) await writeFile(dir + "/_redirects", "/* /index.html 200\n");

// Ship notices with the static assets, including the two self-hosted fonts.
const { readFile } = await import("node:fs/promises");
const packages = [
  ...(accounts
    ? [
        "@clerk/backend",
        "@clerk/react",
        "@clerk/shared",
        "@clerk/mosaic",
        "@tanstack/query-core",
        "js-cookie",
        "dequal",
        "glob-to-regexp",
      ]
    : []),
  "react",
  "react-dom",
  "scheduler",
  "zustand",
  "wavesurfer.js",
  "lucide-react",
  "@fontsource-variable/outfit",
  "@fontsource/noto-sans-devanagari",
  "mediabunny",
  "pdfjs-dist",
  "fflate",
  "idb",
  "class-variance-authority",
  "clsx",
  "@radix-ui/react-slot",
  "@radix-ui/react-compose-refs",
  "tailwindcss",
];
const notices = await Promise.all(
  packages.map(async (name) => {
    const dir = "node_modules/" + name;
    const pkg = JSON.parse(await readFile(dir + "/package.json", "utf8"));
    const license = await readFile(
      dir +
        (name === "glob-to-regexp"
          ? "/README.md"
          : ["clsx", "dequal"].includes(name)
            ? "/license"
            : "/LICENSE"),
      "utf8",
    );
    return [
      name + " " + pkg.version,
      "https://registry.npmjs.org/" +
        name +
        "/-/" +
        name.split("/").at(-1) +
        "-" +
        pkg.version +
        ".tgz",
      license,
    ].join("\n");
  }),
);
await writeFile(dir + "/THIRD-PARTY-NOTICES.txt", notices.join("\n\n"));
