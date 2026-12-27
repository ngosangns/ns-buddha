import type { Settings, Theme } from "./types";

const SETTINGS_KEY = "tvk-settings";
const PROGRESS_KEY = "tvk-progress";
const MARKS_KEY = "tvk-bookmarks";

export type Place = {
  route: string;
  title: string;
  para: number;
  ratio: number;
  pn?: string;
  snippet?: string;
  at: number;
  /** Legacy pixel fallback from the first progress format. */
  scrollPx?: number;
};

export type Bookmark = Place & { id: string };

type ProgressStore = {
  last?: string;
  places: Record<string, Place>;
};

const defaultSettings: Settings = { theme: "paper", fontSize: 1.15 };

export function loadSettings(): Settings {
  try {
    const raw = localStorage.getItem(SETTINGS_KEY);
    if (!raw) return { ...defaultSettings };
    const parsed = JSON.parse(raw) as Partial<Settings>;
    const theme: Theme =
      parsed.theme === "sepia" || parsed.theme === "night" || parsed.theme === "paper"
        ? parsed.theme
        : "paper";
    const fontSize =
      typeof parsed.fontSize === "number" && parsed.fontSize >= 0.9 && parsed.fontSize <= 1.8
        ? parsed.fontSize
        : defaultSettings.fontSize;
    return { theme, fontSize };
  } catch {
    return { ...defaultSettings };
  }
}

export function saveSettings(s: Settings): void {
  localStorage.setItem(SETTINGS_KEY, JSON.stringify(s));
}

function emptyProgress(): ProgressStore {
  return { places: {} };
}

function finite(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

/** One saved place from storage, with every field checked; null when it names no route. */
function parsePlace(raw: unknown, fallbackRoute: string): Place | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return null;
  const row = raw as Record<string, unknown>;
  const route = typeof row.route === "string" ? row.route : fallbackRoute;
  if (!route) return null;
  const scroll = typeof row.scrollPx === "number" ? row.scrollPx : row.scroll;
  const place: Place = {
    route,
    title: typeof row.title === "string" ? row.title : route,
    para: Math.max(0, Math.trunc(finite(Number(row.para), 0))) || 0,
    ratio: Math.min(1, Math.max(0, finite(Number(row.ratio), 0))),
    at: finite(Number(row.at), Date.now()) || Date.now(),
  };
  if (typeof row.pn === "string") place.pn = row.pn;
  if (typeof row.snippet === "string") place.snippet = row.snippet;
  if (typeof scroll === "number" && Number.isFinite(scroll)) place.scrollPx = scroll;
  return place;
}

let progressRaw: string | null | undefined;
let progressValue: ProgressStore | null = null;

export function loadProgressStore(): ProgressStore {
  let raw: string | null;
  try {
    raw = localStorage.getItem(PROGRESS_KEY);
  } catch {
    return emptyProgress();
  }
  // Every TOC row asks for the saved place and marks; parse only when the stored text changed.
  if (progressValue && raw === progressRaw) return progressValue;
  const remember = (value: ProgressStore, stored: string | null = raw): ProgressStore => {
    progressRaw = stored;
    progressValue = value;
    return value;
  };
  if (!raw) return remember(emptyProgress());
  try {
    const parsed = JSON.parse(raw) as unknown;
    if (Array.isArray(parsed)) {
      const places: Record<string, Place> = {};
      let last: string | undefined;
      for (const row of parsed) {
        const place = parsePlace(row, "");
        if (!place) continue;
        if (!last) last = place.route;
        places[place.route] = place;
      }
      const store = { last, places };
      const migrated = JSON.stringify(store);
      localStorage.setItem(PROGRESS_KEY, migrated);
      return remember(store, migrated);
    }
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return remember(emptyProgress());
    const record = parsed as { last?: unknown; places?: unknown };
    if (!record.places || typeof record.places !== "object" || Array.isArray(record.places)) return remember(emptyProgress());
    const places: Record<string, Place> = {};
    for (const [key, value] of Object.entries(record.places as Record<string, unknown>)) {
      const place = parsePlace(value, key);
      if (place) places[place.route] = place;
    }
    const last = typeof record.last === "string" && places[record.last] ? record.last : undefined;
    return remember({ last, places });
  } catch {
    return remember(emptyProgress());
  }
}

function writeProgress(store: ProgressStore): void {
  const raw = JSON.stringify(store);
  localStorage.setItem(PROGRESS_KEY, raw);
  progressRaw = raw;
  progressValue = store;
}

export function savePlace(place: Place): void {
  const store = loadProgressStore();
  store.places[place.route] = place;
  store.last = place.route;
  writeProgress(store);
}

export function placeFor(route: string): Place | undefined {
  return loadProgressStore().places[route];
}

export function mostRecent(): Place | undefined {
  const store = loadProgressStore();
  if (store.last && store.places[store.last]) return store.places[store.last];
  const all = Object.values(store.places);
  all.sort((a, b) => b.at - a.at);
  return all[0];
}

let marksRaw: string | null | undefined;
let marksValue: Bookmark[] | null = null;

export function loadBookmarks(): Bookmark[] {
  let raw: string | null;
  try {
    raw = localStorage.getItem(MARKS_KEY);
  } catch {
    return [];
  }
  if (marksValue && raw === marksRaw) return marksValue;
  let out: Bookmark[] = [];
  if (raw) {
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (Array.isArray(parsed)) {
        const seen = new Set<string>();
        for (const row of parsed) {
          const place = parsePlace(row, "");
          if (!place || typeof (row as Record<string, unknown>).id !== "string") continue;
          const id = (row as Record<string, unknown>).id as string;
          if (!id || seen.has(id)) continue;
          seen.add(id);
          out.push({ ...place, id });
        }
      }
    } catch {
      out = [];
    }
  }
  marksRaw = raw;
  marksValue = out;
  return out;
}

function writeBookmarks(marks: Bookmark[]): void {
  const kept = marks.slice(0, 200);
  const raw = JSON.stringify(kept);
  localStorage.setItem(MARKS_KEY, raw);
  marksRaw = raw;
  marksValue = kept;
}

export function bookmarkId(route: string, para: number): string {
  return `${route}#${para}`;
}

export function bookmarksFor(route: string): Bookmark[] {
  return loadBookmarks().filter((m) => m.route === route);
}

export function isBookmarked(route: string, para: number): boolean {
  const id = bookmarkId(route, para);
  return loadBookmarks().some((m) => m.id === id);
}

export function toggleBookmark(place: Place): boolean {
  const id = bookmarkId(place.route, place.para);
  const all = loadBookmarks();
  const idx = all.findIndex((m) => m.id === id);
  if (idx >= 0) {
    all.splice(idx, 1);
    writeBookmarks(all);
    return false;
  }
  all.unshift({ ...place, id });
  writeBookmarks(all);
  return true;
}

export function removeBookmark(id: string): void {
  writeBookmarks(loadBookmarks().filter((m) => m.id !== id));
}

const HEADER = 72;

export function docTop(el: HTMLElement): number {
  return el.getBoundingClientRect().top + window.scrollY;
}

export function readingNodes(root: HTMLElement): HTMLElement[] {
  return [...root.querySelectorAll<HTMLElement>("p, li")];
}

export function indexNodes(root: HTMLElement): HTMLElement[] {
  const nodes = readingNodes(root);
  nodes.forEach((el, i) => el.setAttribute("data-i", String(i)));
  return nodes;
}

export function capturePlace(route: string, title: string, root: HTMLElement): Place {
  const nodes = readingNodes(root);
  const y = window.scrollY + HEADER + 8;
  let para = 0;
  for (const el of nodes) {
    const i = Number(el.dataset.i ?? "0");
    if (docTop(el) <= y) para = i;
    else break;
  }
  const el = nodes[para];
  const pn = el?.querySelector(".pn")?.textContent?.trim() || undefined;
  const snippet = (el?.textContent ?? "").replace(/\s+/g, " ").trim().slice(0, 90);
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  return {
    route,
    title,
    para,
    ratio: Math.min(1, Math.max(0, window.scrollY / max)),
    pn,
    snippet,
    at: Date.now(),
  };
}

export function restorePlace(place: Place, root: HTMLElement): boolean {
  const nodes = readingNodes(root);
  const max = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
  let el: HTMLElement | undefined = nodes[place.para];
  if (place.pn) {
    const at = el?.querySelector(".pn")?.textContent?.trim();
    // The text may have gained paragraphs since the place was saved: find
    // the numbered paragraph again instead of trusting its old position.
    if (at !== place.pn) el = nodes.find((n) => n.querySelector(".pn")?.textContent?.trim() === place.pn) ?? el;
  }
  if (el) {
    const top = Math.max(0, docTop(el) - HEADER);
    // A place saved after the article was detached recorded the last
    // paragraph while ratio still reflected the real scroll offset.
    const paraRatio = top / max;
    if (Math.abs(paraRatio - place.ratio) <= 0.2) {
      window.scrollTo(0, top);
      return true;
    }
  }
  if (place.ratio > 0) {
    window.scrollTo(0, place.ratio * max);
    return true;
  }
  if (place.scrollPx && place.scrollPx > 0) {
    window.scrollTo(0, place.scrollPx);
    return true;
  }
  window.scrollTo(0, 0);
  return false;
}

export function placeLabel(place: Place): string {
  if (place.pn) return `đoạn ${place.pn}`;
  if (place.ratio > 0.02) return `${Math.round(place.ratio * 100)}%`;
  return "đầu bài";
}
