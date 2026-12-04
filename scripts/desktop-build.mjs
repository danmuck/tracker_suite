// Builds the desktop app's server, and with --package the app itself (macOS only).
//   node scripts/desktop-build.mjs            the standalone server in .next-desktop/standalone
//   node scripts/desktop-build.mjs --package  also build/desktop/Tracker Suite-darwin-<arch>/Tracker Suite.app
import { spawnSync } from "node:child_process";
import fs from "node:fs";
import path from "node:path";

const root = path.join(import.meta.dirname, "..");
const dist = path.join(root, ".next-desktop");
const standalone = path.join(dist, "standalone");

const built = spawnSync("npx", ["next", "build"], {
  cwd: root,
  stdio: "inherit",
  env: { ...process.env, NEXT_DESKTOP: "1", NEXT_DIST_DIR: ".next-desktop" },
});
if (built.status !== 0) process.exit(built.status ?? 1);

// The standalone server serves these itself, but the build leaves them out of its folder
fs.cpSync(path.join(dist, "static"), path.join(standalone, ".next-desktop", "static"), { recursive: true });
if (fs.existsSync(path.join(root, "public"))) {
  fs.cpSync(path.join(root, "public"), path.join(standalone, "public"), { recursive: true });
}
// Settings come from the app's own config file, never from this checkout's env files
for (const name of fs.readdirSync(standalone)) {
  if (name.startsWith(".env")) fs.rmSync(path.join(standalone, name));
}
console.log(`Server built: ${path.relative(root, standalone)}`);

if (process.argv.includes("--package")) {
  if (process.platform !== "darwin") {
    console.error("The desktop app is packaged on macOS only.");
    process.exit(1);
  }
  const { packager } = await import("@electron/packager");
  const electron = JSON.parse(fs.readFileSync(path.join(root, "node_modules/electron/package.json"), "utf8"));
  const [appPath] = await packager({
    dir: path.join(root, "desktop"),
    name: "Tracker Suite",
    appBundleId: "dev.danmuck.tracker-suite",
    platform: "darwin",
    arch: process.arch,
    electronVersion: electron.version,
    out: path.join(root, "build", "desktop"),
    overwrite: true,
    // desktop/ has no dependencies of its own; the server and its node_modules ride along whole
    prune: false,
    extraResource: [standalone],
  });
  console.log(`App built: ${path.relative(root, appPath)}`);
}
