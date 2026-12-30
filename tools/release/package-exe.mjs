#!/usr/bin/env node
/**
 * One-command Windows installer packager for Blackwater Base Map.
 *
 * Automatically bumps the app version before building (default: patch; pass --minor, --major,
 * or --no-bump), runs `tauri build`, and exports `release/黑水基地-v<version>.exe`.
 *
 * Usage:
 *   pnpm package:exe                  # bump patch (e.g. 1.0.1 -> 1.0.2) & build exe
 *   pnpm package:exe -- --minor       # bump minor (e.g. 1.0.2 -> 1.1.0) & build exe
 *   pnpm package:exe -- --major       # bump major (e.g. 1.1.0 -> 2.0.0) & build exe
 *   pnpm package:exe -- --no-bump     # keep current version & build exe
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync, spawnSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");
const BUMP_SCRIPT = path.join(__dirname, "bump-version.mjs");
const PACK_DOWNLOADS_SCRIPT = path.join(__dirname, "pack-downloads.mjs");
const NSIS_DIR = path.join(ROOT, "apps", "desktop", "src-tauri", "target", "release", "bundle", "nsis");
const RELEASE_DIR = path.join(ROOT, "release");
const WEB_DOWNLOADS_DIR = path.join(ROOT, "apps", "web", "public", "downloads");

function runOrFail(cmd, args, opts = {}) {
  const res = spawnSync(cmd, args, {
    cwd: ROOT,
    stdio: "inherit",
    shell: process.platform === "win32" && cmd.endsWith(".cmd"),
    ...opts,
  });
  if (res.error) throw res.error;
  if (res.status !== 0) {
    process.exit(res.status ?? 1);
  }
}

function readCurrentVersion() {
  return execFileSync(process.execPath, [BUMP_SCRIPT, "--print"], {
    cwd: ROOT,
    encoding: "utf8",
  }).trim();
}

function main() {
  const args = process.argv.slice(2);
  const noBump = args.includes("--no-bump");
  const bumpLevel = args.includes("--major")
    ? "major"
    : args.includes("--minor")
      ? "minor"
      : "patch";

  if (!noBump) {
    runOrFail(process.execPath, [BUMP_SCRIPT, bumpLevel]);
  } else {
    runOrFail(process.execPath, [BUMP_SCRIPT, "--check"]);
  }

  const version = readCurrentVersion();
  console.log(`\n==> Building 黑水基地 v${version} Windows installer...`);

  const env = { ...process.env };
  const cargoBin = path.join(env.USERPROFILE || env.HOME || "", ".cargo", "bin");
  if (cargoBin && fs.existsSync(cargoBin)) {
    env.PATH = `${cargoBin}${path.delimiter}${env.PATH ?? ""}`;
  }

  const pnpmCmd = process.platform === "win32" ? "pnpm.cmd" : "pnpm";
  runOrFail(pnpmCmd, ["--filter", "@blackwater/desktop", "tauri:build"], { env });

  if (!fs.existsSync(NSIS_DIR)) {
    throw new Error(`NSIS output directory not found: ${NSIS_DIR}`);
  }
  const exes = fs
    .readdirSync(NSIS_DIR)
    .filter((f) => f.toLowerCase().endsWith(".exe"))
    .map((f) => ({
      name: f,
      full: path.join(NSIS_DIR, f),
      mtime: fs.statSync(path.join(NSIS_DIR, f)).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime);

  if (exes.length === 0) {
    throw new Error(`No NSIS installer .exe found in ${NSIS_DIR}`);
  }

  fs.mkdirSync(RELEASE_DIR, { recursive: true });
  const targetName = `黑水基地-v${version}.exe`;
  const targetPath = path.join(RELEASE_DIR, targetName);
  fs.copyFileSync(exes[0].full, targetPath);

  // Also sync latest installer into Web public/downloads/ (removing older .exe copies) and refresh latest.json + extension zip
  fs.mkdirSync(WEB_DOWNLOADS_DIR, { recursive: true });
  for (const existing of fs.readdirSync(WEB_DOWNLOADS_DIR)) {
    if (existing.toLowerCase().endsWith(".exe")) {
      fs.unlinkSync(path.join(WEB_DOWNLOADS_DIR, existing));
    }
  }
  const webExePath = path.join(WEB_DOWNLOADS_DIR, targetName);
  fs.copyFileSync(exes[0].full, webExePath);
  runOrFail(process.execPath, [PACK_DOWNLOADS_SCRIPT]);

  const sizeMb = (fs.statSync(targetPath).size / (1024 * 1024)).toFixed(2);
  console.log(`\nPACKAGED OK: ${targetPath} (${sizeMb} MB)`);
  console.log(`WEB PUBLIC SYNCED: ${webExePath}`);
}

main();
