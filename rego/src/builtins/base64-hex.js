// L070-base64-hex: base64.encode, .decode, .is_valid, base64url.encode, .encode_no_pad, .decode,
// hex.encode, .decode (UTF-8 bytes in strings). Its row is in DESIGN.md "Leaves".
//
// OPA's eight are Go's encoding/base64 and encoding/hex over the string's UTF-8 bytes.
// base64.encode is RawStdEncoding (no padding); base64.decode accepts padded or unpadded
// (OPA pads before StdEncoding.DecodeString, which also ignores CR/LF). base64.is_valid is
// whether that decode succeeds. base64url.encode is URLEncoding (padded), .encode_no_pad is
// RawURLEncoding, .decode accepts either. Decoded bytes become a string with invalid UTF-8
// replaced by U+FFFD, as Go string conversion + JSON encoding does. Errors are Go's:
// `illegal base64 data at input byte N`, hex `encoding/hex: invalid byte: U+XXXX` /
// `encoding/hex: odd length hex string`, wrapped as eval_builtin_error by builtinError.

import { builtinError, operandOf } from '../core/operands.js';
import { defineBuiltin } from '../core/registry.js';

const STD = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
const URL = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_';
const enc = new TextEncoder();
const dec = new TextDecoder('utf-8', { fatal: false });

function encodeBytes(bytes, alphabet, pad) {
  let out = '';
  for (let i = 0; i < bytes.length; i += 3) {
    const b0 = bytes[i];
    const b1 = i + 1 < bytes.length ? bytes[i + 1] : 0;
    const b2 = i + 2 < bytes.length ? bytes[i + 2] : 0;
    out += alphabet[b0 >> 2] + alphabet[((b0 & 3) << 4) | (b1 >> 4)];
    if (i + 1 < bytes.length) out += alphabet[((b1 & 15) << 2) | (b2 >> 6)];
    else if (pad) out += '=';
    if (i + 2 < bytes.length) out += alphabet[b2 & 63];
    else if (pad) out += '=';
  }
  return out;
}

// Decode Go-style: CR/LF ignored; padding optional here (caller pads semantics);
// returns {bytes} or {errorAt} with Go's input byte index in the original string.
function decodeText(text, alphabet) {
  const vals = new Map([...alphabet].map((c, i) => [c, i]));
  const items = []; // {v, at} ; v=-1 for '='
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (c === '\r' || c === '\n') continue;
    if (c === '=') { items.push({ v: -1, at: i }); continue; }
    if (!vals.has(c)) return { errorAt: i };
    items.push({ v: vals.get(c), at: i });
  }
  // Padding, if present, must be a valid tail: total %4==0, 1 or 2 '=' at end.
  const padStart = items.findIndex((x) => x.v === -1);
  let data = items;
  if (padStart !== -1) {
    const pads = items.length - padStart;
    if (items.slice(padStart).some((x) => x.v !== -1)) return { errorAt: items[padStart].at };
    if (pads > 2 || items.length % 4 !== 0) return { errorAt: items[padStart].at };
    if (pads === 1 && padStart % 4 !== 3) return { errorAt: items[padStart].at };
    if (pads === 2 && padStart % 4 !== 2) return { errorAt: items[padStart].at };
    data = items.slice(0, padStart);
  }
  if (data.length % 4 === 1) {
    return { errorAt: data.length ? data[data.length - 1].at : 0 };
  }
  const bytes = [];
  for (let i = 0; i < data.length; i += 4) {
    const chunk = data.slice(i, i + 4);
    const n = chunk.reduce((acc, x) => (acc << 6) | x.v, 0) << (6 * (4 - chunk.length));
    bytes.push((n >> 16) & 255);
    if (chunk.length > 2) bytes.push((n >> 8) & 255);
    if (chunk.length > 3) bytes.push(n & 255);
  }
  return { bytes: Uint8Array.from(bytes) };
}

function strArg(name, args) {
  return operandOf(name, 1, args[0], 'string');
}

function makeEncode(name, alphabet, pad) {
  return (args) => encodeBytes(enc.encode(strArg(name, args)), alphabet, pad);
}

function makeDecode(name, alphabet) {
  return (args) => {
    const text = strArg(name, args);
    const r = decodeText(text, alphabet);
    if (r.errorAt !== undefined) {
      throw builtinError(name, `illegal base64 data at input byte ${r.errorAt}`);
    }
    return dec.decode(r.bytes);
  };
}

defineBuiltin('base64.encode', { fn: makeEncode('base64.encode', STD, false) });
defineBuiltin('base64.decode', { fn: makeDecode('base64.decode', STD) });
defineBuiltin('base64.is_valid', {
  fn: (args) => decodeText(strArg('base64.is_valid', args), STD).errorAt === undefined,
});
defineBuiltin('base64url.encode', { fn: makeEncode('base64url.encode', URL, true) });
defineBuiltin('base64url.encode_no_pad', { fn: makeEncode('base64url.encode_no_pad', URL, false) });
defineBuiltin('base64url.decode', { fn: makeDecode('base64url.decode', URL) });

defineBuiltin('hex.encode', {
  fn: (args) => [...enc.encode(strArg('hex.encode', args))]
    .map((b) => b.toString(16).padStart(2, '0')).join(''),
});
defineBuiltin('hex.decode', {
  fn: (args) => {
    const text = strArg('hex.decode', args);
    const bytes = [];
    for (let i = 0; i + 1 < text.length; i += 2) {
      for (const c of [text[i], text[i + 1]]) {
        if (!/[0-9a-fA-F]/.test(c)) {
          const code = c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
          throw builtinError('hex.decode', `encoding/hex: invalid byte: U+${code} '${c}'`);
        }
      }
      bytes.push(parseInt(text.slice(i, i + 2), 16));
    }
    if (text.length % 2 === 1) {
      const c = text[text.length - 1];
      if (!/[0-9a-fA-F]/.test(c)) {
        const code = c.codePointAt(0).toString(16).toUpperCase().padStart(4, '0');
        throw builtinError('hex.decode', `encoding/hex: invalid byte: U+${code} '${c}'`);
      }
      throw builtinError('hex.decode', 'encoding/hex: odd length hex string');
    }
    return dec.decode(Uint8Array.from(bytes));
  },
});

// base64UrlDecode(text): the bytes of the base64url `text`, padded or not, or null.
export function base64UrlDecode(text) {
  const r = decodeText(text, URL);
  return r.errorAt === undefined ? r.bytes : null;
}
