import { createHmac, timingSafeEqual } from "crypto";

function secret(): string {
  const s = process.env["SESSION_SECRET"];
  if (!s) throw new Error("SESSION_SECRET not set");
  return s;
}

function hmac(payload: string): string {
  return createHmac("sha256", secret()).update(payload).digest("hex");
}

function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a);
  const bb = Buffer.from(b);
  return ba.length === bb.length && timingSafeEqual(ba, bb);
}

/** Permanent signature bound to an object name (presigned-style capability URL). */
export function signObject(name: string): string {
  return hmac(`object:${name}`);
}

export function verifyObjectSig(name: string, sig: string): boolean {
  return typeof sig === "string" && sig.length > 0 && safeEqual(signObject(name), sig);
}

/** Expiring signature for export downloads. Returns { sig, exp }. */
export function signExport(fileId: string, ttlMs: number): { sig: string; exp: number } {
  const exp = Date.now() + ttlMs;
  return { sig: hmac(`export:${fileId}:${exp}`), exp };
}

export function verifyExportSig(fileId: string, sig: string, exp: number): boolean {
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  return typeof sig === "string" && sig.length > 0 && safeEqual(hmac(`export:${fileId}:${exp}`), sig);
}
