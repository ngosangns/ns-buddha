import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

const I = await loadTs(new URL("../src/initial.ts", import.meta.url).pathname, "initial");

function makeDoc(opts = {}) {
  const { body, nav, sutta } = opts;
  return {
    querySelector(sel) {
      if (sel === "#sutta") return sutta ?? null;
      if (sel === "nav[data-tab-route]") return nav ?? null;
      return null;
    },
  };
}

function makeSutta(height) {
  return {
    getBoundingClientRect: () => ({ height }),
    querySelector(sel) {
      return sel === ".sutta-body" ? { tagName: "DIV" } : null;
    },
  };
}

function makeNav(route, leaf, tabs) {
  return {
    dataset: { tabRoute: route, tabLeaf: leaf },
    querySelectorAll() {
      return tabs.map(({ id, href }) => ({ dataset: { tab: id, tabHref: href ?? "" } }));
    },
  };
}

test("startInitial reads document height, prefetched text and tab targets", async () => {
  const nav = makeNav("new/dn/1", "new/dn/1", [
    { id: "new", href: "/new/dn/1" },
    { id: "pali", href: "" },
  ]);
  globalThis.document = makeDoc({ sutta: makeSutta(1234.2), nav });
  globalThis.window = {
    __initialPageText: Promise.resolve("before<!--sutta--><p>Một</p><!--/sutta-->after"),
  };
  I.startInitial("/new/dn/1");
  assert.equal(I.initialTabTarget("new/dn/1", "new/dn/1", "new"), "/new/dn/1");
  assert.equal(I.initialTabTarget("new/dn/1", "new/dn/1", "pali"), null);
  assert.equal(I.initialTabTarget("new/dn/1", "new/dn/1", "vn"), undefined);
  assert.equal(I.initialTabTarget("other", "new/dn/1", "new"), undefined);
  assert.equal(I.initialTabTarget("new/dn/1", "other", "new"), undefined);

  const initial = I.takeInitial("new/dn/1");
  assert.ok(initial);
  assert.equal(initial.height, 1234.2);
  assert.equal(await initial.html, "<p>Một</p>");
  assert.equal(I.takeInitial("new/dn/1"), null, "consumed once");

  globalThis.document = makeDoc({ sutta: makeSutta(10), nav });
  globalThis.window = { __initialPageText: Promise.resolve("<!--sutta--><p>X</p><!--/sutta-->") };
  I.startInitial("/new/dn/1");
  assert.equal(I.takeInitial("other"), null);
  assert.equal(I.takeInitial("new/dn/1"), null, "a rejected take still consumes it");
});

test("startInitial skips note, root and malformed documents", () => {
  for (const path of ["/", "/note/new/dn/1", "/note", ""]) {
    globalThis.document = makeDoc({});
    I.startInitial(path);
    assert.equal(I.takeInitial("new/dn/1"), null, path);
    assert.equal(I.initialTabTarget("new/dn/1", "new/dn/1", "new"), undefined);
  }
  // A note route clears any earlier page state.
  globalThis.document = makeDoc({ sutta: makeSutta(5) });
  globalThis.window = { __initialPageText: Promise.resolve("<!--sutta--><p>X</p><!--/sutta-->") };
  I.startInitial("/new/dn/1");
  globalThis.document = makeDoc({});
  I.startInitial("/note/new/dn/1");
  assert.equal(I.takeInitial("new/dn/1"), null);

  // Missing #sutta or missing body.
  globalThis.document = makeDoc({});
  I.startInitial("/new/dn/1");
  assert.equal(I.takeInitial("new/dn/1"), null);

  globalThis.document = makeDoc({
    sutta: { getBoundingClientRect: () => ({ height: 1 }), querySelector: () => null },
  });
  I.startInitial("/new/dn/1");
  assert.equal(I.takeInitial("new/dn/1"), null);
});

test("startInitial falls back to fetch and reports missing markers or network failures", async () => {
  const calls = [];
  const oldFetch = globalThis.fetch;
  try {
    globalThis.window = undefined;
    globalThis.document = makeDoc({ sutta: makeSutta(42) });
    globalThis.fetch = async (url) => {
      calls.push(url);
      return { ok: true, text: async () => "<!--sutta--><p>Hai</p><!--/sutta-->" };
    };
    I.startInitial("/new/dn/%E1%BA%BF");
    const ok = I.takeInitial("new/dn/ế");
    assert.ok(ok);
    assert.equal(ok.height, 42);
    assert.equal(await ok.html, "<p>Hai</p>");
    assert.deepEqual(calls, ["/new/dn/ế"]);

    globalThis.document = makeDoc({ sutta: makeSutta(1) });
    globalThis.fetch = async () => ({ ok: false, text: async () => "" });
    I.startInitial("/new/dn/2");
    await assert.rejects(I.takeInitial("new/dn/2").html, /Không tải được kinh/);

    globalThis.document = makeDoc({ sutta: makeSutta(1) });
    globalThis.fetch = async () => ({ ok: true, text: async () => "no markers" });
    I.startInitial("/new/dn/3");
    await assert.rejects(I.takeInitial("new/dn/3").html, /Không tải được kinh/);

    globalThis.document = makeDoc({ sutta: makeSutta(1) });
    globalThis.fetch = async () => { throw new Error("offline"); };
    I.startInitial("/new/dn/4");
    await assert.rejects(I.takeInitial("new/dn/4").html, /Không tải được kinh/);
  } finally {
    globalThis.fetch = oldFetch;
    delete globalThis.window;
  }
});

test("startInitial handles bad escapes and empty nav datasets", async () => {
  globalThis.window = { __initialPageText: Promise.resolve("<!--sutta--><p>X</p><!--/sutta-->") };
  globalThis.document = makeDoc({
    sutta: makeSutta(7),
    nav: {
      dataset: {},
      querySelectorAll: () => [
        { dataset: { tab: "new", tabHref: "/new/dn/1" } },
        { dataset: { tab: "" } },
        { dataset: { tab: "pali" } },
      ],
    },
  });
  I.startInitial("/new/dn/%ZZ");
  const take = I.takeInitial("new/dn/%ZZ");
  assert.ok(take);
  assert.equal(await take.html, "<p>X</p>");
  assert.equal(I.initialTabTarget("", "", "new"), "/new/dn/1");
  assert.equal(I.initialTabTarget("", "", "pali"), null);
  assert.equal(I.initialTabTarget("", "", "zzz"), undefined);
  delete globalThis.window;
});
