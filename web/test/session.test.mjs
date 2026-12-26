import { test } from "node:test";
import assert from "node:assert/strict";
import { installStorage, installScroll, fakeNode, fakeRoot } from "./dom-fakes.mjs";
import { loadTs } from "./load-ts.mjs";

const storage = installStorage();
const session = await loadTs(new URL("../src/session.ts", import.meta.url).pathname, "session");

function stored() {
  return JSON.parse(storage.getItem("tvk-progress") ?? "null");
}

test("pending places are armed, matched by route and consumed once", () => {
  session.setSession(null);
  session.takePlace("x");
  const a = { route: "new/dn/1", title: "Một", para: 2, ratio: 0.1, at: 1 };
  const b = { route: "new/dn/2", title: "Hai", para: 3, ratio: 0.2, at: 2 };
  session.armPlace(a);
  assert.equal(session.takePlace("new/dn/2"), undefined, "a place for another route is dropped");
  assert.equal(session.takePlace("new/dn/1"), undefined, "and is not remembered");
  session.armPlace(a);
  session.armPlace(b);
  assert.equal(session.takePlace("new/dn/1"), undefined, "another route also drops it");
  session.armPlace(a);
  session.armPlace(b);
  assert.deepEqual(session.takePlace("new/dn/2"), b, "the latest armed place replaces the old one");
  assert.equal(session.takePlace("new/dn/2"), undefined);
});

test("flushSession saves only when ready and the article is still connected", () => {
  installScroll({ scrollY: 350, innerHeight: 500, scrollHeight: 2000 });
  const nodes = [fakeNode({ top: 0, pn: "1", text: "Đoạn một", i: 0 }), fakeNode({ top: 400, pn: "2", text: "Đoạn hai", i: 1 })];
  const root = fakeRoot(nodes, { connected: true });

  storage.map.clear();
  session.setSession(null);
  session.flushSession();
  assert.equal(stored(), null);

  session.setSession({ route: "new/dn/1", title: "Một", root, ready: false });
  session.flushSession();
  assert.equal(stored(), null, "not ready yet: no overwrite");

  session.setSession({ route: "new/dn/1", title: "Một", root: fakeRoot(nodes, { connected: false }), ready: true });
  session.flushSession();
  assert.equal(stored(), null, "detached article: no save");

  session.setSession({ route: "new/dn/1", title: "Một", root, ready: true });
  session.flushSession();
  const saved = stored();
  assert.equal(saved.last, "new/dn/1");
  const place = saved.places["new/dn/1"];
  assert.equal(place.route, "new/dn/1");
  assert.equal(place.title, "Một");
  assert.equal(place.para, 1);
  assert.equal(place.pn, "2");
  assert.equal(place.snippet, "Đoạn hai");

  // A later flush replaces the place; clearing the session stops saving.
  installScroll({ scrollY: 0, innerHeight: 500, scrollHeight: 2000 });
  session.setSession({ route: "new/dn/1", title: "Một", root, ready: true });
  session.flushSession();
  assert.equal(stored().places["new/dn/1"].para, 0);
  session.setSession(null);
  installScroll({ scrollY: 100, innerHeight: 500, scrollHeight: 2000 });
  session.flushSession();
  assert.equal(stored().places["new/dn/1"].para, 0, "after setSession(null) nothing is saved");
});
