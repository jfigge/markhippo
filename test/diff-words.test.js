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

// What differs between two markdown texts (diff/words.js): lines, words, and
// the lines that keep the Diff layout's panes level.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { compareTexts, matchedLines } from "../src/js/diff/words.js";

const marked = (text, segments) => segments.map(([from, to]) => text.slice(from, to));

describe("compareTexts", () => {
  test("the same text has no changes", () => {
    assert.deepEqual(compareTexts("a\nb", "a\nb"), { changes: [], left: [], right: [] });
  });

  test("a changed word in a paragraph is that word", () => {
    const left = "# Title\n\nSome old words, café here.\n";
    const right = "# Title\n\nSome new words, café here.\n";
    const found = compareTexts(left, right);
    assert.deepEqual(found.changes, [{ kind: "changed", left: [2, 3], right: [2, 3] }]);
    assert.deepEqual(marked(left, found.left), ["old"]);
    assert.deepEqual(marked(right, found.right), ["new"]);
  });

  test("added and missing lines are whole changes, with no words marked", () => {
    const found = compareTexts("a\nb\nc\n", "a\nc\nd\n");
    assert.deepEqual(found.changes, [
      { kind: "missing", left: [1, 2], right: [1, 1] },
      { kind: "added", left: [3, 3], right: [2, 3] },
    ]);
    assert.deepEqual([found.left, found.right], [[], []]);
  });

  test("a paragraph wrapped again differs in its line breaks, not its words", () => {
    const left = "one two three four\nfive six\n";
    const right = "one two three\nfour five six\n";
    const found = compareTexts(left, right);
    assert.deepEqual(marked(left, found.left).join("").trim(), "");
    assert.deepEqual(marked(right, found.right).join("").trim(), "");
  });

  test("two runs with nothing in common are not marked word by word", () => {
    const found = compareTexts("alpha beta gamma\n", "x-y-z!\n");
    assert.equal(found.changes.length, 1);
    assert.deepEqual([found.left, found.right], [[], []]);
  });

  test("marks are in order and inside the text, whatever the texts", () => {
    let seed = 5;
    const pick = (n) => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return Math.floor((seed / 4294967296) * n);
    };
    const text = () => Array.from({ length: pick(30) }, () => ["a", "b ", "word", "\n", "é", "*"][pick(6)]).join("");
    for (let k = 0; k < 2000; k++) {
      const [left, right] = [text(), text()];
      const found = compareTexts(left, right);
      for (const [side, t] of [["left", left], ["right", right]]) {
        let at = 0;
        for (const [from, to] of found[side]) {
          assert.ok(at <= from && from < to && to <= t.length, JSON.stringify([left, right]));
          at = to;
        }
      }
    }
  });
});

describe("matchedLines", () => {
  test("pairs lines that are the same on both sides, in order", () => {
    const left = "a\nb\nc\nd\ne".split("\n");
    const right = "a\nX\nY\nc\nd\ne\nf".split("\n");
    const { changes } = compareTexts(left.join("\n"), right.join("\n"));
    const pairs = matchedLines(changes, left.length, right.length, 2);
    assert.ok(pairs.length > 2);
    for (const [l, r] of pairs) assert.equal(left[l], right[r]);
    for (let k = 1; k < pairs.length; k++) assert.ok(pairs[k][0] > pairs[k - 1][0] && pairs[k][1] > pairs[k - 1][1]);
  });
});
