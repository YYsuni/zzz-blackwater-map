#!/usr/bin/env node
/**
 * Packages the Chrome/Edge MV3 browser extension into `apps/web/public/downloads/`
 * and writes unified `latest.json` manifests for both Web and Desktop update checks.
 *
 * Zero external dependencies (uses Node built-in `zlib.deflateRawSync`).
 */

import fs from "node:fs";
import path from "node:path";
import zlib from "node:zlib";
import { fileURLToPath } from "node:url";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(__dirname, "..", "..");

const SITE_BASE_URL = "https://zzz-blackwater.yysuni.com";
const EXT_DIR = path.join(ROOT, "extensions", "blackwater-video-sync");
const WEB_DOWNLOADS_DIR = path.join(ROOT, "apps", "web", "public", "downloads");
const DESKTOP_DOWNLOADS_DIR = path.join(ROOT, "apps", "desktop", "public", "downloads");

// Standard IEEE 802.3 CRC-32 table
const CRC_TABLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let k = 0; k < 8; k++) {
    c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  }
  CRC_TABLE[i] = c >>> 0;
}

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function collectFiles(dir, prefix = "") {
  const out = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const abs = path.join(dir, entry.name);
    const rel = prefix ? `${prefix}/${entry.name}` : entry.name;
    if (entry.isDirectory()) {
      out.push(...collectFiles(abs, rel));
    } else if (entry.isFile()) {
      out.push({ abs, rel });
    }
  }
  return out.sort((a, b) => a.rel.localeCompare(b.rel));
}

function createZipBuffer(entries) {
  const localParts = [];
  const centralParts = [];
  let offset = 0;

  for (const item of entries) {
    const nameBuf = Buffer.from(item.zipPath, "utf8");
    const raw = fs.readFileSync(item.abs);
    const compressed = zlib.deflateRawSync(raw, { level: 9 });
    const useDeflate = compressed.length < raw.length;
    const body = useDeflate ? compressed : raw;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(raw);

    const localHeader = Buffer.alloc(30);
    localHeader.writeUInt32LE(0x04034b50, 0);
    localHeader.writeUInt16LE(20, 4); // version needed
    localHeader.writeUInt16LE(0x0800, 6); // UTF-8 filename flag
    localHeader.writeUInt16LE(method, 8);
    localHeader.writeUInt16LE(0, 10);
    localHeader.writeUInt16LE(0, 12);
    localHeader.writeUInt32LE(crc, 14);
    localHeader.writeUInt32LE(body.length, 18);
    localHeader.writeUInt32LE(raw.length, 22);
    localHeader.writeUInt16LE(nameBuf.length, 26);
    localHeader.writeUInt16LE(0, 28);

    localParts.push(localHeader, nameBuf, body);

    const centralHeader = Buffer.alloc(46);
    centralHeader.writeUInt32LE(0x02014b50, 0);
    centralHeader.writeUInt16LE(20, 4);
    centralHeader.writeUInt16LE(20, 6);
    centralHeader.writeUInt16LE(0x0800, 8);
    centralHeader.writeUInt16LE(method, 10);
    centralHeader.writeUInt16LE(0, 12);
    centralHeader.writeUInt16LE(0, 14);
    centralHeader.writeUInt32LE(crc, 16);
    centralHeader.writeUInt32LE(body.length, 20);
    centralHeader.writeUInt32LE(raw.length, 24);
    centralHeader.writeUInt16LE(nameBuf.length, 28);
    centralHeader.writeUInt16LE(0, 30);
    centralHeader.writeUInt16LE(0, 32);
    centralHeader.writeUInt16LE(0, 34);
    centralHeader.writeUInt16LE(0, 36);
    centralHeader.writeUInt32LE(0, 38);
    centralHeader.writeUInt32LE(offset, 42);

    centralParts.push(centralHeader, nameBuf);
    offset += localHeader.length + nameBuf.length + body.length;
  }

  const centralBuf = Buffer.concat(centralParts);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(centralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return Buffer.concat([...localParts, centralBuf, eocd]);
}

function readJson(absPath) {
  return JSON.parse(fs.readFileSync(absPath, "utf8"));
}

function main() {
  const rootPkg = readJson(path.join(ROOT, "package.json"));
  const extManifest = readJson(path.join(EXT_DIR, "manifest.json"));
  const appVersion = String(rootPkg.version);
  const extVersion = String(extManifest.version);

  fs.mkdirSync(WEB_DOWNLOADS_DIR, { recursive: true });
  fs.mkdirSync(DESKTOP_DOWNLOADS_DIR, { recursive: true });

  // Clean old extension zip archives before writing the current version
  for (const name of fs.readdirSync(WEB_DOWNLOADS_DIR)) {
    if (/^blackwater-video-sync-v.*\.zip$/i.test(name)) {
      fs.unlinkSync(path.join(WEB_DOWNLOADS_DIR, name));
    }
  }

  const extZipName = `blackwater-video-sync-v${extVersion}.zip`;
  const extZipAbs = path.join(WEB_DOWNLOADS_DIR, extZipName);
  const extFiles = collectFiles(EXT_DIR).map((f) => ({
    abs: f.abs,
    zipPath: `blackwater-video-sync/${f.rel}`,
  }));
  const zipBuf = createZipBuffer(extFiles);
  fs.writeFileSync(extZipAbs, zipBuf);

  // Detect packaged Windows exe inside apps/web/public/downloads/ (prefer exact current version, else newest)
  const exeFiles = fs
    .readdirSync(WEB_DOWNLOADS_DIR)
    .filter((f) => f.toLowerCase().endsWith(".exe"))
    .map((f) => ({
      name: f,
      abs: path.join(WEB_DOWNLOADS_DIR, f),
      size: fs.statSync(path.join(WEB_DOWNLOADS_DIR, f)).size,
      mtime: fs.statSync(path.join(WEB_DOWNLOADS_DIR, f)).mtimeMs,
    }))
    .sort((a, b) => b.mtime - a.mtime);

  const expectedExeName = `黑水基地-v${appVersion}.exe`;
  const matchedExe = exeFiles.find((e) => e.name === expectedExeName) ?? exeFiles[0] ?? null;
  const exeFileName = matchedExe ? matchedExe.name : expectedExeName;
  const exeVerMatch = exeFileName.match(/-v(\d+\.\d+\.\d+)\.exe$/i);
  const exeVersion = exeVerMatch ? exeVerMatch[1] : appVersion;

  const manifest = {
    schemaVersion: "1.0.0",
    siteUrl: SITE_BASE_URL,
    updatedAt: new Date().toISOString(),
    desktopExe: {
      version: exeVersion,
      fileName: exeFileName,
      path: `./downloads/${encodeURIComponent(exeFileName)}`,
      url: `${SITE_BASE_URL}/downloads/${encodeURIComponent(exeFileName)}`,
      available: Boolean(matchedExe),
      sizeBytes: matchedExe ? matchedExe.size : null,
    },
    browserExtension: {
      version: extVersion,
      fileName: extZipName,
      path: `./downloads/${encodeURIComponent(extZipName)}`,
      url: `${SITE_BASE_URL}/downloads/${encodeURIComponent(extZipName)}`,
      available: true,
      sizeBytes: zipBuf.length,
    },
  };

  const jsonStr = `${JSON.stringify(manifest, null, 2)}\n`;
  fs.writeFileSync(path.join(WEB_DOWNLOADS_DIR, "latest.json"), jsonStr, "utf8");
  fs.writeFileSync(path.join(DESKTOP_DOWNLOADS_DIR, "latest.json"), jsonStr, "utf8");

  console.log(`Extension zip packed: ${extZipAbs} (${(zipBuf.length / 1024).toFixed(1)} KB)`);
  console.log(
    `Downloads manifest updated: exe v${manifest.desktopExe.version} (${
      manifest.desktopExe.available ? `${(manifest.desktopExe.sizeBytes / 1024 / 1024).toFixed(2)} MB` : "pending package:exe"
    }), extension v${manifest.browserExtension.version}`
  );
}

main();
