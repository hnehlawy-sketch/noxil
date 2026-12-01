// Portable base64 (standard alphabet). Uses the native TC39 Uint8Array base64 methods when the runtime has them,
// and an exact pure-JS implementation otherwise (Node < 25 and older browsers do not ship them).
const ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
const LOOKUP = new Int8Array(128).fill(-1);
for (let i = 0; i < ALPHABET.length; i += 1) {
  LOOKUP[ALPHABET.charCodeAt(i)] = i;
}

type Base64Native = {
  toBase64?: () => string;
};
type Base64Ctor = {
  fromBase64?: (value: string) => Uint8Array<ArrayBuffer>;
};

export function bytesToBase64(bytes: Uint8Array): string {
  const native = (bytes as Base64Native).toBase64;
  if (typeof native === "function") {
    return native.call(bytes);
  }
  const parts: string[] = [];
  const chunk = 3 * 8192;
  for (let start = 0; start < bytes.length; start += chunk) {
    const end = Math.min(start + chunk, bytes.length);
    let out = "";
    let i = start;
    for (; i + 2 < end; i += 3) {
      const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8) | bytes[i + 2]!;
      out += ALPHABET[n >> 18]! + ALPHABET[(n >> 12) & 63]! + ALPHABET[(n >> 6) & 63]! + ALPHABET[n & 63]!;
    }
    if (end - i === 1) {
      const n = bytes[i]! << 16;
      out += `${ALPHABET[n >> 18]!}${ALPHABET[(n >> 12) & 63]!}==`;
    } else if (end - i === 2) {
      const n = (bytes[i]! << 16) | (bytes[i + 1]! << 8);
      out += `${ALPHABET[n >> 18]!}${ALPHABET[(n >> 12) & 63]!}${ALPHABET[(n >> 6) & 63]!}=`;
    }
    parts.push(out);
  }
  return parts.join("");
}

/** Strict decode: standard alphabet, optional padding, ASCII whitespace ignored, throws on anything malformed. */
export function base64ToBytes(value: string): Uint8Array<ArrayBuffer> {
  const native = (Uint8Array as unknown as Base64Ctor).fromBase64;
  if (typeof native === "function") {
    return native.call(Uint8Array, value);
  }
  const s = value.replace(/[\t\n\f\r ]+/g, "");
  let end = s.length;
  let pad = 0;
  while (end > 0 && s[end - 1] === "=") {
    end -= 1;
    pad += 1;
  }
  const rem = end % 4;
  if (rem === 1 || pad > 2 || (pad > 0 && (end + pad) % 4 !== 0)) {
    throw new SyntaxError("Invalid base64 string");
  }
  const out = new Uint8Array(Math.floor((end * 3) / 4));
  let acc = 0;
  let bits = 0;
  let o = 0;
  for (let i = 0; i < end; i += 1) {
    const code = s.charCodeAt(i);
    const v = code < 128 ? LOOKUP[code]! : -1;
    if (v < 0) {
      throw new SyntaxError("Invalid base64 string");
    }
    acc = (acc << 6) | v;
    bits += 6;
    if (bits >= 8) {
      bits -= 8;
      out[o++] = (acc >> bits) & 0xff;
      acc &= (1 << bits) - 1;
    }
  }
  return out;
}
