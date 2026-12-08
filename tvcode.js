/*
 * LiveMena TV code: a short code typed on the TV unlocks the backend address and key.
 *
 * The public page holds only a sealed blob (config.js → backendSealed). Opening it needs the
 * TV code. The code is stretched with 100,000 rounds of SHA-256 and a random salt, so guessing
 * it from the public file would take decades. The same file runs on the TV (plain ES5/ES2015),
 * in Apps Script (the Sheet menu makes codes) and in Node (tools/seal.js, tests).
 */
var LMTVCode = (function () {
  'use strict';

  var ROUNDS = 100000;
  var VERSION = 2;
  // Easy to type on a TV remote: lower-case letters and digits, without i l o 0 1.
  var ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';
  var CODE_LENGTH = 10;   // about 50 bits

  var K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2
  ];
  var W = new Array(64);

  /** SHA-256 of an array of bytes (0–255). Returns an array of 32 bytes. */
  function sha256(bytes) {
    var len = bytes.length, i, j;
    var total = ((len + 9 + 63) >> 6) << 6;
    var m = new Array(total);
    for (i = 0; i < len; i++) m[i] = bytes[i] & 255;
    m[len] = 0x80;
    for (i = len + 1; i < total; i++) m[i] = 0;
    var bits = len * 8;
    m[total - 4] = (bits >>> 24) & 255; m[total - 3] = (bits >>> 16) & 255;
    m[total - 2] = (bits >>> 8) & 255; m[total - 1] = bits & 255;
    m[total - 5] = Math.floor(len / 0x20000000) & 255;

    var h0 = 0x6a09e667, h1 = 0xbb67ae85, h2 = 0x3c6ef372, h3 = 0xa54ff53a,
        h4 = 0x510e527f, h5 = 0x9b05688c, h6 = 0x1f83d9ab, h7 = 0x5be0cd19;
    for (var off = 0; off < total; off += 64) {
      for (i = 0; i < 16; i++) {
        j = off + i * 4;
        W[i] = (m[j] << 24) | (m[j + 1] << 16) | (m[j + 2] << 8) | m[j + 3];
      }
      for (i = 16; i < 64; i++) {
        var x = W[i - 15], y = W[i - 2];
        var s0 = ((x >>> 7) | (x << 25)) ^ ((x >>> 18) | (x << 14)) ^ (x >>> 3);
        var s1 = ((y >>> 17) | (y << 15)) ^ ((y >>> 19) | (y << 13)) ^ (y >>> 10);
        W[i] = (W[i - 16] + s0 + W[i - 7] + s1) | 0;
      }
      var a = h0, b = h1, c = h2, d = h3, e = h4, f = h5, g = h6, h = h7;
      for (i = 0; i < 64; i++) {
        var S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
        var t1 = (h + S1 + ((e & f) ^ (~e & g)) + K[i] + W[i]) | 0;
        var S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
        var t2 = (S0 + ((a & b) ^ (a & c) ^ (b & c))) | 0;
        h = g; g = f; f = e; e = (d + t1) | 0; d = c; c = b; b = a; a = (t1 + t2) | 0;
      }
      h0 = (h0 + a) | 0; h1 = (h1 + b) | 0; h2 = (h2 + c) | 0; h3 = (h3 + d) | 0;
      h4 = (h4 + e) | 0; h5 = (h5 + f) | 0; h6 = (h6 + g) | 0; h7 = (h7 + h) | 0;
    }
    var out = [], hs = [h0, h1, h2, h3, h4, h5, h6, h7];
    for (i = 0; i < 8; i++) out.push((hs[i] >>> 24) & 255, (hs[i] >>> 16) & 255, (hs[i] >>> 8) & 255, hs[i] & 255);
    return out;
  }

  // ---------- small helpers (ASCII/UTF-8 and base64 without TextEncoder or atob) ----------
  function utf8(s) {
    var b = [], u = unescape(encodeURIComponent(s));
    for (var i = 0; i < u.length; i++) b.push(u.charCodeAt(i));
    return b;
  }
  function fromUtf8(b) {
    var s = '';
    for (var i = 0; i < b.length; i++) s += String.fromCharCode(b[i]);
    return decodeURIComponent(escape(s));
  }
  var B64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  function toB64(b) {
    var s = '', i;
    for (i = 0; i < b.length; i += 3) {
      var n = (b[i] << 16) | ((b[i + 1] || 0) << 8) | (b[i + 2] || 0);
      s += B64.charAt((n >> 18) & 63) + B64.charAt((n >> 12) & 63) +
        (i + 1 < b.length ? B64.charAt((n >> 6) & 63) : '=') + (i + 2 < b.length ? B64.charAt(n & 63) : '=');
    }
    return s;
  }
  function fromB64(s) {
    s = String(s).replace(/[^A-Za-z0-9+\/]/g, '');
    var b = [], buf = 0, bits = 0;
    for (var i = 0; i < s.length; i++) {
      buf = (buf << 6) | B64.indexOf(s.charAt(i)); bits += 6;
      if (bits >= 8) { bits -= 8; b.push((buf >> bits) & 255); }
    }
    return b;
  }

  /** What the person typed → the code: lower case, letters and digits only. */
  function normalize(s) {
    return String(s || '').toLowerCase().replace(/[^a-z0-9]/g, '');
  }

  /** A new TV code from random bytes (at least 2 × CODE_LENGTH of them). */
  function newCode(randomBytes) {
    var code = '';
    for (var i = 0; i < randomBytes.length && code.length < CODE_LENGTH; i++) {
      var r = randomBytes[i] & 255;
      if (r < 248) code += ALPHABET.charAt(r % 31);   // 248 = 8 × 31: no bias
    }
    if (code.length < CODE_LENGTH) throw new Error('not enough random bytes');
    return code;
  }

  function stretch(code, salt) {
    var k = sha256(salt.concat(utf8(normalize(code))));
    for (var i = 1; i < ROUNDS; i++) k = sha256(k);
    return k;
  }

  function xorStream(key, data) {
    var out = [], block = [];
    for (var i = 0; i < data.length; i++) {
      if (i % 32 === 0) block = sha256(key.concat([(i >> 13) & 255, (i >> 5) & 255]));
      out.push(data[i] ^ block[i % 32]);
    }
    return out;
  }

  /** Seals the backend address and key with a TV code. salt: 16 random bytes. */
  function seal(url, backendKey, code, salt) {
    salt = salt.slice(0, 16);
    if (salt.length < 16) throw new Error('need 16 salt bytes');
    var body = xorStream(stretch(code, salt), utf8(JSON.stringify({ u: url, k: backendKey })));
    return toB64([VERSION].concat(salt, body));
  }

  /** Opens a sealed blob with a TV code. Returns { url, key } or null when the code is wrong. */
  function unseal(sealed, code) {
    try {
      var b = fromB64(sealed);
      if (b[0] !== VERSION || b.length < 20 || !normalize(code)) return null;
      var salt = b.slice(1, 17);
      var o = JSON.parse(fromUtf8(xorStream(stretch(code, salt), b.slice(17))));
      if (!o || !/^https:\/\/script\.google\.com\//.test(o.u) || !o.k) return null;
      return { url: o.u, key: o.k };
    } catch (e) { return null; }
  }

  /** Shows a code in two groups so it is easy to read out: "abcde fghjk". */
  function pretty(code) {
    code = normalize(code);
    return code.slice(0, 5) + ' ' + code.slice(5);
  }

  return {
    sha256: sha256, normalize: normalize, newCode: newCode, seal: seal, unseal: unseal,
    pretty: pretty, toB64: toB64, fromB64: fromB64, ROUNDS: ROUNDS, CODE_LENGTH: CODE_LENGTH
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = LMTVCode;
