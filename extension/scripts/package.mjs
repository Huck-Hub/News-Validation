import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";

const rootDir = path.resolve(import.meta.dirname, "..");
const distDir = path.join(rootDir, "dist");
const chromiumDir = path.join(rootDir, "dist-chromium");
const firefoxDir = path.join(rootDir, "dist-firefox");
const releasesDir = path.join(rootDir, "releases");

if (!fs.existsSync(distDir)) {
  throw new Error("dist/ does not exist. Run `npm run build` first.");
}

const copyDir = (src, dest) => {
  fs.rmSync(dest, { recursive: true, force: true });
  fs.cpSync(src, dest, { recursive: true });
};

const baseManifest = JSON.parse(
  fs.readFileSync(path.join(distDir, "manifest.json"), "utf8"),
);

// 1. Chromium build (Chrome, Edge, Brave, Opera, Vivaldi, Arc)
copyDir(distDir, chromiumDir);
const chromiumManifest = { ...baseManifest };
delete chromiumManifest.browser_specific_settings;
fs.writeFileSync(
  path.join(chromiumDir, "manifest.json"),
  JSON.stringify(chromiumManifest, null, 2) + "\n",
);

// 2. Firefox build (Gecko MV3)
copyDir(distDir, firefoxDir);
const firefoxManifest = {
  ...baseManifest,
  browser_specific_settings: {
    gecko: {
      id: "news-validator@huck-hub.github.io",
      strict_min_version: "109.0",
      data_collection_permissions: {
        required: ["none"],
      },
    },
  },
};
fs.writeFileSync(
  path.join(firefoxDir, "manifest.json"),
  JSON.stringify(firefoxManifest, null, 2) + "\n",
);

// 3. Create installable/uploadable archives using Python zipfile (works cross-platform without zip binary)
fs.mkdirSync(releasesDir, { recursive: true });

const makeArchive = (sourceDir, outFile) => {
  fs.rmSync(outFile, { force: true });
  execFileSync(
    "python3",
    [
      "-c",
      `
import os, sys, zipfile
src, out = sys.argv[1], sys.argv[2]
with zipfile.ZipFile(out, "w", zipfile.ZIP_DEFLATED) as zf:
    for root, _, files in os.walk(src):
        for f in sorted(files):
            full = os.path.join(root, f)
            zf.write(full, os.path.relpath(full, src))
`,
      sourceDir,
      outFile,
    ],
    { stdio: "inherit" },
  );
};

const chromeZip = path.join(releasesDir, "news-validator-chromium.zip");
const firefoxXpi = path.join(releasesDir, "news-validator-firefox.xpi");

makeArchive(chromiumDir, chromeZip);
makeArchive(firefoxDir, firefoxXpi);

console.log("Packaged cross-browser extensions:");
console.log("  Chromium (Chrome/Edge/Brave/Opera):", chromeZip);
console.log("  Firefox:", firefoxXpi);
