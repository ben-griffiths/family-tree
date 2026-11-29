#!/usr/bin/env node
/**
 * Encrypt public tree data for the password-gated site.
 *
 * Reads plaintext JSON from a path that must stay outside git (or gitignored),
 * writes only a ciphertext bundle. The password is taken from
 * FAMILY_TREE_PASSWORD and is never written to disk or printed.
 *
 * Usage:
 *   FAMILY_TREE_PASSWORD=... node scripts/encrypt-public-data.mjs \
 *     --tree path/to/tree.json \
 *     --portraits path/to/manifest.json \
 *     --out public/data/tree.enc.json
 */
import { webcrypto as crypto } from "node:crypto";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, resolve } from "node:path";

const ITERATIONS = 600_000;
const SALT_BYTES = 16;
const IV_BYTES = 12;
const KEY_BITS = 256;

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

async function main() {
  const treePath = resolve(arg("--tree", ""));
  const portraitsPath = arg("--portraits", "") ? resolve(arg("--portraits")) : "";
  const outPath = resolve(arg("--out", "public/data/tree.enc.json"));

  if (!treePath || !existsSync(treePath)) {
    console.error("Need --tree pointing at the plaintext tree.json");
    process.exit(1);
  }

  const tree = JSON.parse(readFileSync(treePath, "utf8"));
  let portraits = { portraits: [] };
  if (portraitsPath && existsSync(portraitsPath)) {
    portraits = JSON.parse(readFileSync(portraitsPath, "utf8"));
  }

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
  );
}

main().catch((err) => {
  console.error("Encryption failed:", err && err.message ? err.message : "unknown error");
  process.exit(1);
});
