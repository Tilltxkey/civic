// Server-side helpers shared by the post share page and the OG image route.

export const BASE = "https://civicueh.vercel.app";

export interface PostRow {
  id:            string;
  author_id:     string;
  author_nom:    string;
  author_prenom: string;
  body:          string;
  imgs?:         string[] | null;
  audience?:     string | null;   // "everyone" | "faculty:X" | "class:…" — only "everyone" may be previewed publicly
}

export interface AuthorRow {
  profile_photo: string | null;
  avatar_color:  string | null;
}

async function sb<T>(path: string, cache: RequestInit = { next: { revalidate: 60 } }): Promise<T | null> {
  try {
    const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY!;
    const res = await fetch(`${process.env.NEXT_PUBLIC_SUPABASE_URL}/rest/v1/${path}`, {
      headers: { apikey: key, Authorization: `Bearer ${key}` },
      ...cache,
    });
    if (!res.ok) return null;
    const rows = await res.json();
    return Array.isArray(rows) && rows.length > 0 ? (rows[0] as T) : null;
  } catch {
    return null;
  }
}

/**
 * `imgs` is stored as a list of base64 data URLs / Storage URLs, e.g. ["data:image/jpeg;base64,/9j/4AAQ…", …].
 * Depending on the column type PostgREST hands it back as a real array OR as a JSON *string* —
 * iterating a string would walk it character by character and never find an image, so always normalise.
 */
export function normalizeImgs(v: unknown): string[] {
  if (Array.isArray(v)) return v.filter((x): x is string => typeof x === "string" && x.length > 0);
  if (typeof v === "string") {
    const s = v.trim();
    if (!s) return [];
    if (s.startsWith("[")) {
      try { return normalizeImgs(JSON.parse(s)); } catch { return []; }
    }
    if (/^(data:image\/|https?:\/\/)/i.test(s)) return [s];
  }
  return [];
}

// NOTE: only select columns that really exist on civique_posts (see DBPost in components/db.ts).
// Asking PostgREST for an unknown column (e.g. the old `author_handle`) makes the WHOLE request
// fail, which made every shared link fall back to the generic "Civic" card.
const POST_COLS = "id,author_id,author_nom,author_prenom,body";

// `audience` comes from an optional migration — if the column is missing we retry without it.
async function fetchPostRow(id: string, extra: string, cache?: RequestInit): Promise<PostRow | null> {
  const q = (cols: string) => `civique_posts?id=eq.${encodeURIComponent(id)}&select=${cols}&limit=1`;
  const row = (await sb<PostRow>(q(`${POST_COLS},audience${extra}`), cache))
           ?? (await sb<PostRow>(q(`${POST_COLS}${extra}`), cache));
  if (row && extra.includes("imgs")) row.imgs = normalizeImgs((row as { imgs?: unknown }).imgs);
  return row;
}

/** Light fetch (no images) — for page metadata. Never cached: a "not found" answer must not stick for a post that was just published. */
export const fetchPost = (id: string) => fetchPostRow(id, "", { cache: "no-store" });

/** Includes imgs — never cached by Next's data cache. */
export const fetchPostWithImages = (id: string) => fetchPostRow(id, ",imgs", { cache: "no-store" });

/** Posts limited to a faculty / class must not leak their content into public link previews. */
export const isPublic = (p: PostRow) => !p.audience || p.audience === "everyone";

export const fetchAuthor = (authorId: string) =>
  sb<AuthorRow>(`civique_users?id=eq.${encodeURIComponent(authorId)}&select=profile_photo,avatar_color&limit=1`, { cache: "no-store" });

/** data: URL, bare base64 or http(s) URL → bytes (null if it can't be read). Remote fetches time out after 5 s. */
export async function imageToBuffer(u: string): Promise<Buffer | null> {
  try {
    if (u.startsWith("data:image/")) {
      const i = u.indexOf(";base64,");
      return i > 0 ? Buffer.from(u.slice(i + 8), "base64") : null;
    }
    if (/^https?:\/\//i.test(u)) {
      const r = await fetch(u, { signal: AbortSignal.timeout(5000) });
      return r.ok ? Buffer.from(await r.arrayBuffer()) : null;
    }
    // Bare base64 without the data: prefix
    if (u.length > 200 && /^[A-Za-z0-9+/=\r\n]+$/.test(u)) return Buffer.from(u, "base64");
  } catch { /* unreadable or timed out */ }
  return null;
}

/** First usable image of a post, as bytes. */
export async function firstImageBuffer(p: PostRow): Promise<Buffer | null> {
  for (const u of p.imgs ?? []) {
    const buf = await imageToBuffer(u);
    if (buf && sniffImage(buf)) return buf;
  }
  return null;
}

/** Identify an image from its first bytes (null = not a format we know). */
export function sniffImage(b: Buffer): "jpeg" | "png" | "webp" | "gif" | null {
  if (b.length < 12) return null;
  if (b[0] === 0xff && b[1] === 0xd8) return "jpeg";
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return "png";
  if (b.toString("ascii", 0, 4) === "RIFF" && b.toString("ascii", 8, 12) === "WEBP") return "webp";
  if (b.toString("ascii", 0, 3) === "GIF") return "gif";
  return null;
}

export function displayName(p: PostRow): string {
  return `${p.author_nom ?? ""} ${p.author_prenom ?? ""}`.trim();
}

/** Same rule as dbToAuthor() in CommunityTab: @nom.prenom, lowercase, no accents. */
export function displayHandle(p: PostRow): string {
  return `@${((p.author_nom ?? "") + "." + (p.author_prenom ?? ""))
    .toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, ".")}`;
}

/** Single-line, trimmed body suitable for og:description. */
export function snippet(body: string, max = 200): string {
  const flat = (body ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max - 1).trimEnd() + "…" : flat;
}
