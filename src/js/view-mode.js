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
 * view-mode.js — the four layouts of the page, and which one a document
 * opens in.
 *
 *   edit  the editor and the preview side by side (the split pane)
 *   text  the editor alone, the whole width: room to write
 *   view  the preview alone, the whole width: the document as it reads
 *   diff  the editor beside another text it is compared with
 *
 * A read-only document (ViewHippo says so when it opens a file that cannot
 * be written) opens in View, whatever was last chosen. Choosing another is
 * still allowed — to look at the source — but the choice the user made for
 * writable documents is not overwritten by it. No document opens in Diff:
 * there is nothing to compare it with until something is chosen.
 *
 * Pure: no DOM. Runs in Node under `node --test`.
 */

export const VIEW_MODES = Object.freeze(["edit", "text", "view", "diff"]);

export const isViewMode = (x) => VIEW_MODES.includes(x);

/** The layout a document opens in: the saved choice, or View when it is read-only. */
export function resolveMode(saved, { readOnly = false } = {}) {
  if (readOnly) return "view";
  return isViewMode(saved) && saved !== "diff" ? saved : "edit";
}

/** Which panes a layout shows. */
export function panesOf(mode) {
  return { editor: mode !== "view", preview: mode === "edit" || mode === "view", diff: mode === "diff" };
}

/**
 * The layout a key press asks for, or null: Ctrl+Alt+1/2/3/4 (⌘⌥1/2/3/4 on a
 * Mac). By the key's position (`code`), since Alt changes the character a
 * digit key types on a Mac.
 */
export function modeForKey({ code, ctrlKey = false, metaKey = false, altKey = false, shiftKey = false }) {
  if (!altKey || shiftKey || !(ctrlKey || metaKey)) return null;
  return { Digit1: "edit", Digit2: "text", Digit3: "view", Digit4: "diff" }[code] ?? null;
}
