#!/usr/bin/env node
/**
 * Unified SemVer version bumper & consistency checker for Blackwater Base Map.
 *
 * Syncs all software/client version files while leaving map data schema/bundle
 * versions (`maps/blackwater/v1.0.0`) untouched.
 *
 * Usage:
 *   node tools/release/bump-version.mjs patch|minor|major [--stage]
 *   node tools/release/bump-version.mjs auto --message "<commit msg>" [--stage]
 *   node tools/release/bump-version.mjs --set <X.Y.Z> [--stage]
 *   node tools/release/bump-version.mjs --check
 *   node tools/release/bump-version.mjs --print
 */

import fs from "node:fs";
import path from "node:path";
import { execFileSync } from "node:child_process";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

const JSON_VERSION_FILES = [
  "package.json",
  "apps/desktop/package.json",
  "apps/web/package.json",
  "packages/map-core/package.json",
  "packages/map-three/package.json",
  "packages/map-ui/package.json",
  "apps/desktop/src-tauri/tauri.conf.json",
  "extensions/blackwater-video-sync/manifest.json",
];

const CARGO_TOML_FILE = "apps/desktop/src-tauri/Cargo.toml";
const BUNDLE_LOADER_FILE = "packages/map-core/src/bundleLoader.ts";

const ALL_MANAGED_FILES = [...JSON_VERSION_FILES, CARGO_TOML_FILE, BUNDLE_LOADER_FILE];

const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)$/;

function parseSemver(v) {
  const m = String(v).trim().match(SEMVER_RE);
  if (!m) {
    throw new Error(`Invalid SemVer string: "${v}" (expected X.Y.Z)`);
  }
  return [Number(m[1]), Number(m[2]), Number(m[3])];
}

function nextSemver(current, level) {
  const [maj, min, pat] = parseSemver(current);
  if (level === "major") return `${maj + 1}.0.0`;
  if (level === "minor") return `${maj}.${min + 1}.0`;
  if (level === "patch") return `${maj}.${min}.${pat + 1}`;
  throw new Error(`Unsupported bump level: "${level}"`);
}

export function inferBumpFromMessage(message) {
  const text = String(message ?? "").trim();
  const firstLine = text.split(/\r?\n/)[0] ?? "";

  if (/\bBREAKING CHANGE\b/i.test(text) || /^[a-z]+(\([^)]*\))?!:/.test(firstLine)) {
    return "major";
  }
  if (/^feat(\([^)]*\))?:/i.test(firstLine)) {
    return "minor";
  }
  return "patch";
}

function readJsonVersion(relPath) {
  const abs = path.join(ROOT, relPath);
  const raw = fs.readFileSync(abs, "utf8");
  const m = raw.match(/"version"\s*:\s*"([^"]+)"/);
  if (!m) throw new Error(`Missing "version" field in ${relPath}`);
  return m[1];
}

function writeJsonVersion(relPath, nextVersion) {
  const abs = path.join(ROOT, relPath);
  const raw = fs.readFileSync(abs, "utf8");
  const updated = raw.replace(/("version"\s*:\s*")([^"]+)(")/, `$1${nextVersion}$3`);
  if (updated === raw && readJsonVersion(relPath) !== nextVersion) {
    throw new Error(`Failed to update "version" in ${relPath}`);
  }
  fs.writeFileSync(abs, updated, "utf8");
}

function readCargoVersion() {
  const abs = path.join(ROOT, CARGO_TOML_FILE);
  const raw = fs.readFileSync(abs, "utf8");
  const m = raw.match(/^version\s*=\s*"([^"]+)"/m);
  if (!m) throw new Error(`Missing package version in ${CARGO_TOML_FILE}`);
  return m[1];
}

function writeCargoVersion(nextVersion) {
  const abs = path.join(ROOT, CARGO_TOML_FILE);
  const raw = fs.readFileSync(abs, "utf8");
  const updated = raw.replace(/^(version\s*=\s*")([^"]+)(")/m, `$1${nextVersion}$3`);
  if (updated === raw && readCargoVersion() !== nextVersion) {
    throw new Error(`Failed to update version in ${CARGO_TOML_FILE}`);
  }
  fs.writeFileSync(abs, updated, "utf8");
}

function readClientVersion() {
  const abs = path.join(ROOT, BUNDLE_LOADER_FILE);
  const raw = fs.readFileSync(abs, "utf8");
  const m = raw.match(/export const CLIENT_VERSION\s*=\s*"([^"]+)"/);
  if (!m) throw new Error(`Missing CLIENT_VERSION in ${BUNDLE_LOADER_FILE}`);
  return m[1];
}

function writeClientVersion(nextVersion) {
  const abs = path.join(ROOT, BUNDLE_LOADER_FILE);
  const raw = fs.readFileSync(abs, "utf8");
  const updated = raw.replace(
    /(export const CLIENT_VERSION\s*=\s*")([^"]+)(")/,
    `$1${nextVersion}$3`
  );
  if (updated === raw && readClientVersion() !== nextVersion) {
    throw new Error(`Failed to update CLIENT_VERSION in ${BUNDLE_LOADER_FILE}`);
  }
  fs.writeFileSync(abs, updated, "utf8");
}

export function getAllVersions() {
  const entries = [];
  for (const rel of JSON_VERSION_FILES) {
    entries.push([rel, readJsonVersion(rel)]);
  }
  entries.push([CARGO_TOML_FILE, readCargoVersion()]);
  entries.push([BUNDLE_LOADER_FILE, readClientVersion()]);
  return entries;
}

export function applyVersion(nextVersion, { stage = false } = {}) {
  parseSemver(nextVersion);
  for (const rel of JSON_VERSION_FILES) {
    writeJsonVersion(rel, nextVersion);
  }
  writeCargoVersion(nextVersion);
  writeClientVersion(nextVersion);

  if (stage) {
    execFileSync("git", ["add", ...ALL_MANAGED_FILES], { cwd: ROOT, stdio: "inherit" });
  }
}

function main() {
  const args = process.argv.slice(2);
  const stage = args.includes("--stage");
  const check = args.includes("--check");
  const printOnly = args.includes("--print");

  const current = readJsonVersion("package.json");

  if (printOnly) {
    process.stdout.write(`${current}\n`);
    return;
  }

  if (check) {
    const all = getAllVersions();
    const mismatched = all.filter(([, ver]) => ver !== current);
    if (mismatched.length > 0) {
      console.error(`Version mismatch detected (root package.json = ${current}):`);
      for (const [rel, ver] of all) {
        console.error(`  ${rel}: ${ver}`);
      }
      process.exit(1);
    }
    console.log(`VERSION CHECK OK: ${current} (${all.length} files in sync)`);
    return;
  }

  let nextVersion = null;
  let bumpLabel = null;

  const setIdx = args.indexOf("--set");
  if (setIdx !== -1) {
    const val = args[setIdx + 1];
    if (!val) throw new Error("--set requires a version like 1.2.0");
    parseSemver(val);
    nextVersion = val;
    bumpLabel = "set";
  } else {
    const mode = args.find((a) => ["patch", "minor", "major", "auto"].includes(a));
    if (!mode) {
      console.error(
        "Usage: node tools/release/bump-version.mjs <patch|minor|major|auto|--set X.Y.Z|--check|--print> [--message <msg>] [--stage]"
      );
      process.exit(1);
    }
    let level = mode;
    if (mode === "auto") {
      const msgIdx = args.indexOf("--message");
      const msgFileIdx = args.indexOf("--message-file");
      let msg = "";
      if (msgIdx !== -1 && args[msgIdx + 1]) {
        msg = args[msgIdx + 1];
      } else if (msgFileIdx !== -1 && args[msgFileIdx + 1]) {
        msg = fs.readFileSync(args[msgFileIdx + 1], "utf8");
      }
      level = inferBumpFromMessage(msg);
    }
    nextVersion = nextSemver(current, level);
    bumpLabel = level;
  }

  applyVersion(nextVersion, { stage });
  console.log(`VERSION BUMP (${bumpLabel}): ${current} -> ${nextVersion} (${ALL_MANAGED_FILES.length} files synced)`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
