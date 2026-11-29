#!/usr/bin/env node
import { webcrypto as crypto } from "node:crypto";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";

function b64to(u) {
  return Uint8Array.from(Buffer.from(u, "base64"));
}

async function deriveKey(password, salt, iterations, keyLength) {
  const material = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(password),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt, iterations, hash: "SHA-256" },
    material,
    { name: "AES-GCM", length: keyLength || 256 },
    false,
    ["encrypt", "decrypt"],
  );
}

async function main() {
  const encPath = resolve(process.argv[2] || "public/data/tree.enc.json");
  const treePath = process.argv[3] ? resolve(process.argv[3]) : "";
  const password = process.env.FAMILY_TREE_PASSWORD;
  if (!password) {
    console.error("FAMILY_TREE_PASSWORD is missing.");
    process.exit(1);
  }
  const bundle = JSON.parse(readFileSync(encPath, "utf8"));
  const salt = b64to(bundle.salt);
  const iv = b64to(bundle.iv);
  const ciphertext = b64to(bundle.ciphertext);
  const key = await deriveKey(password, salt, bundle.iterations, bundle.keyLength);
  let plain;
  try {
    const raw = await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, ciphertext);
    plain = JSON.parse(new TextDecoder().decode(raw));
  } catch {
    console.error("Decrypt failed.");
    process.exit(1);
  }
  if (!plain || !plain.tree || !Array.isArray(plain.tree.people)) {
    console.error("Decrypted payload is not a tree bundle.");
    process.exit(1);
  }
  if (treePath) {
    const original = JSON.parse(readFileSync(treePath, "utf8"));
    if (JSON.stringify(original) !== JSON.stringify(plain.tree)) {
      console.error("Decrypted tree does not match the plaintext input.");
      process.exit(1);
    }
  }
  console.log(
    "Roundtrip ok: people=" + plain.tree.people.length +
      " living=" + plain.tree.people.filter((p) => p.living).length,
  );
}

main().catch((err) => {
  console.error("Verify failed:", err && err.message ? err.message : "unknown error");
  process.exit(1);
});
