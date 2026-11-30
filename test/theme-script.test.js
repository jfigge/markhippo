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

// theme-script.test.js — js/theme.js, the classic <head> script: the saved
// mode, and ViewHippo's ?chrome= copied to <html data-viewhippo-chrome>
// before the first frame (hippoherd's features/viewhippo-app-build-brief.md,
// "Host chrome").

import { test, describe } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import vm from "node:vm";

const SOURCE = readFileSync(new URL("../src/js/theme.js", import.meta.url), "utf8");

/** Run theme.js against a stand-in page; returns <html>'s dataset. */
function run({ search = "", mode = null } = {}) {
  const dataset = {};
  const root = { dataset, style: { setProperty() {} } };
  const window = {
    location: { search },
    localStorage: { getItem: (key) => (key === "markhippo.theme" ? mode : null) },
    matchMedia: () => ({ matches: false }),
  };
  vm.runInNewContext(SOURCE, { window, document: { documentElement: root }, URLSearchParams });
  return dataset;
}

describe("host chrome", () => {
  test("on the web there is no parameter, and no attribute", () => {
    assert.equal(run().viewhippoChrome, undefined);
    assert.equal(run({ search: "?x=1" }).viewhippoChrome, undefined);
  });

  test("ViewHippo's tabs and full are copied to the root element", () => {
    assert.equal(run({ search: "?desktop=0.1.0&host=viewhippo&chrome=tabs" }).viewhippoChrome, "tabs");
    assert.equal(run({ search: "?host=viewhippo&chrome=full" }).viewhippoChrome, "full");
  });

  test("anything else is ignored", () => {
    assert.equal(run({ search: "?chrome=none" }).viewhippoChrome, undefined);
  });

  test("the saved mode still applies alongside it", () => {
    assert.deepEqual(run({ search: "?chrome=tabs", mode: "dark" }), { theme: "dark", viewhippoChrome: "tabs" });
  });
});
