import { test } from "node:test";
import assert from "node:assert/strict";
import { makeCatalog, leaf } from "./catalog-fixture.mjs";
import { loadTs } from "./load-ts.mjs";

const cat = makeCatalog();
const C = await loadTs(new URL("../src/catalog.ts", import.meta.url).pathname, "catalog");
const CR = await loadTs(
  { contents: "export * from './src/catalog';\nexport * from './src/resolve';\n", resolveDir: new URL("../", import.meta.url).pathname },
  "catalog-resolve",
);

test("catalog tree helpers", () => {
  const vol = cat.collections[0].volumes[0];
  assert.equal(C.findCollection(cat, "new").id, "new");
  assert.equal(C.findCollection(cat, "none"), undefined);
  assert.equal(C.findVolume(cat.collections[0], "dn").id, "dn");
  assert.equal(C.findVolume(cat.collections[0], "none"), undefined);
  assert.equal(C.findByRoute(vol, []), vol);
  assert.equal(C.findByRoute(vol, ["echo"]).id, "echo");
  assert.equal(C.findByRoute(vol, ["echo", "echo-inner", "1"]).title, "3. Kinh Ba");
  assert.equal(C.findByRoute(vol, ["echo", "none"]), undefined);
  assert.equal(C.findByRoute(vol, ["a", "more"]), undefined);

  assert.deepEqual(C.leaves(vol).map((n) => n.id), ["mo-dau", "a", "b", "c", "z", "echo-inner/1"].map((id) => id.replace("echo-inner/1", "1")));
  // Group without a path is not a leaf but its children are.
  assert.deepEqual(C.leaves(vol.children[5]).map((n) => n.route), ["new/dn/echo/echo-inner/1"]);
  assert.equal(C.leafIndex(vol, "new/dn/c"), C.leaves(vol).findIndex((n) => n.route === "new/dn/c"));
  assert.equal(C.leafIndex(vol, "new/dn/none"), -1);
  assert.equal(C.parentRoute("new/dn/a"), "new/dn");
  assert.equal(C.parentRoute("new"), "");
  assert.equal(C.parentRoute(""), "");
  assert.deepEqual(C.crumbParts("new/dn/a"), ["new", "new/dn", "new/dn/a"]);
  assert.deepEqual(C.crumbParts(""), []);

  assert.equal(C.countLeaves({ ...vol, leafCount: 42 }), 42);
  assert.equal(C.countLeaves(vol), C.leaves(vol).length);
});

test("displayTitle and displayNum format chrome text", () => {
  assert.equal(C.displayTitle({ id: "x", route: "r", title: "12. Kinh Một" }), "Kinh Một");
  assert.equal(C.displayTitle({ id: "x", route: "r", title: "Kinh Một (Paṭhama)", pali: "Paṭhama" }), "Kinh Một");
  assert.equal(C.displayTitle({ id: "x", route: "r", title: "Kinh Một (Paṭhama)" }), "Kinh Một (Paṭhama)");
  assert.equal(C.displayTitle({ id: "x", route: "r", title: "PHẨM GIỚI UẨN" }), "Phẩm Giới Uẩn");
  assert.equal(C.displayTitle({ id: "x", route: "r", title: "KINH I" }), "Kinh I");
  assert.equal(C.displayTitle({ id: "x", route: "r", title: "AB" }), "AB");
  assert.equal(C.displayTitle({ id: "x", route: "r", title: "Kinh Thường" }), "Kinh Thường");
  assert.equal(C.displayTitle({ id: "x", route: "r", title: "ĐẠI KINH" }), "Đại Kinh");
  assert.equal(C.displayTitle({ id: "x", route: "r", title: "1.  Kinh  có   khoảng trắng" }), "Kinh  có   khoảng trắng");

  assert.equal(C.displayNum("12"), "12");
  assert.equal(C.displayNum("12A"), "12A");
  assert.equal(C.displayNum("iv"), "iv");
  assert.equal(C.displayNum("IV"), "IV");
  assert.equal(C.displayNum("XII"), "XII");
  assert.equal(C.displayNum("1–5"), "·");
  assert.equal(C.displayNum(""), "·");
  assert.equal(C.displayNum("mở-đầu"), "·");
});

test("loadCatalog fetches once, caches and reports failures", async () => {
  const oldFetch = globalThis.fetch;
  try {
    let calls = [];
    globalThis.fetch = async (url) => {
      calls.push(url);
      return { ok: true, json: async () => ({ title: "C", subtitle: "", collections: [] }) };
    };
    const A = await loadTs(new URL("../src/catalog.ts", import.meta.url).pathname, "catalog-load-ok");
    const first = await A.loadCatalog();
    const second = await A.loadCatalog();
    assert.equal(first, second);
    assert.deepEqual(calls, ["/data/catalog.json"]);

    calls = [];
    globalThis.fetch = async (url) => {
      calls.push(url);
      return { ok: false, status: 404, json: async () => ({}) };
    };
    const B = await loadTs(new URL("../src/catalog.ts", import.meta.url).pathname, "catalog-load-fail");
    await assert.rejects(B.loadCatalog(), /Không đọc được mục lục thư viện\./);
    assert.deepEqual(calls, ["/data/catalog.json"]);

    globalThis.fetch = async () => {
      throw new Error("offline");
    };
    const D = await loadTs(new URL("../src/catalog.ts", import.meta.url).pathname, "catalog-load-offline");
    await assert.rejects(D.loadCatalog(), /offline/);
  } finally {
    globalThis.fetch = oldFetch;
  }
});

test("resolve: shelf, redirects, missing pages, readers, notes and volume views", () => {
  assert.deepEqual(CR.resolve(cat, "/"), { kind: "shelf" });
  assert.deepEqual(CR.resolve(cat, ""), { kind: "shelf" });
  for (const path of ["/new", "/note", "/note/new", "/note/new/dn", "/unknown/x", "/notes/new/dn/a", "/note/unknown/dn/a", "/note/new/none/a", "/note/new/dn/none", "/note/new/dn/echo"]) {
    assert.deepEqual(CR.resolve(cat, path), { kind: "redirect" }, path);
  }
  for (const path of ["/new/none", "/new/dn/none", "/new/dn/a/extra", "/new/%ZZ", "/new/dn/%ZZ", "/new/dn/echo/echo-inner"]) {
    const view = CR.resolve(cat, path);
    if (path === "/new/dn/echo/echo-inner") {
      assert.equal(view.kind, "volume");
      assert.equal(view.shared, false);
      assert.equal(view.shown.route, "new/dn/echo/echo-inner");
    } else {
      assert.deepEqual(view, { kind: "missing" }, path);
    }
  }

  const a = CR.resolve(cat, "/new/dn/a");
  assert.equal(a.kind, "reader");
  assert.equal(a.node.id, "a");
  assert.equal(a.commentary, false);
  assert.equal(a.col.id, "new");

  const pali = CR.resolve(cat, "/pali/dn/1/");
  assert.equal(pali.kind, "reader");
  assert.equal(pali.col.id, "pali");
  assert.equal(pali.node.path, "texts/pali/dn/1.html");

  const encoded = CR.resolve(cat, "/new/dn/%61");
  assert.equal(encoded.kind, "reader");
  assert.equal(encoded.node.id, "a");

  const note = CR.resolve(cat, "/note/pali/dn/1");
  assert.equal(note.kind, "reader");
  assert.equal(note.commentary, true);
  assert.equal(note.col.id, "pali");
  assert.equal(CR.resolve(cat, "/note/new/dn/echo/echo-inner/1").kind, "reader");

  const vol = CR.resolve(cat, "/new/dn");
  assert.equal(vol.kind, "volume");
  assert.equal(vol.shared, true);
  assert.equal(vol.shown.route, "new/dn");
  assert.deepEqual(vol.shown.children.map((n) => n.route), ["new/dn/a", "new/dn/b", "new/dn/c", "new/dn/z", "new/dn/echo"]);

  const echo = CR.resolve(cat, "/new/dn/echo");
  assert.equal(echo.kind, "volume");
  assert.equal(echo.shared, false);
  assert.equal(echo.shown.title, "Phẩm Giới Uẩn");
  assert.deepEqual(echo.shown.children.map((n) => n.route), ["new/dn/echo/echo-inner/1"]);

  const paliVol = CR.resolve(cat, "/pali/dn");
  assert.equal(paliVol.kind, "volume");
  assert.equal(paliVol.shared, true);
  assert.equal(paliVol.shown.route, "new/dn");

  assert.equal(CR.asEdition("vn"), "vn");
  assert.equal(CR.asEdition("pali"), "pali");
  assert.equal(CR.asEdition("new"), "new");
  assert.equal(CR.asEdition("anything"), "new");
  assert.deepEqual(Object.keys(CR.EDITION_LABEL), ["new", "vn", "pali"]);
});

test("viewTitle and pageTitle agree for every kind of view", () => {
  assert.equal(CR.pageTitle(cat, "/"), "Thư viện thử");
  assert.equal(CR.pageTitle(cat, "/new/none"), "Thư viện thử");
  assert.equal(CR.pageTitle(cat, "/new/dn/a"), "Kinh Một — Bản dịch AI — Thư viện thử");
  assert.equal(CR.pageTitle(cat, "/pali/dn/1"), "P — Tiếng Pali gốc — Thư viện thử");
  assert.equal(CR.pageTitle(cat, "/note/pali/dn/1"), "P — Giải nghĩa — Thư viện thử");
  assert.equal(CR.pageTitle(cat, "/vn/dn/1"), "Kinh Một (VN) — Bản dịch sưu tầm — Thư viện thử");
  assert.equal(CR.pageTitle(cat, "/new/dn/echo/echo-inner/1"), "Kinh Ba · Giới Uẩn (Sīlakkhandhavaggo) — Bản dịch AI — Thư viện thử");
  assert.equal(CR.pageTitle(cat, "/new/dn/echo"), "Phẩm Giới Uẩn — Bản dịch AI — Thư viện thử");

  const longLeaf = "L".repeat(120);
  const longParent = "parent-" + "p".repeat(100);
  const big = {
    title: "T",
    subtitle: "",
    collections: [
      {
        id: "new",
        title: "AI",
        blurb: "",
        volumes: [
          {
            id: "dn",
            title: "DN title",
            route: "new/dn",
            children: [
              {
                id: "grp",
                title: longParent,
                route: "new/dn/grp",
                children: [{ id: "1", title: `1. ${longLeaf}`, route: "new/dn/grp/1", path: "p" }],
              },
              { id: "empty", title: "", route: "new/dn/empty" },
            ],
          },
        ],
      },
    ],
  };
  const leafTitle = CR.pageTitle(big, "/new/dn/grp/1");
  assert.ok(leafTitle.startsWith("L".repeat(89) + "…"), "leaf is clipped to 90");
  assert.ok(leafTitle.includes(" · parent-" + "p".repeat(52) + "… — "), "parent is clipped to 60");
  const parentOf = CR.resolve(big, "/new/dn/grp/1");
  assert.equal(CR.parentOf(parentOf).id, "grp");
  assert.equal(CR.parentOf(CR.resolve(cat, "/new/dn/a")), undefined);
  // A volume node whose own title is empty falls back to the volume title.
  assert.equal(CR.pageTitle(big, "/new/dn/empty"), "DN title — AI — T");
});
