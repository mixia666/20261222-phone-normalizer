// Fastest Phone Normalizer: one pass over the input bytes, answers written
// into a preallocated buffer. No strings per line, no regex, no allocation
// in the loop. The seven steps and the 46-code table are from RULES.txt.
import { readdirSync, readFileSync, writeFileSync } from "node:fs";

const inDir = process.env.MAKEFUN_INPUT_DIR || "/input";
const outDir = process.env.MAKEFUN_OUTPUT_DIR || "/output";
let name = "";
for (const f of readdirSync(inDir)) if (f.endsWith(".in")) { name = f; break; }
const buf = readFileSync(inDir + "/" + name);
const n = buf.length;

// Calling-code tables. Value packs: mask of allowed national lengths
// (bit L set = length L allowed) << 3, first-digit rule << 1
// (0 = not zero, 1 = zero kept, Italy; 2 = 2-9, North America),
// trunk-0 flag in bit 0. T2 holds two-digit codes, -1 where a
// three-digit code may follow (then T3 decides), 0 where no code fits.
const T2 = new Int16Array(100);
const T3 = new Int16Array(1000);
// [code, length mask, trunk] triplets
const C2 = [
  20, 1792, 1, 27, 512, 1, 30, 1024, 0, 31, 512, 1, 32, 768, 1,
  33, 512, 1, 34, 512, 0, 39, 4032, 0, 40, 512, 1, 41, 512, 1,
  44, 1536, 1, 45, 256, 0, 46, 896, 1, 47, 256, 0, 48, 512, 0,
  49, 4032, 1, 51, 768, 1, 52, 1024, 0, 55, 3072, 1, 56, 512, 0,
  60, 1792, 1, 61, 512, 1, 64, 1792, 1, 65, 256, 0, 66, 768, 1,
  81, 1536, 1, 82, 1792, 1, 84, 1536, 1, 86, 3072, 1, 90, 1024, 1,
  91, 1024, 1, 92, 1536, 1, 94, 512, 1,
];
const C3 = [
  212, 512, 1, 234, 1280, 1, 254, 512, 1, 351, 512, 0, 353, 896, 1,
  380, 512, 1, 420, 512, 0, 852, 256, 0, 886, 768, 1, 966, 512, 1,
  971, 768, 1, 972, 768, 1,
];
for (let i = 0; i < C2.length; i += 3)
  T2[C2[i]] = (C2[i + 1] << 3) | (C2[i] === 39 ? 2 : 0) | C2[i + 2];
for (let i = 0; i < C3.length; i += 3) {
  T2[(C3[i] / 10) | 0] = -1;
  T3[C3[i]] = (C3[i + 1] << 3) | C3[i + 2];
}
const INFO1 = (1024 << 3) | 4; // +1: 10 digits, first 2-9, no trunk

// Byte classes: 0 bad, 1 noise, 2 plus, 3 extension tail starts,
// 4 line feed, 10+digit for digits.
const CLS = new Uint8Array(128);
for (let i = 0; i < 10; i++) CLS[48 + i] = 10 + i;
for (const c of [32, 9, 45, 46, 47, 40, 41]) CLS[c] = 1;
CLS[43] = 2;
CLS[35] = 3;
for (let i = 0; i < 26; i++) { CLS[65 + i] = 3; CLS[97 + i] = 3; }
CLS[10] = 4;

const d = new Uint8Array(72); // digits of the current line
let out = Buffer.allocUnsafe(n + 65536);
let o = 0;
let pos = 0;
while (pos < n) {
  if (o + 16 > out.length) { // answers can outgrow a mostly-empty input
    const bigger = Buffer.allocUnsafe(out.length * 2);
    out.copy(bigger, 0, 0, o);
    out = bigger;
  }
  let nd = 0, plus = 0, bad = 0, done = 0;
  let i = pos;
  for (; i < n; i++) {
    const c = buf[i];
    const t = CLS[c];
    if (t > 9) { d[nd++] = t - 10; continue; }
    if (t === 1) continue; // noise: space, tab, - . / ( )
    if (t === 4) { i++; break; } // LF: line done
    if (t === 2) { // +
      if (plus || nd) { bad = 1; break; }
      plus = 1;
      continue;
    }
    if (t === 3) {
      // First letter or #: the tail must be an extension, then it is dropped.
      let e = buf.indexOf(10, i);
      if (e < 0) e = n;
      let le = e;
      if (le > i && buf[le - 1] === 13) le--; // CR of a CR LF ending
      let j = -1;
      if (c === 35 || c === 120 || c === 88) j = i + 1; // # or x
      else if ((c === 101 || c === 69) && i + 2 < le &&
               (buf[i + 1] | 32) === 120 && (buf[i + 2] | 32) === 116) {
        if (i + 8 < le && (buf[i + 3] | 32) === 101 &&
            (buf[i + 4] | 32) === 110 && (buf[i + 5] | 32) === 115 &&
            (buf[i + 6] | 32) === 105 && (buf[i + 7] | 32) === 111 &&
            (buf[i + 8] | 32) === 110) j = i + 9; // extension
        else if (i + 3 < le && buf[i + 3] === 46) j = i + 4; // ext.
        else j = i + 3; // ext
      }
      if (j < 0) bad = 1;
      else {
        while (j < le && (buf[j] === 32 || buf[j] === 9)) j++;
        let cnt = 0;
        while (j < le && buf[j] >= 48 && buf[j] <= 57) { j++; cnt++; }
        if (cnt < 1 || cnt > 6) bad = 1;
        else {
          while (j < le && (buf[j] === 32 || buf[j] === 9)) j++;
          if (j !== le) bad = 1;
        }
      }
      i = e < n ? e + 1 : n;
      done = 1;
      break;
    }
    if (c === 13 && buf[i + 1] === 10) { i += 2; break; } // CR LF ending
    bad = 1;
    break;
  }
  if (bad && !done) {
    const e = buf.indexOf(10, i);
    pos = e < 0 ? n : e + 1;
  } else pos = i;

  // Step 3: the international prefix.
  let start = 0, nanp = 0;
  if (!bad && nd > 0 && !plus) {
    if (d[0] === 0) {
      if (nd > 1 && d[1] === 0) start = 2; // 00
      else if (nd > 2 && d[1] === 1 && d[2] === 1) start = 3; // 011
      else bad = 1; // trunk 0, no country named
    } else if (nd === 10 && d[0] >= 2) nanp = 1;
  }
  if (bad || nd === 0) {
    out[o] = 73; out[o + 1] = 78; out[o + 2] = 86; out[o + 3] = 65;
    out[o + 4] = 76; out[o + 5] = 73; out[o + 6] = 68; out[o + 7] = 10;
    o += 8;
    continue;
  }
  if (nanp) {
    out[o++] = 43; out[o++] = 49;
    for (let k = 0; k < 10; k++) out[o++] = 48 + d[k];
    out[o++] = 10;
    continue;
  }
  // Step 4: the calling code.
  const r = nd - start;
  let info = 0, clen = 0;
  if (r >= 1 && d[start] === 1) { info = INFO1; clen = 1; }
  else if (r >= 2) {
    info = T2[d[start] * 10 + d[start + 1]];
    if (info === -1) {
      if (r >= 3) {
        info = T3[d[start] * 100 + d[start + 1] * 10 + d[start + 2]];
        clen = 3;
      } else info = 0;
    } else clen = 2;
  }
  if (info === 0) {
    out[o] = 73; out[o + 1] = 78; out[o + 2] = 86; out[o + 3] = 65;
    out[o + 4] = 76; out[o + 5] = 73; out[o + 6] = 68; out[o + 7] = 10;
    o += 8;
    continue;
  }
  // Steps 5-6: trunk 0, then length and first digit of the national number.
  let ns = start + clen;
  let nl = nd - ns;
  if ((info & 1) && nl > 0 && d[ns] === 0) { ns++; nl--; }
  const rule = (info >> 1) & 3;
  if (nl > 11 || !((info >> 3) & (1 << nl)) ||
      (rule === 0 ? d[ns] === 0 : rule === 2 ? d[ns] < 2 : false)) {
    out[o] = 73; out[o + 1] = 78; out[o + 2] = 86; out[o + 3] = 65;
    out[o + 4] = 76; out[o + 5] = 73; out[o + 6] = 68; out[o + 7] = 10;
    o += 8;
    continue;
  }
  out[o++] = 43;
  for (let k = start; k < start + clen; k++) out[o++] = 48 + d[k];
  for (let k = ns; k < nd; k++) out[o++] = 48 + d[k];
  out[o++] = 10;
}
writeFileSync(outDir + "/" + name.slice(0, -3) + ".out", out.subarray(0, o));
