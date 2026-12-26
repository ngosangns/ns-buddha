// Minimal browser stand-ins for store/session/path/nav tests. They only model
// what those modules actually read: scrolling, paragraph nodes and storage.
export function fakeStorage(initial = {}) {
  const map = new Map(Object.entries(initial));
  return {
    getItem: (key) => (map.has(key) ? map.get(key) : null),
    setItem: (key, value) => void map.set(key, String(value)),
    removeItem: (key) => void map.delete(key),
    clear: () => map.clear(),
    map,
  };
}

export function installStorage(initial = {}) {
  const storage = fakeStorage(initial);
  Object.defineProperty(globalThis, "localStorage", { value: storage, configurable: true, writable: true });
  return storage;
}

export function fakeNode({ top = 0, pn, text = "", i } = {}) {
  const node = {
    dataset: i === undefined ? {} : { i: String(i) },
    textContent: text,
    pn,
    getBoundingClientRect: () => ({ top: top - (globalThis.window?.scrollY ?? 0) }),
    querySelector: (sel) => (sel === ".pn" && pn !== undefined ? { textContent: pn } : null),
    classList: { toggle() {} },
    setAttribute() {},
  };
  return node;
}

export function fakeRoot(nodes, { connected = true } = {}) {
  return {
    isConnected: connected,
    querySelectorAll: (sel) => (/p/.test(sel) ? nodes : []),
    querySelector: () => null,
  };
}

/** Installs window/document scrolling state and returns the scroll calls. */
export function installScroll({ scrollY = 0, innerHeight = 500, scrollHeight = 2000 } = {}) {
  const calls = [];
  globalThis.window = {
    scrollY,
    innerHeight,
    scrollTo: (x, y) => void calls.push([x, y]),
  };
  globalThis.document = { documentElement: { scrollHeight } };
  return calls;
}
