import { readdirSync, readFileSync, writeFileSync } from 'node:fs';

// The input is valid UTF-8 and every pattern names only ASCII characters, so
// the text is handled as latin1: one char per byte, bytes >= 128 are never
// word characters (as non-ASCII is not under JS \b without the u flag), and
// the latin1 round trip preserves every untouched byte exactly. This also
// keeps the string one-byte in V8 instead of two-byte UTF-16.

// Character class tables indexed by byte value.
const KEYC = new Uint8Array(256); // [A-Za-z0-9_-]
const LOCAL = new Uint8Array(256); // [A-Za-z0-9._%+-]
const DOMAIN = new Uint8Array(256); // [A-Za-z0-9.-]
const ALPHA = new Uint8Array(256); // [A-Za-z]
for (let c = 0; c < 256; c++) {
  const al = (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
  const dg = c >= 48 && c <= 57;
  ALPHA[c] = al ? 1 : 0;
  KEYC[c] = al || dg || c === 95 || c === 45 ? 1 : 0;
  LOCAL[c] = al || dg || c === 46 || c === 95 || c === 37 || c === 43 || c === 45 ? 1 : 0;
  DOMAIN[c] = al || dg || c === 46 || c === 45 ? 1 : 0;
}

// Pass 1, equivalent to s.replace(/(sk|pk|mfk)_[A-Za-z0-9_-]{12,}/g, '[KEY]').
// Every prefix ends in "k_", so indexOf jumps between candidates. Candidates
// are visited in match-start order (k_ occurrences are at least 2 apart, and
// a match start is 1 or 2 before its k_), a successful match takes the whole
// maximal key-char run after the underscore, and scanning resumes after it,
// exactly like the greedy global regex.
function redactKeys(s: string): string {
  let out = '';
  let last = 0;
  let pos = 0;
  let found = false;
  const n = s.length;
  for (;;) {
    const k = s.indexOf('k_', pos);
    if (k < 0) break;
    let start = -1;
    const prev = k > 0 ? s.charCodeAt(k - 1) : 0;
    if (prev === 115 || prev === 112) start = k - 1; // sk_ or pk_
    else if (prev === 102 && k > 1 && s.charCodeAt(k - 2) === 109) start = k - 2; // mfk_
    if (start >= last) {
      let e = k + 2;
      while (e < n && KEYC[s.charCodeAt(e)]) e++;
      if (e - k >= 14) { // at least 12 key chars after the underscore
        out += s.slice(last, start) + '[KEY]';
        last = e;
        pos = e;
        found = true;
        continue;
      }
    }
    pos = k + 1;
  }
  return found ? out + s.slice(last) : s;
}

// Pass 2, equivalent to
// s.replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[EMAIL]').
// For each '@' (found by indexOf, which is what makes this far faster than
// the regex, whose broad first class is tried at nearly every position):
// the local part is the maximal local-class run ending at the '@', bounded
// below by the resume point, and the domain part is the maximal domain-class
// run after it. The regex's greedy domain class backtracks to the largest
// dot position that still has at least two letters after it (with at least
// one domain char before that dot), and the match ends at the end of that
// letter run. A failed '@' cannot be part of any match, and no match can
// cross it, so scanning continues right after it.
function redactEmails(s: string): string {
  let out = '';
  let last = 0;
  let pos = 0;
  let found = false;
  const n = s.length;
  for (;;) {
    const at = s.indexOf('@', pos);
    if (at < 0) break;
    let ls = at;
    while (ls > last && LOCAL[s.charCodeAt(ls - 1)]) ls--;
    let end = 0;
    if (ls < at) {
      let de = at + 1;
      while (de < n && DOMAIN[s.charCodeAt(de)]) de++;
      for (let p = de - 1; p >= at + 2; p--) {
        if (s.charCodeAt(p) === 46) { // '.'
          let le = p + 1;
          while (le < n && ALPHA[s.charCodeAt(le)]) le++;
          if (le - p >= 3) { end = le; break; }
        }
      }
    }
    if (end) {
      out += s.slice(last, ls) + '[EMAIL]';
      last = end;
      pos = end;
      found = true;
    } else {
      pos = at + 1;
    }
  }
  return found ? out + s.slice(last) : s;
}

// Pass 3, the card pattern itself, unrolled: \d\d\d\d measures faster than
// \d{4} and than (?:\d{4}[- ]?){3}\d{4} in V8, and it is the same pattern.
const CARD = /\b\d\d\d\d[- ]?\d\d\d\d[- ]?\d\d\d\d[- ]?\d\d\d\d\b/g;

const inDir = process.env.MAKEFUN_INPUT_DIR || '/input';
const outDir = process.env.MAKEFUN_OUTPUT_DIR || '/output';
const name = readdirSync(inDir)[0];
const text = readFileSync(inDir + '/' + name).toString('latin1');
const done = redactEmails(redactKeys(text)).replace(CARD, '[CARD]');
writeFileSync(outDir + '/' + name.replace(/\.in$/, '.out'), done, 'latin1');
