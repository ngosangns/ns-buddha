import { SUTTA_CLOSE, SUTTA_OPEN } from "./paths";

const NOT_FOUND = "Không tải được kinh.";

type TabTargets = { route: string; leaf: string; targets: Map<string, string | null> };
type InitialWindow = Window & { __initialPageText?: Promise<string> };
export type InitialSutta = { height: number; html: Promise<string> };

let tabs: TabTargets | null = null;
let initial: { route: string; height: number; html: Promise<string> } | null = null;

/** Edition tab destinations already resolved by the prerenderer for the first page. */
export function initialTabTarget(route: string, leaf: string, id: string): string | null | undefined {
  if (!tabs || tabs.route !== route || tabs.leaf !== leaf) return undefined;
  return tabs.targets.has(id) ? tabs.targets.get(id) ?? null : undefined;
}

function routeOf(pathname: string): string | null {
  let path: string;
  try {
    path = decodeURI(pathname);
  } catch {
    path = pathname;
  }
  const clean = path.replace(/^\/+|\/+$/g, "");
  if (!clean || clean === "note" || clean.startsWith("note/")) return null;
  return clean;
}

function extract(text: string): string {
  const start = text.indexOf(SUTTA_OPEN);
  const end = text.indexOf(SUTTA_CLOSE);
  if (start < 0 || end < start) throw new Error(NOT_FOUND);
  return text.slice(start + SUTTA_OPEN.length, end);
}

/**
 * Before the app replaces #app: remember the prerendered sutta height (so the
 * loading state does not collapse the page) and the edition tab links, and use
 * the page fetch the inline head script already started.
 */
export function startInitial(pathname: string): void {
  tabs = null;
  initial = null;
  const route = routeOf(pathname);
  if (!route) return;
  const nav = document.querySelector<HTMLElement>("nav[data-tab-route]");
  if (nav) {
    const targets = new Map<string, string | null>();
    for (const el of nav.querySelectorAll<HTMLElement>("[data-tab]")) {
      const id = el.dataset.tab;
      if (!id) continue;
      targets.set(id, el.dataset.tabHref || null);
    }
    tabs = { route: nav.dataset.tabRoute ?? "", leaf: nav.dataset.tabLeaf ?? "", targets };
  }
  const sutta = document.querySelector<HTMLElement>("#sutta");
  const body = sutta?.querySelector<HTMLElement>(".sutta-body");
  if (!sutta || !body) return;
  const height = sutta.getBoundingClientRect().height;
  const waiting = typeof window !== "undefined" ? (window as InitialWindow).__initialPageText : undefined;
  const text = waiting ?? fetch(`/${route}`).then((res) => (res.ok ? res.text() : ""));
  const html = text.then(extract, () => {
    throw new Error(NOT_FOUND);
  });
  html.catch(() => undefined);
  initial = { route, height, html };
}

/** The prefetched text and prerendered height for this route; consumed once. */
export function takeInitial(route: string): InitialSutta | null {
  const current = initial;
  initial = null;
  return current && current.route === route ? { height: current.height, html: current.html } : null;
}
