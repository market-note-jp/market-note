// The planner uses a separate HTML document: no analytics, Next router or API client.
import { build } from "vite";
import { fileURLToPath } from "node:url";

const directory = (path) => fileURLToPath(new URL(path, import.meta.url));
await build({
  root: directory("../planner/"),
  configFile: false,
  envDir: false,
  base: "./",
  publicDir: false,
  css: { postcss: { plugins: [] } },
  build: {
    outDir: directory("../public/calendar/my/"),
    emptyOutDir: true,
    modulePreload: false,
    target: "es2022",
    sourcemap: false,
  },
});
