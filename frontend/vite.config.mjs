import { fileURLToPath } from "node:url";
export default {
  define: {
    "process.env.NEXT_PUBLIC_DEVICE": JSON.stringify("1"),
    "process.env.NEXT_PUBLIC_API_PORT": JSON.stringify(""),
  },
  resolve: { alias: { "@": fileURLToPath(new URL(".", import.meta.url)) } },
  build: {
    rolldownOptions: {
      onwarn(warning, warn) {
        if (warning.code !== "MODULE_LEVEL_DIRECTIVE") warn(warning);
      },
    },
    outDir: "dist",
    target: "es2022",
  },
};
