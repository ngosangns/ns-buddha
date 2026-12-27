import type { Catalog, CatNode, Collection } from "./types";
import { dataUrl } from "./paths";

let cached: Catalog | null = null;

type WireNode = {
  id: string;
  title: string;
  pali?: string;
  leafCount?: number;
  /** 1 when the node is a reading page (its path is derived from the route). */
  path?: number;
  children?: WireNode[];
};

type WireCatalog = {
  v: 2;
  title: string;
  subtitle: string;
  collections: { id: string; title: string; blurb: string; volumes: WireNode[] }[];
};

/** Full catalog objects pass through; the compact copy gets route and page path rebuilt. */
export function hydrateCatalog(raw: unknown): Catalog {
  const wire = raw as Partial<WireCatalog>;
  if (!wire || wire.v !== 2) return raw as Catalog;
  const node = (item: WireNode, route: string): CatNode => {
    const out: CatNode = { id: item.id, title: item.title, route };
    if (item.pali !== undefined) out.pali = item.pali;
    if (item.leafCount !== undefined) out.leafCount = item.leafCount;
    if (item.path) out.path = `texts/${route}.html`;
    if (item.children) out.children = item.children.map((child) => node(child, `${route}/${child.id}`));
    return out;
  };
  const collections: Collection[] = (wire.collections ?? []).map((col) => ({
    id: col.id,
    title: col.title,
    blurb: col.blurb,
    volumes: col.volumes.map((vol) => node(vol, `${col.id}/${vol.id}`)),
  }));
  return { title: wire.title ?? "", subtitle: wire.subtitle ?? "", collections };
}

type EarlyWindow = Window & { __catalogResponse?: Promise<Response> };

export async function loadCatalog(): Promise<Catalog> {
  if (cached) return cached;
  const early = typeof window !== "undefined" ? (window as EarlyWindow).__catalogResponse : undefined;
  const res = early ? await early : await fetch(dataUrl("catalog.json"));
  if (!res.ok) throw new Error("Không đọc được mục lục thư viện.");
  cached = hydrateCatalog(await res.json());
  return cached;
}

export function findCollection(cat: Catalog, id: string): Collection | undefined {
  return cat.collections.find((c) => c.id === id);
}

export function findVolume(col: Collection, id: string): CatNode | undefined {
  return col.volumes.find((v) => v.id === id);
}

/** Walk a node tree by the remaining route segments after collection/volume. */
export function findByRoute(root: CatNode, rest: string[]): CatNode | undefined {
  if (rest.length === 0) return root;
  let node: CatNode | undefined = root;
  for (const seg of rest) {
    node = node.children?.find((c) => c.id === seg);
    if (!node) return undefined;
  }
  return node;
}

const leavesCache = new WeakMap<CatNode, CatNode[]>();

export function leaves(node: CatNode): CatNode[] {
  const hit = leavesCache.get(node);
  if (hit) return hit;
  const own = node.path ? [node] : [];
  const out = own.concat((node.children ?? []).flatMap(leaves));
  leavesCache.set(node, out);
  return out;
}

export function leafIndex(volume: CatNode, route: string): number {
  return leaves(volume).findIndex((n) => n.route === route);
}

export function parentRoute(route: string): string {
  const parts = route.split("/").filter(Boolean);
  parts.pop();
  return parts.join("/");
}

export function crumbParts(route: string): string[] {
  const parts = route.split("/").filter(Boolean);
  return parts.map((_, i) => parts.slice(0, i + 1).join("/"));
}

export function countLeaves(node: CatNode): number {
  if (typeof node.leafCount === "number") return node.leafCount;
  return leaves(node).length;
}

export function displayTitle(node: CatNode): string {
  let t = node.title.replace(/^\d+\.\s+/, "");
  if (node.pali) t = t.replace(/\s*\([^)]+\)\s*$/, "").trim();
  return softenCaps(t);
}

/** Collected volumes store some headings in full capitals. Title-case those words for the chrome. */
function softenCaps(s: string): string {
  const letters = [...s].filter((ch) => /\p{L}/u.test(ch));
  if (letters.length < 4) return s;
  const up = letters.filter(
    (ch) => ch === ch.toLocaleUpperCase("vi") && ch !== ch.toLocaleLowerCase("vi"),
  ).length;
  if (up / letters.length < 0.55) return s;
  return s.replace(/\p{L}+/gu, (word) => {
    const chars = [...word];
    const wordUp = chars.filter(
      (ch) => ch === ch.toLocaleUpperCase("vi") && ch !== ch.toLocaleLowerCase("vi"),
    ).length;
    if (wordUp < chars.length) return word;
    if (/^[IVXLCDM]+$/.test(word)) return word;
    const lower = chars.map((ch) => ch.toLocaleLowerCase("vi"));
    return lower[0].toLocaleUpperCase("vi") + lower.slice(1).join("");
  });
}

export function displayNum(id: string): string {
  if (/^\d+[a-z]?$/i.test(id) || /^[ivxlcdm]+$/i.test(id)) return id;
  return "·";
}
