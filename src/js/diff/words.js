/*
 * Copyright 2026 Jason Figge
 *
 * This file is part of MarkHippo.
 *
 * MarkHippo is free software: you can redistribute it and/or modify it under
 * the terms of the GNU General Public License as published by the Free
 * Software Foundation, either version 3 of the License, or (at your option)
 * any later version.
 *
 * MarkHippo is distributed in the hope that it will be useful, but WITHOUT
 * ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
 * FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
 * more details.
 *
 * You should have received a copy of the GNU General Public License along
 * with MarkHippo. If not, see <https://www.gnu.org/licenses/>.
 */

/*
 * words.js — what differs between two markdown texts: which lines, and in
 * the lines that changed, which words.
 *
 * Lines are matched first (disk/merge3.js); a run of lines that changed into
 * another run is then matched word by word, so a paragraph with one word
 * changed shows that word. Runs too unlike for that are marked whole.
 *
 * Pure: no DOM. Runs in Node under `node --test`.
 */

import { diffSequences } from "../disk/merge3.js";

// A run whose words are further apart than this has nothing in common worth
// pointing out.
const MAX_WORD_EDITS = 400;

const TOKEN = /\s+|[\p{L}\p{N}_]+|[^\s\p{L}\p{N}_]/gu;

// Where each line starts, with one more for the end of the text.
function lineStarts(text) {
  const starts = [0];
  for (let i = text.indexOf("\n"); i !== -1; i = text.indexOf("\n", i + 1)) starts.push(i + 1);
  starts.push(text.length + 1);
  return starts;
}

// The changed words of two runs of text, as [from, to] ranges in each; null
// when they have too little in common.
function wordRanges(left, right) {
  const a = left.match(TOKEN) ?? [];
  const b = right.match(TOKEN) ?? [];
  // A space is a line break is a space: a paragraph wrapped again has the same words.
  const words = (tokens) => tokens.map((t) => (t.trim() === "" ? " " : t));
  const hunks = diffSequences(words(a), words(b), MAX_WORD_EDITS);
  if (!hunks) return null;
  const changed = hunks.reduce((n, h) => n + (h.a1 - h.a0) + (h.b1 - h.b0), 0);
  if (changed > 0.8 * (a.length + b.length)) return null;
  const ranges = (tokens, from, to) => {
    const at = [0];
    for (const token of tokens) at.push(at[at.length - 1] + token.length);
    return hunks.filter((h) => h[to] > h[from]).map((h) => [at[h[from]], at[h[to]]]);
  };
  return { left: ranges(a, "a0", "a1"), right: ranges(b, "b0", "b1") };
}

// Compare two texts.
//   changes   [{ kind: "changed" | "missing" | "added", left: [from, to), right: [from, to) }],
//             0-based lines; "missing" is on the left only, "added" on the right only
//   left, right   the changed words of each, as [from, to, className] segments
//             (highlight/lines.js), in order
export function compareTexts(left, right) {
  const a = left.split("\n");
  const b = right.split("\n");
  const hunks = left === right ? [] : (diffSequences(a, b) ?? [{ a0: 0, a1: a.length, b0: 0, b1: b.length }]);
  const startsA = lineStarts(left);
  const startsB = lineStarts(right);
  const out = { changes: [], left: [], right: [] };
  for (const { a0, a1, b0, b1 } of hunks) {
    const kind = a0 === a1 ? "added" : b0 === b1 ? "missing" : "changed";
    out.changes.push({ kind, left: [a0, a1], right: [b0, b1] });
    if (kind !== "changed") continue;
    const words = wordRanges(a.slice(a0, a1).join("\n"), b.slice(b0, b1).join("\n"));
    if (!words) continue;
    for (const [from, to] of words.left) out.left.push([startsA[a0] + from, startsA[a0] + to, "mh-dw"]);
    for (const [from, to] of words.right) out.right.push([startsB[b0] + from, startsB[b0] + to, "mh-dw"]);
  }
  return out;
}

// Lines that are the same on both sides, as [left, right] pairs of 0-based
// lines, for keeping two panes level: where each unchanged run starts and
// ends, and every `step` lines in between.
export function matchedLines(changes, leftLines, rightLines, step = 20) {
  const pairs = [];
  let l = 0;
  let r = 0;
  const run = (until) => {
    for (let k = 0; l + k < until; k += step) pairs.push([l + k, r + k]);
    if (until - l > 1 && (until - l - 1) % step !== 0) pairs.push([until - 1, r + until - 1 - l]);
  };
  for (const change of changes) {
    run(change.left[0]);
    l = change.left[1];
    r = change.right[1];
  }
  run(Math.min(leftLines, l + rightLines - r));
  return pairs;
}
