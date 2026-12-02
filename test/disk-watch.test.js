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

// Noticing that an open file changed on disk (electron/disk-watch.js).

import { test, describe, beforeEach, afterEach } from "node:test";
import assert from "node:assert/strict";
import fs, { mkdtempSync, renameSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";

const { DiskWatch, GONE_MS } = createRequire(import.meta.url)("../electron/disk-watch.js");

let dir, file, host, watch, told, clock, timers, listeners, broken;

// The real file system, polled by hand; waiting takes no time.
const fakeFs = () => ({
  watchFile: (f, _options, fn) => listeners.push([f, fn]),
  unwatchFile: (f, fn) => {
    assert.ok(fn, "unwatched with its listener, so another document's watch of the file stays");
    listeners = listeners.filter(([a, b]) => a !== f || b !== fn);
  },
  promises: {
    stat: async (f) => {
      if (broken) throw Object.assign(new Error(broken), { code: broken });
      return fs.promises.stat(f);
    },
    readFile: (f) => fs.promises.readFile(f),
  },
});

const make = (extra = {}, waits = {}) => {
  const h = { base: "", getBase: () => h.base, setBase: (t) => (h.base = t), tell: (m) => told.push(m), changed: () => h.changes++, changes: 0, ...extra };
  const w = new DiskWatch(h, {
    fs: fakeFs(),
    sleep: async (ms) => waits.sleep?.(ms),
    later: (fn) => timers.push(fn),
    cancel: () => (timers.length = 0),
    now: () => clock,
  });
  return [h, w];
};

let tick = 0;
// Another program writes; each write has a time of its own, however fast the test.
const put = (text, f = file) => {
  writeFileSync(f, text);
  utimesSync(f, 1_700_000_000, 1_700_000_000 + ++tick);
};
const replace = (text) => {
  put(text, `${file}.new`);
  renameSync(`${file}.new`, file);
};
const last = () => told.at(-1);
const open = async (text) => {
  put(text);
  host.base = text.replace(/\r\n/g, "\n");
  await watch.attach(file, Buffer.from(text));
  told.length = 0;
};

beforeEach(() => {
  dir = mkdtempSync(path.join(tmpdir(), "disk-watch-"));
  file = path.join(dir, "a.md");
  told = [];
  timers = [];
  listeners = [];
  clock = 0;
  broken = null;
  [host, watch] = make();
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

describe("what is found", () => {
  test("written in place, and replaced by a rename", async () => {
    await open("one\n");
    put("two\n");
    await watch.check();
    assert.deepEqual(last(), { rev: last().rev, kind: "changed", base: "one\n", text: "two\n", mergeable: true, readOnly: false, ignored: false });
    const { rev } = last();
    replace("three\n");
    await watch.check();
    assert.equal(last().text, "three\n");
    assert.ok(last().rev > rev);
    assert.equal(told.length, 2);
  });

  test("a touch, another byte-order mark or other line ends are not changes", async () => {
    await open("one\r\ntwo\r\n");
    utimesSync(file, 1, 1);
    await watch.check();
    put("\uFEFFone\ntwo\n");
    await watch.check();
    assert.deepEqual(told, []);
  });

  test("changed back: there is nothing to decide any more", async () => {
    await open("one\n");
    put("two\n");
    await watch.check();
    put("one\n");
    await watch.check();
    assert.equal(last().kind, "clear");
    assert.equal(watch.pending, null);
  });

  test("a change between reading the file and watching it is found", async () => {
    put("two\n");
    await watch.attach(file, "one\n");
    assert.equal(last().kind, "changed");
  });

  test("a file being written is read once it holds still", async () => {
    let writes = Infinity;
    [host, watch] = make({}, { sleep: () => writes++ < 3 && put("part ".repeat(writes)) });
    await open("one\n");
    writes = 0;
    put("p");
    await watch.check();
    assert.deepEqual(told.map((m) => m.text), ["part part part "]);
  });

  test("an empty file is given time to be filled", async () => {
    [host, watch] = make({}, { sleep: (ms) => ms >= 1000 && put("two\n") });
    await open("one\n");
    put("");
    await watch.check();
    assert.deepEqual(told.map((m) => m.text), ["two\n"]);
  });

  test("one really emptied is a change", async () => {
    await open("one\n");
    put("");
    await watch.check();
    assert.deepEqual(told.map((m) => m.text), [""]);
  });

  test("one that is never still is tried again later", async () => {
    let n = 0;
    [host, watch] = make({}, { sleep: () => put(`${n++}`) });
    put("one\n");
    await watch.attach(file, "one\n");
    assert.equal(told.filter((m) => m.kind === "changed").length, 0);
    assert.equal(timers.length, 1);
  });

  test("text that is not UTF-8 is not offered for merging", async () => {
    await open("one\n");
    put(Buffer.from([0x61, 0xff, 0x0a]));
    await watch.check();
    assert.equal(last().mergeable, false);
  });

  test("nor is a change to text the viewer tidied as it opened it", async () => {
    await open("one\n");
    host.base = "One\n";
    put("two\n");
    await watch.check();
    assert.equal(last().mergeable, false);
  });

  test("a file that became read-only says so", async () => {
    let readOnly = false;
    [host, watch] = make({ isReadOnly: async () => readOnly });
    await open("one\n");
    readOnly = true;
    put("two\n");
    await watch.check();
    assert.equal(last().readOnly, true);
  });

  test("another file attached meanwhile is not told of this one", async () => {
    await open("one\n");
    put("two\n");
    const checking = watch.check();
    await Promise.resolve();
    const other = path.join(dir, "b.md");
    put("b\n", other);
    await watch.attach(other, "b\n");
    await checking;
    assert.deepEqual(told.filter((m) => m.kind !== "clear"), []);
    assert.deepEqual(listeners.map(([f]) => f), [other]);
  });
});

describe("a file that goes", () => {
  test("is gone only after a while, and once", async () => {
    await open("one\n");
    rmSync(file);
    await watch.check();
    assert.deepEqual(told, []);
    assert.equal(timers.length, 1);
    clock += GONE_MS;
    await watch.check();
    await watch.check();
    assert.deepEqual(told.map((m) => m.kind), ["gone"]);
  });

  test("replaced meanwhile, it has not gone", async () => {
    await open("one\n");
    rmSync(file);
    await watch.check();
    put("one\n");
    clock += GONE_MS;
    await watch.check();
    assert.deepEqual(told, []);
  });

  test("back as it was clears it; back changed is a change", async () => {
    await open("one\n");
    for (const [text, kind] of [["one\n", "clear"], ["two\n", "changed"]]) {
      rmSync(file);
      await watch.check();
      clock += GONE_MS;
      await watch.check();
      assert.equal(last().kind, "gone");
      put(text);
      await watch.check();
      assert.equal(last().kind, kind);
    }
  });

  test("one that only cannot be read has not gone: nothing is said, and it is tried again", async () => {
    await open("one\n");
    for (const code of ["EIO", "EPERM", "EACCES"]) {
      broken = code;
      clock += GONE_MS;
      await watch.check();
      assert.equal(timers.length, 1, code);
    }
    assert.deepEqual(told, []);
    broken = null;
    put("two\n");
    await watch.check();
    assert.equal(last().text, "two\n");
  });

  test("one that may not be read is tried once more, if access can be had", async () => {
    [host, watch] = make({
      denied: () => {
        broken = null;
        return true;
      },
    });
    await open("one\n");
    put("two\n");
    broken = "EPERM";
    await watch.check();
    assert.equal(last().text, "two\n");
  });

  test("Save puts it back", async () => {
    await open("one\n");
    rmSync(file);
    await watch.check();
    clock += GONE_MS;
    await watch.check();
    assert.equal(await watch.beforeSave(), null);
    assert.equal(await watch.save("mine\n", null, async () => put("mine\n")), true);
    assert.equal(watch.pending, null);
    assert.equal(host.base, "mine\n");
  });
});

describe("what is decided", () => {
  const change = async (text = "two\n") => {
    put(text);
    await watch.check();
    return last().rev;
  };

  test("reload, disk, merge, mine and same move the saved text on to what is on disk", async () => {
    for (const how of ["reload", "disk", "merge", "mine", "same"]) {
      await open("one\n");
      watch.resolve(await change(), how);
      assert.equal(host.base, "two\n", how);
      assert.equal(watch.pending, null);
      told.length = 0;
      await watch.check({ force: true });
      assert.equal(last().kind, "clear", "it is settled, however it is looked at");
    }
  });

  test("ignored: said no more — until Sync, or it changes again", async () => {
    await open("one\n");
    const rev = await change();
    watch.resolve(rev, "ignore");
    assert.equal(host.base, "one\n");
    told.length = 0;
    utimesSync(file, 5, 5);
    await watch.check();
    assert.deepEqual(told, []);
    await watch.check({ force: true });
    assert.ok(last().rev > rev && last().kind === "changed" && !last().ignored);
    watch.resolve(last().rev, "ignore");
    assert.equal((await change("three\n"), last().text), "three\n");
    assert.equal(last().ignored, false);
  });

  test("Sync finds it as it was: cleared", async () => {
    await open("one\n");
    watch.resolve(await change(), "ignore");
    put("one\n");
    await watch.check({ force: true });
    assert.equal(last().kind, "clear");
  });

  test("a page loaded again is told again, ignored or not", async () => {
    await open("one\n");
    watch.resolve(await change(), "ignore");
    watch.resend();
    assert.equal(last().ignored, true);
    assert.equal(last().text, "two\n");
  });

  test("undo brings back the saved text and the question", async () => {
    await open("one\n");
    const rev = await change();
    watch.resolve(rev, "reload");
    watch.resolve(rev, "undo");
    assert.equal(host.base, "one\n");
    assert.ok(last().rev > rev);
    assert.deepEqual([last().kind, last().base, last().text, last().mergeable], ["changed", "one\n", "two\n", true]);
  });

  test("an answer about an older change leaves the newer one, on the new base", async () => {
    await open("one\n");
    const rev = await change();
    await change("three\n");
    watch.resolve(rev, "merge");
    assert.equal(host.base, "two\n");
    assert.deepEqual([last().base, last().text], ["two\n", "three\n"]);
  });

  test("an answer about nothing sent does nothing", async () => {
    await open("one\n");
    await change();
    watch.resolve(99, "reload");
    watch.resolve(1, "nonsense");
    assert.equal(host.base, "one\n");
  });
});

describe("Save", () => {
  test("its own writing is not a change, even found half-done", async () => {
    await open("one\n");
    let checked;
    const saved = watch.save("mine, longer\n", null, async () => {
      put("mine,");
      checked = watch.check();
      await new Promise((r) => setTimeout(r, 5));
      put("mine, longer\n");
    });
    assert.equal(await saved, true);
    await checked;
    assert.deepEqual(told.map((m) => m.kind), ["clear"]);
    assert.equal(host.base, "mine, longer\n");
  });

  test("finds a change nothing has said yet, and does not write over it", async () => {
    await open("one\n");
    put("two\n");
    let wrote = false;
    assert.equal(await watch.save("mine\n", null, async () => (wrote = true)), false);
    assert.equal(wrote, false);
    const change = await watch.beforeSave();
    assert.deepEqual([change.base, change.text, change.mergeable], ["one\n", "two\n", true]);
    assert.equal(await watch.save("mine\n", change.rev, async () => put("mine\n")), true);
  });

  test("an ignored change is still asked about; one kept as mine is not, until the next", async () => {
    await open("one\n");
    put("two\n");
    await watch.check();
    watch.resolve(last().rev, "ignore");
    assert.ok(await watch.beforeSave());
    await watch.check({ force: true });
    watch.resolve(last().rev, "mine");
    assert.equal(await watch.beforeSave(), null);
    put("three\n");
    assert.equal((await watch.beforeSave()).text, "three\n");
  });

  test("merged by Save: the file as it was is the base of what is written", async () => {
    await open("one\n");
    put("two\n");
    const change = await watch.beforeSave();
    watch.merged(change.rev);
    assert.equal(host.base, "two\n");
    assert.equal(await watch.save("both\n", null, async () => put("both\n")), true);
  });

  test("a failed write leaves it unsaved, and goes on watching", async () => {
    await open("one\n");
    await assert.rejects(
      watch.save("mine\n", null, async () => {
        throw new Error("disk full");
      }),
      /disk full/,
    );
    assert.equal(host.base, "one\n");
    put("two\n");
    await watch.check();
    assert.equal(last().kind, "changed");
  });
});

test("two documents on one file each keep their own watch", async () => {
  await open("one\n");
  const [, second] = make();
  await second.attach(file, "one\n");
  second.detach();
  assert.equal(listeners.length, 1);
});
