import "server-only";

// The links in booking emails cancel or reschedule without signing in, so each carries an HMAC of
// the booking and the side it belongs to. Changing either breaks the signature. Web Crypto, so it
// runs the same on Cloudflare Workers and in Node.

export type BookingParty = "student" | "partner";

const encoder = new TextEncoder();
let keyPromise: Promise<CryptoKey> | null = null;

function secret() {
  // A dedicated secret, falling back to the Supabase secret key so local setups work without one.
  const value = process.env.BOOKING_TOKEN_SECRET || process.env.SUPABASE_SECRET_KEY;
  if (!value) throw new Error("Missing environment variable BOOKING_TOKEN_SECRET.");
  return value;
}

function key() {
  keyPromise ??= crypto.subtle.importKey("raw", encoder.encode(`lhr-booking:${secret()}`), { name: "HMAC", hash: "SHA-256" }, false, ["sign", "verify"]);
  return keyPromise;
}

function toBase64Url(bytes: ArrayBuffer) {
  let binary = "";
  for (const byte of new Uint8Array(bytes)) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}

function fromBase64Url(value: string): Uint8Array<ArrayBuffer> | null {
  if (!/^[\w-]+$/.test(value)) return null;
  // A link cut short can leave a length atob rejects; treat it like any other bad token.
  let binary: string;
  try {
    binary = atob(value.replace(/-/g, "+").replace(/_/g, "/"));
  } catch {
    return null;
  }
  const bytes = new Uint8Array(new ArrayBuffer(binary.length));
  for (let i = 0; i < binary.length; i++) bytes[i] = binary.charCodeAt(i);
  return bytes;
}

export async function signBooking(bookingId: string, party: BookingParty) {
  return toBase64Url(await crypto.subtle.sign("HMAC", await key(), encoder.encode(`${bookingId}.${party}`)));
}

export async function verifyBooking(bookingId: string, party: string, token: string): Promise<BookingParty | null> {
  if (party !== "student" && party !== "partner") return null;
  const signature = fromBase64Url(token);
  if (!signature) return null;
  const ok = await crypto.subtle.verify("HMAC", await key(), signature, encoder.encode(`${bookingId}.${party}`));
  return ok ? party : null;
}
