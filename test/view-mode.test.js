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

// view-mode.test.js — Edit, Text and View, and which one a document opens in.

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { VIEW_MODES, isViewMode, modeForKey, panesOf, resolveMode } from "../src/js/view-mode.js";

describe("the layouts", () => {
  test("Edit, Text and View, in that order", () => {
    assert.deepEqual([...VIEW_MODES], ["edit", "text", "view"]);
    assert.ok(VIEW_MODES.every(isViewMode));
    for (const x of ["", "Edit", "preview", null, undefined, 1]) assert.equal(isViewMode(x), false);
  });

  test("Edit shows both panes, Text the editor, View the preview", () => {
    assert.deepEqual(panesOf("edit"), { editor: true, preview: true });
    assert.deepEqual(panesOf("text"), { editor: true, preview: false });
    assert.deepEqual(panesOf("view"), { editor: false, preview: true });
  });
});

describe("the layout a document opens in", () => {
  test("the one last chosen", () => {
    for (const mode of VIEW_MODES) assert.equal(resolveMode(mode), mode);
  });

  test("Edit when nothing (or nonsense) was saved", () => {
    for (const saved of [undefined, null, "", "split", 3]) assert.equal(resolveMode(saved), "edit");
  });

  test("View when the document is read-only, whatever was chosen", () => {
    for (const saved of [...VIEW_MODES, undefined]) assert.equal(resolveMode(saved, { readOnly: true }), "view");
    assert.equal(resolveMode("text", { readOnly: false }), "text");
  });
});

describe("the shortcuts", () => {
  test("Ctrl+Alt+1/2/3, or ⌘⌥1/2/3", () => {
    assert.equal(modeForKey({ code: "Digit1", ctrlKey: true, altKey: true }), "edit");
    assert.equal(modeForKey({ code: "Digit2", metaKey: true, altKey: true }), "text");
    assert.equal(modeForKey({ code: "Digit3", ctrlKey: true, altKey: true }), "view");
  });

  test("not without both modifiers, not with Shift, not other keys", () => {
    assert.equal(modeForKey({ code: "Digit1", ctrlKey: true }), null);
    assert.equal(modeForKey({ code: "Digit1", altKey: true }), null);
    assert.equal(modeForKey({ code: "Digit1", ctrlKey: true, altKey: true, shiftKey: true }), null);
    assert.equal(modeForKey({ code: "Digit4", ctrlKey: true, altKey: true }), null);
    assert.equal(modeForKey({ code: "KeyE", metaKey: true, altKey: true }), null);
  });
});
