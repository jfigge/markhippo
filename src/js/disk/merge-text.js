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

/**
 * merge-text.js — bring what changed on disk and what changed here together.
 * Markdown is prose: nothing can check that two neighbouring changes make
 * sense side by side, so changes to neighbouring lines are a conflict.
 *
 * Pure JS: no DOM. Runs in Node under `node --test`.
 */

import { mergeLines } from "./merge3.js";

/**
 * @returns {{ ok: true, text } | { ok: false, conflicts: [{ message, lines? }] }}
 *   `lines` are 1-based lines of `mine`.
 */
export const mergeText = (base, mine, disk) => mergeLines(base, mine, disk);
