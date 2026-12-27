import { test } from "node:test";
import assert from "node:assert/strict";
import { loadTs } from "./load-ts.mjs";

const C = await loadTs(new URL("../src/catalog.ts", import.meta.url).pathname, "catalog-compact");

test("hydrateCatalog passes a full catalog through unchanged", () => {
  const full = { title: "T", subtitle: "", collections: [] };
  assert.equal(C.hydrateCatalog(full), full);
  assert.equal(C.hydrateCatalog(null), null);
});

test("hydrateCatalog rebuilds routes, paths and optional fields from the wire form", () => {
  const wire = {
    v: 2,
    title: "Thư viện",
    subtitle: "Mô tả",
    collections: [{
      id: "new",
      title: "AI",
      blurb: "B",
      volumes: [{
        id: "dn",
        title: "Trường",
        pali: "Dīgha",
        leafCount: 2,
        children: [
          { id: "1", title: "Một", path: 1 },
          { id: "g", title: "Nhóm", children: [{ id: "2", title: "Hai", path: 1, leafCount: 1 }] },
        ],
      }],
    }],
  };
  const cat = C.hydrateCatalog(wire);
  assert.equal(cat.title, "Thư viện");
  assert.equal(cat.subtitle, "Mô tả");
  const vol = cat.collections[0].volumes[0];
  assert.equal(vol.route, "new/dn");
  assert.equal(vol.pali, "Dīgha");
  assert.equal(vol.leafCount, 2);
  assert.equal(vol.path, undefined);
  const [one, grp] = vol.children;
  assert.equal(one.route, "new/dn/1");
  assert.equal(one.path, "texts/new/dn/1.html");
  assert.equal(one.pali, undefined);
  assert.equal(one.leafCount, undefined);
  assert.equal(grp.route, "new/dn/g");
  assert.equal(grp.path, undefined);
  assert.equal(grp.children[0].route, "new/dn/g/2");
  assert.equal(grp.children[0].path, "texts/new/dn/g/2.html");
  assert.equal(grp.children[0].leafCount, 1);
});

test("hydrateCatalog tolerates a sparse wire object", () => {
  const cat = C.hydrateCatalog({ v: 2 });
  assert.deepEqual(cat, { title: "", subtitle: "", collections: [] });
});
