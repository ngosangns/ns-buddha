import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

const P = await loadTs(new URL("../src/paths.ts", import.meta.url).pathname, "paths-default");
const SUB = await loadTs(new URL("../src/paths.ts", import.meta.url).pathname, "paths-sub", {
  define: { "import.meta.env.BASE_URL": '"/sub"' },
});
const SUB2 = await loadTs(new URL("../src/paths.ts", import.meta.url).pathname, "paths-sub2", {
  define: { "import.meta.env.BASE_URL": '"/sub/"' },
});

function withLocation(loc, fn) {
  const oldWindow = globalThis.window;
  const calls = [];
  globalThis.window = {
    location: { hash: "", search: "", pathname: "/", ...loc },
    history: { replaceState: (...args) => calls.push(args), state: { from: "state" } },
  };
  try {
    return fn(calls);
  } finally {
    globalThis.window = oldWindow;
  }
}

test("pathOf normalises to one leading slash", () => {
  assert.equal(P.pathOf("new/dn/1"), "/new/dn/1");
  assert.equal(P.pathOf("/new/dn/1"), "/new/dn/1");
  assert.equal(P.pathOf("///new"), "/new");
  assert.equal(P.pathOf(""), "/");
  assert.equal(P.pathOf("/"), "/");
  assert.equal(P.pathOf("new/dn/"), "/new/dn/");
});

test("dataUrl is relative to the Vite base", () => {
  assert.equal(P.dataUrl("catalog.json"), "/data/catalog.json");
  assert.equal(P.dataUrl("/catalog.json"), "/data/catalog.json");
  assert.equal(P.dataUrl("texts/new/dn/1.html"), "/data/texts/new/dn/1.html");
  assert.equal(SUB.dataUrl("catalog.json"), "/sub/data/catalog.json");
  assert.equal(SUB2.dataUrl("catalog.json"), "/sub/data/catalog.json");
});

test("legacyPath keeps only #/ routes and strips query and fragment", () => {
  const cases = [
    ["", null],
    ["#", null],
    ["#comments", null],
    ["#garrul-comment-12", null],
    ["#/", null],
    ["#/?x=1", null],
    ["#/new/dn/1", "/new/dn/1"],
    ["#/new/dn/1?x=1#frag", "/new/dn/1"],
    ["#/new/dn/1#comments", "/new/dn/1"],
    ["#/a%20b", "/a b"],
    ["#/a%2Fb", "/a/b"],
    ["#/%E0%A4%A", "/%E0%A4%A"],
    ["#//evil.example/x", "//evil.example/x"],
    ["#not/a/route", null],
  ];
  for (const [hash, want] of cases) {
    withLocation({ hash }, () => assert.equal(P.legacyPath(), want, hash));
  }
});

test("prepareLocation rewrites an old hash link once and keeps the real query", () => {
  withLocation({ hash: "#/new/dn/1", search: "?a=1" }, (calls) => {
    P.prepareLocation();
    assert.equal(calls.length, 1);
    assert.deepEqual(calls[0][0], { from: "state" });
    assert.equal(calls[0][2], "/new/dn/1?a=1");
  });
  withLocation({ hash: "#comments", search: "?a=1" }, (calls) => {
    P.prepareLocation();
    assert.equal(calls.length, 0);
  });
  withLocation({ hash: "#/a?b=1", search: "" }, (calls) => {
    P.prepareLocation();
    assert.equal(calls[0][2], "/a");
  });
});

test("sutta markers are the literal comment markers the prerenderer writes", () => {
  assert.equal(P.SUTTA_OPEN, "<!--sutta-->");
  assert.equal(P.SUTTA_CLOSE, "<!--/sutta-->");
});
