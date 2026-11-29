#!/usr/bin/env node
/**
 * Encrypt public tree data for the password-gated site.
 *
 * Reads plaintext JSON from a path that must stay outside git (or gitignored),
 * writes only a ciphertext bundle. The password is taken from
 * FAMILY_TREE_PASSWORD and is never written to disk or printed.
 *
 * Portraits in --portraits-dir are embedded in the same encrypted payload
 * so image files are not published as static assets.
 *
 * Usage:
 *   FAMILY_TREE_PASSWORD=... node scripts/encrypt-public-data.mjs \
 *     --tree path/to/tree.json \
 *     --portraits-dir path/to/portraits \
 *     --out public/data/tree.enc.json
 */
import { webcrypto as crypto } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync, readdirSync } from "node:fs";
import { dirname, resolve, join, extname, basename } from "node:path";

const ITERATIONS = 600_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const KEY_BITS = 256;

const MIME = {
  ".webp": "image/webp",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".png": "image/png",
};

function arg(name, fallback) {
  const idx = process.argv.indexOf(name);
  if (idx >= 0 && process.argv[idx + 1]) return process.argv[idx + 1];
  return fallback;
}

function mustPassword() {
  const password = process.env.FAMILY_TREE_PASSWORD;
  if (!password || !password.trim()) {
    console.error("FAMILY_TREE_PASSWORD is missing or empty.");
    process.exit(1);
  }
  return password;
}

async function deriveKey(password, salt, iterations) {
  const enc = new TextEncoder();
  const material = await crypto.subtle.importKey(
    "raw",
    enc.encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: KEY_BITS },
    false,
    ["encrypt", "decrypt"],
  );
}

function b64(bytes) {
  return Buffer.from(bytes).toString("base64");
}

function loadPortraits(dirPath, manifestPath) {
  const portraits = { ids: [], items: {} };
  let meta = {};
  if (manifestPath && existsSync(manifestPath)) {
    const raw = JSON.parse(readFileSync(manifestPath, "utf8"));
    meta = raw.items || {};
    if (Array.isArray(raw.ids)) {
      // ids are completed after files are read
    }
  }
  if (dirPath && existsSync(dirPath)) {
    const files = readdirSync(dirPath).filter((f) => MIME[extname(f).toLowerCase()]);
    for (const file of files) {
      const id = basename(file, extname(file));
      const ext = extname(file).toLowerCase();
      const buf = readFileSync(join(dirPath, file));
      const extra = meta[id] || {};
      portraits.items[id] = {
        mime: MIME[ext],
        data: buf.toString("base64"),
        kind: extra.kind === "photograph" ? "photograph" : "illustration",
        credit: extra.credit || "",
        alt: extra.alt || "",
      };
      portraits.ids.push(id);
    }
    portraits.ids.sort();
  } else if (manifestPath && existsSync(manifestPath)) {
    const raw = JSON.parse(readFileSync(manifestPath, "utf8"));
    portraits.ids = Array.isArray(raw.ids) ? raw.ids : [];
  }
  return portraits;
}

async function main() {
  const treePath = resolve(arg("--tree", ""));
  const portraitsPath = arg("--portraits", "") ? resolve(arg("--portraits")) : "";
  const portraitsDir = arg("--portraits-dir", "") ? resolve(arg("--portraits-dir")) : "";
  const outPath = resolve(arg("--out", "public/data/tree.enc.json"));

  if (!treePath || !existsSync(treePath)) {
    console.error("Need --tree pointing at the plaintext tree.json");
    process.exit(1);
  }

  const tree = JSON.parse(readFileSync(treePath, "utf8"));
  const portraits = loadPortraits(portraitsDir, portraitsPath);

  const payload = JSON.stringify({ tree, portraits });
  const password = mustPassword();
  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTES));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTES));
  const key = await deriveKey(password, salt, ITERATIONS);
  const ciphertext = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    new TextEncoder().encode(payload),
  );

  const bundle = {
    v: 1,
    kdf: "PBKDF2",
    hash: "SHA-256",
    iterations: ITERATIONS,
    algo: "AES-GCM",
    keyLength: KEY_BITS,
    salt: b64(salt),
    iv: b64(iv),
    ciphertext: b64(new Uint8Array(ciphertext)),
  };

  mkdirSync(dirname(outPath), { recursive: true });
  writeFileSync(outPath, JSON.stringify(bundle) + "\n", "utf8");
  console.log(
    "Wrote ciphertext bundle",
    outPath,
    "bytes=" + Buffer.byteLength(JSON.stringify(bundle)),
    "iterations=" + ITERATIONS,
    "portraits=" + portraits.ids.length,
  );
}

main().catch((err) => {
  console.error("Encryption failed:", err && err.message ? err.message : "unknown error");
  process.exit(1);
});
