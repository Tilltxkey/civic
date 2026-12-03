// Server-side helpers shared by the post share page and the OG image route.

export const BASE = "https://civicfdse.vercel.app";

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

// NOTE: only select columns that really exist on civique_posts (see DBPost in components/db.ts).
// Asking PostgREST for an unknown column (e.g. the old `author_handle`) makes the WHOLE request
// fail, which made every shared link fall back to the generic "Civic" card.
const POST_COLS = "id,author_id,author_nom,author_prenom,body";

// `audience` comes from an optional migration — if the column is missing we retry without it.
async function fetchPostRow(id: string, extra: string, cache?: RequestInit): Promise<PostRow | null> {
  const q = (cols: string) => `civique_posts?id=eq.${encodeURIComponent(id)}&select=${cols}&limit=1`;
  return (await sb<PostRow>(q(`${POST_COLS},audience${extra}`), cache))
      ?? (await sb<PostRow>(q(`${POST_COLS}${extra}`), cache));
}

/** Light fetch (no images) — for page metadata. */
export const fetchPost = (id: string) => fetchPostRow(id, "");

/** Includes imgs — never cached by Next's data cache. */
export const fetchPostWithImages = (id: string) => fetchPostRow(id, ",imgs", { cache: "no-store" });

/** Posts limited to a faculty / class must not leak their content into public link previews. */
export const isPublic = (p: PostRow) => !p.audience || p.audience === "everyone";

export const fetchAuthor = (authorId: string) =>
  sb<AuthorRow>(`civique_users?id=eq.${encodeURIComponent(authorId)}&select=profile_photo,avatar_color&limit=1`, { cache: "no-store" });

/** data: URL or http(s) URL → bytes (null if it can't be read). Remote fetches time out after 5 s. */
export async function imageToBuffer(u: string): Promise<Buffer | null> {
  try {
    const m = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(u);
    if (m) return Buffer.from(m[1], "base64");
    if (/^https?:\/\//i.test(u)) {
      const r = await fetch(u, { signal: AbortSignal.timeout(5000) });
      if (r.ok) return Buffer.from(await r.arrayBuffer());
    }
  } catch { /* unreadable or timed out */ }
  return null;
}

/** First usable image of a post, as bytes. */
export async function firstImageBuffer(p: PostRow): Promise<Buffer | null> {
  for (const u of p.imgs ?? []) {
    const buf = await imageToBuffer(u);
    if (buf) return buf;
  }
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
