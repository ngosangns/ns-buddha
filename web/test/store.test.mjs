import { test } from "node:test";
import assert from "node:assert/strict";
import { installStorage, installScroll, fakeNode, fakeRoot } from "./dom-fakes.mjs";
import { loadTs } from "./load-ts.mjs";

installStorage();
const S = await loadTs(new URL("../src/store.ts", import.meta.url).pathname, "store");

const SETTINGS = "tvk-settings";
const PROGRESS = "tvk-progress";
const MARKS = "tvk-bookmarks";

function reset(entries = {}) {
  const storage = installStorage(entries);
  return storage;
}

test("settings: defaults, validation, clamping boundaries and round trip", () => {
  reset();
  assert.deepEqual(S.loadSettings(), { theme: "paper", fontSize: 1.15 });
  for (const [raw, want] of [
    ["{", { theme: "paper", fontSize: 1.15 }],
    ["null", { theme: "paper", fontSize: 1.15 }],
    ['{"theme":"sepia","fontSize":0.9}', { theme: "sepia", fontSize: 0.9 }],
    ['{"theme":"night","fontSize":1.8}', { theme: "night", fontSize: 1.8 }],
    ['{"theme":"paper","fontSize":0.899}', { theme: "paper", fontSize: 1.15 }],
    ['{"theme":"paper","fontSize":1.801}', { theme: "paper", fontSize: 1.15 }],
    ['{"theme":"dark","fontSize":"1.2"}', { theme: "paper", fontSize: 1.15 }],
    ['{"theme":"night"}', { theme: "night", fontSize: 1.15 }],
    ['{"fontSize":0.9}', { theme: "paper", fontSize: 0.9 }],
  ]) {
    reset({ [SETTINGS]: raw });
    assert.deepEqual(S.loadSettings(), want, raw);
  }
  const storage = reset();
  S.saveSettings({ theme: "sepia", fontSize: 1.3 });
  assert.deepEqual(JSON.parse(storage.getItem(SETTINGS)), { theme: "sepia", fontSize: 1.3 });
  assert.deepEqual(S.loadSettings(), { theme: "sepia", fontSize: 1.3 });
});

test("progress store: empty, corrupt and legacy array migration", () => {
  const checkEmpty = (label) => {
    const store = S.loadProgressStore();
    assert.equal(store.last, undefined, label);
    assert.deepEqual(store.places, {}, label);
  };
  reset();
  checkEmpty("empty");
  for (const raw of ["{", "null", "[]", "42", '"x"', '{"places":null}', '{"places":[]}', '{"places":"x"}']) {
    reset({ [PROGRESS]: raw });
    checkEmpty(raw);
  }

  // The first progress format was an array, newest first. One damaged row
  // must not throw away the other rows.
  const storage = reset({
    [PROGRESS]: JSON.stringify([
      null,
      { route: "", title: "no route" },
      { route: "new/dn/1", title: "Kinh Một", para: 3.9, ratio: 0.5, pn: "12", snippet: "snippet", at: 100, scroll: 250 },
      { route: "new/dn/2", para: "oops", ratio: 9, at: 7 },
      { route: "new/dn/3", scrollPx: 99 },
      42,
    ]),
  });
  const migrated = S.loadProgressStore();
  assert.equal(migrated.last, "new/dn/1");
  assert.deepEqual(Object.keys(migrated.places), ["new/dn/1", "new/dn/2", "new/dn/3"]);
  assert.deepEqual(migrated.places["new/dn/1"], {
    route: "new/dn/1",
    title: "Kinh Một",
    para: 3,
    ratio: 0.5,
    pn: "12",
    snippet: "snippet",
    at: 100,
    scrollPx: 250,
  });
  assert.equal(migrated.places["new/dn/2"].title, "new/dn/2");
  assert.equal(migrated.places["new/dn/2"].para, 0);
  assert.equal(migrated.places["new/dn/2"].ratio, 1);
  assert.equal(migrated.places["new/dn/2"].at, 7);
  assert.equal(migrated.places["new/dn/2"].pn, undefined);
  assert.equal(migrated.places["new/dn/3"].scrollPx, 99);
  // Migration is written back in the new shape.
  const stored = JSON.parse(storage.getItem(PROGRESS));
  assert.equal(stored.last, "new/dn/1");
  assert.equal(stored.places["new/dn/1"].para, 3);
  assert.deepEqual(S.loadProgressStore(), migrated);
});

test("progress store: object shape validation, normalisation and last", () => {
  reset({
    [PROGRESS]: JSON.stringify({
      last: "new/a",
      places: {
        "new/a": { route: "new/a", title: "A", para: -2, ratio: -1, at: 10, scroll: 5 },
        "new/b": { route: "other/b", para: "2", ratio: "bad", at: "x", scrollPx: 8 },
        "new/c": null,
        "new/d": "bad",
        "new/e": [],
      },
    }),
  });
  const store = S.loadProgressStore();
  assert.equal(store.last, "new/a");
  assert.deepEqual(Object.keys(store.places), ["new/a", "other/b"]);
  assert.equal(store.places["new/a"].para, 0);
  assert.equal(store.places["new/a"].ratio, 0);
  assert.equal(store.places["new/a"].scrollPx, 5);
  assert.equal(store.places["other/b"].para, 2);
  assert.equal(store.places["other/b"].ratio, 0);
  assert.equal(store.places["other/b"].scrollPx, 8);
  assert.ok(store.places["other/b"].at > 1_000_000_000_000);

  reset({ [PROGRESS]: JSON.stringify({ last: "missing", places: { "new/a": { route: "new/a", para: 1 } } }) });
  assert.equal(S.loadProgressStore().last, undefined);
});

test("saving a place updates last, placeFor finds it and mostRecent falls back by time", () => {
  reset();
  assert.equal(S.placeFor("new/dn/1"), undefined);
  assert.equal(S.mostRecent(), undefined);
  const a = { route: "new/dn/1", title: "Một", para: 2, ratio: 0.2, at: 100 };
  S.savePlace(a);
  assert.deepEqual(S.placeFor("new/dn/1"), a);
  assert.deepEqual(S.mostRecent(), a);
  S.savePlace({ route: "new/dn/2", title: "Hai", para: 0, ratio: 0, at: 50 });
  assert.equal(S.placeFor("new/dn/1").para, 2);
  assert.equal(S.mostRecent().route, "new/dn/2", "last wins even when older");
  const raw = JSON.parse(localStorage.getItem(PROGRESS));
  delete raw.last;
  localStorage.setItem(PROGRESS, JSON.stringify(raw));
  assert.equal(S.mostRecent().route, "new/dn/1", "without last, newest timestamp wins");
  localStorage.setItem(PROGRESS, JSON.stringify({ last: "gone", places: raw.places }));
  assert.equal(S.mostRecent().route, "new/dn/1");
});

test("bookmarks: filtering bad rows, dedupe, toggle, remove and lookup", () => {
  reset({
    [MARKS]: JSON.stringify([
      null,
      42,
      { id: "a", route: "new/a", para: 1 },
      { id: "a", route: "new/a", para: 1 },
      { route: "new/no-id", para: 1 },
      { id: "empty-route", route: "", para: 1 },
      { id: "b", route: "new/b", para: 0, ratio: 3 },
    ]),
  });
  const marks = S.loadBookmarks();
  assert.deepEqual(marks.map((m) => m.id), ["a", "b"]);
  assert.equal(marks[1].ratio, 1);
  for (const raw of ["{", "null", '{"x":1}', "42"]) {
    reset({ [MARKS]: raw });
    assert.deepEqual(S.loadBookmarks(), []);
  }

  reset({
    [MARKS]: JSON.stringify([
      { id: "new/x#1", route: "new/x", para: 1, title: "X" },
      { id: "new/x#2", route: "new/x", para: 2, title: "X" },
      { id: "new/y#0", route: "new/y", para: 0, title: "Y" },
    ]),
  });
  assert.equal(S.bookmarkId("new/x", 1), "new/x#1");
  assert.deepEqual(S.bookmarksFor("new/x").map((m) => m.id), ["new/x#1", "new/x#2"]);
  assert.deepEqual(S.bookmarksFor("new/none"), []);
  assert.equal(S.isBookmarked("new/x", 1), true);
  assert.equal(S.isBookmarked("new/x", 3), false);

  const place = { route: "new/x", title: "X", para: 1, ratio: 0.1, at: 5 };
  assert.equal(S.toggleBookmark(place), false, "existing mark is removed");
  assert.equal(S.isBookmarked("new/x", 1), false);
  assert.equal(S.toggleBookmark(place), true, "missing mark is added at the front");
  assert.equal(S.loadBookmarks()[0].id, "new/x#1");
  assert.equal(S.toggleBookmark({ ...place, para: 9 }), true);
  assert.equal(S.loadBookmarks().length, 4);
  S.removeBookmark("new/x#2");
  assert.equal(S.isBookmarked("new/x", 2), false);
  assert.equal(S.isBookmarked("new/x", 9), true);
  S.removeBookmark("does-not-exist");
  assert.equal(S.loadBookmarks().length, 3);
});

test("bookmarks are capped at 200, keeping the newest", () => {
  reset();
  for (let para = 0; para < 205; para++) {
    S.toggleBookmark({ route: "new/x", title: "X", para, ratio: 0, at: para });
  }
  const marks = S.loadBookmarks();
  assert.equal(marks.length, 200);
  assert.equal(marks[0].para, 204);
  assert.equal(marks[199].para, 5);
  assert.equal(marks.some((m) => m.para < 5), false);
  assert.ok(JSON.parse(localStorage.getItem(MARKS)).length <= 200);
});

test("placeLabel names paragraph number first, then percentage", () => {
  assert.equal(S.placeLabel({ pn: "12", ratio: 0.9, route: "r", title: "t", para: 0, at: 0 }), "đoạn 12");
  assert.equal(S.placeLabel({ ratio: 0.5, route: "r", title: "t", para: 0, at: 0 }), "50%");
  assert.equal(S.placeLabel({ ratio: 0.021, route: "r", title: "t", para: 0, at: 0 }), "2%");
  assert.equal(S.placeLabel({ ratio: 0.02, route: "r", title: "t", para: 0, at: 0 }), "đầu bài");
  assert.equal(S.placeLabel({ ratio: 0, route: "r", title: "t", para: 0, at: 0 }), "đầu bài");
  assert.equal(S.placeLabel({ ratio: -1, route: "r", title: "t", para: 0, at: 0 }), "đầu bài");
});

test("capturePlace picks the last paragraph above the reading line and clamps ratio", () => {
  const nodes = [
    fakeNode({ top: 0, pn: "1", text: "  First\tpara  ", i: 0 }),
    fakeNode({ top: 100, text: "No number", i: 1 }),
    fakeNode({ top: 200, pn: "2", text: "Second " + "x".repeat(120), i: 2 }),
    fakeNode({ top: 300, pn: "3", text: "Third", i: 3 }),
  ];
  installScroll({ scrollY: 150, innerHeight: 500, scrollHeight: 2000 });
  const place = S.capturePlace("new/dn/1", "Kinh Một", fakeRoot(nodes));
  assert.equal(place.route, "new/dn/1");
  assert.equal(place.title, "Kinh Một");
  assert.equal(place.para, 2);
  assert.equal(place.pn, "2");
  assert.equal(place.snippet, ("Second " + "x".repeat(120)).slice(0, 90));
  assert.equal(place.ratio, 0.1);
  assert.equal(typeof place.at, "number");

  // Empty page: zero values, no paragraph number, empty snippet.
  installScroll({ scrollY: 0, innerHeight: 800, scrollHeight: 400 });
  const empty = S.capturePlace("new/dn/2", "Rỗng", fakeRoot([]));
  assert.equal(empty.para, 0);
  assert.equal(empty.pn, undefined);
  assert.equal(empty.snippet, "");
  assert.equal(empty.ratio, 0);

  // Out-of-range scroll positions are clamped to 0..1.
  installScroll({ scrollY: -100, innerHeight: 500, scrollHeight: 2000 });
  assert.equal(S.capturePlace("r", "t", fakeRoot(nodes)).ratio, 0);
  installScroll({ scrollY: 3000, innerHeight: 500, scrollHeight: 2000 });
  assert.equal(S.capturePlace("r", "t", fakeRoot(nodes)).ratio, 1);

  // A paragraph whose top is exactly on the reading line counts as read.
  installScroll({ scrollY: 150, innerHeight: 500, scrollHeight: 2000 });
  const edge = S.capturePlace("r", "t", fakeRoot([
    fakeNode({ top: 0, pn: "1", text: "first", i: 0 }),
    fakeNode({ top: 230, pn: "2", text: "on the line", i: 1 }),
    fakeNode({ top: 231, pn: "3", text: "below", i: 2 }),
  ]));
  assert.equal(edge.para, 1);
  assert.equal(edge.pn, "2");
  assert.equal(edge.snippet, "on the line");

  // Missing data-i still counts as paragraph 0 and stops at the first node below.
  installScroll({ scrollY: 400, innerHeight: 500, scrollHeight: 1000 });
  const unnumbered = S.capturePlace("r", "t", fakeRoot([fakeNode({ top: 10 }), fakeNode({ top: 2000 })]));
  assert.equal(unnumbered.para, 0);
  assert.equal(unnumbered.snippet, "");
});

test("restorePlace: paragraph within ratio tolerance, pn fallback and number that moved", () => {
  const nodes = [
    fakeNode({ top: 50, pn: "1", i: 0 }),
    fakeNode({ top: 100, pn: "2", i: 1 }),
    fakeNode({ top: 300, pn: "3", i: 2 }),
    fakeNode({ top: 900, pn: "4", i: 3 }),
  ];
  const base = { route: "r", title: "t", para: 2, ratio: 300 / 1500, pn: "3", at: 0 };
  let calls = installScroll({ scrollY: 400, innerHeight: 500, scrollHeight: 2000 });
  assert.equal(S.restorePlace(base, fakeRoot(nodes)), true);
  assert.deepEqual(calls.at(-1), [0, 300 - 72]);

  // Old index no longer exists (page shorter): find the numbered paragraph.
  calls = installScroll({ scrollY: 0, innerHeight: 500, scrollHeight: 2000 });
  assert.equal(S.restorePlace({ ...base, para: 99, ratio: 100 / 1500, pn: "2" }, fakeRoot(nodes)), true);
  assert.deepEqual(calls.at(-1), [0, 100 - 72]);

  // Text gained a paragraph before the saved one: the index points at another
  // numbered paragraph, so the saved number identifies the right paragraph.
  calls = installScroll({ scrollY: 0, innerHeight: 500, scrollHeight: 2000 });
  assert.equal(S.restorePlace({ ...base, para: 0, ratio: 300 / 1500, pn: "3" }, fakeRoot(nodes)), true);
  assert.deepEqual(calls.at(-1), [0, 300 - 72]);

  // A numbered paragraph that disappeared keeps the old index.
  calls = installScroll({ scrollY: 0, innerHeight: 500, scrollHeight: 2000 });
  assert.equal(S.restorePlace({ ...base, para: 1, ratio: 100 / 1500, pn: "gone" }, fakeRoot(nodes)), true);
  assert.deepEqual(calls.at(-1), [0, 100 - 72]);

  // Paragraph found, but far from the saved ratio: trust the ratio.
  calls = installScroll({ scrollY: 0, innerHeight: 500, scrollHeight: 2000 });
  assert.equal(S.restorePlace({ ...base, para: 2, ratio: 0.9, pn: "3" }, fakeRoot(nodes)), true);
  assert.deepEqual(calls.at(-1), [0, 0.9 * 1500]);

  // No paragraph: ratio, then legacy pixel offset, then top.
  calls = installScroll({ scrollY: 0, innerHeight: 500, scrollHeight: 2000 });
  assert.equal(S.restorePlace({ ...base, para: 99, pn: undefined, ratio: 0.4 }, fakeRoot(nodes)), true);
  assert.deepEqual(calls.at(-1), [0, 600]);
  calls = installScroll({ scrollY: 0, innerHeight: 500, scrollHeight: 2000 });
  assert.equal(S.restorePlace({ ...base, para: 99, pn: undefined, ratio: 0, scrollPx: 250 }, fakeRoot(nodes)), true);
  assert.deepEqual(calls.at(-1), [0, 250]);
  calls = installScroll({ scrollY: 0, innerHeight: 500, scrollHeight: 2000 });
  assert.equal(S.restorePlace({ ...base, para: 99, pn: undefined, ratio: 0, scrollPx: 0 }, fakeRoot(nodes)), false);
  assert.deepEqual(calls.at(-1), [0, 0]);
});
