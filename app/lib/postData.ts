// Server-side helpers shared by the post share page and the OG image route.

export const BASE = "https://civicfdse.vercel.app";

export interface PostRow {
  id:            string;
  author_id:     string;
  author_nom:    string;
  author_prenom: string;
  author_handle: string;
  body:          string;
  imgs?:         string[] | null;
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

const POST_COLS = "id,author_id,author_nom,author_prenom,author_handle,body";

/** Light fetch (no images) — for page metadata. */
export const fetchPost = (id: string) =>
  sb<PostRow>(`civique_posts?id=eq.${encodeURIComponent(id)}&select=${POST_COLS}&limit=1`);

/** Includes imgs (can be several MB of base64) — never cached by Next's data cache. */
export const fetchPostWithImages = (id: string) =>
  sb<PostRow>(`civique_posts?id=eq.${encodeURIComponent(id)}&select=${POST_COLS},imgs&limit=1`, { cache: "no-store" });

export const fetchAuthor = (authorId: string) =>
  sb<AuthorRow>(`civique_users?id=eq.${encodeURIComponent(authorId)}&select=profile_photo,avatar_color&limit=1`, { cache: "no-store" });

/** Decode the first usable image of a post (base64 data URL or http URL) into bytes. */
export async function firstImageBuffer(p: PostRow): Promise<Buffer | null> {
  for (const u of p.imgs ?? []) {
    try {
      const m = /^data:image\/[a-z0-9.+-]+;base64,(.+)$/i.exec(u);
      if (m) return Buffer.from(m[1], "base64");
      if (/^https?:\/\//i.test(u)) {
        const r = await fetch(u);
        if (r.ok) return Buffer.from(await r.arrayBuffer());
      }
    } catch { /* try next image */ }
  }
  return null;
}

export function displayName(p: PostRow): string {
  return `${p.author_nom ?? ""} ${p.author_prenom ?? ""}`.trim();
}

export function displayHandle(p: PostRow): string {
  const raw = (p.author_handle ?? "").trim();
  if (raw) return raw.startsWith("@") ? raw : `@${raw}`;
  return "@" + displayName(p).toLowerCase().replace(/\s+/g, "");
}

/** Single-line, trimmed body suitable for og:description. */
export function snippet(body: string, max = 200): string {
  const flat = (body ?? "").replace(/\s+/g, " ").trim();
  return flat.length > max ? flat.slice(0, max - 1).trimEnd() + "…" : flat;
}
