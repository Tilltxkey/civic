// GET /api/og/:id → the image WhatsApp / Telegram / iMessage show in the link preview.
// Mirrors how X does it — author + text are NOT drawn on the image, they travel as og:title /
// og:description (see app/post/[id]/page.tsx) and the chat app prints them as real text:
//   • post has a picture → that picture, 1200×630 (large preview, text underneath)
//   • text-only post     → the author's avatar: round photo on a solid colour tile (compact preview)
//   • missing / restricted post → neutral Civic card (nothing private leaks)
//
// Nothing here may hard-depend on `sharp` (native binary — it can fail on the host):
//   • avatar → rendered with ImageResponse (pure JS/WASM), sharp only used to shrink huge photos
//   • photo  → sharp when available; otherwise the original bytes are served as-is if small enough
//
// Debug: every response carries `X-Og-Path` (photo | photo-raw | avatar | avatar-initial | neutral)
// and `X-Og-Note` (what was found / why a fallback ran). Open /api/og/<postId> → DevTools → Network → Headers.
import { ImageResponse } from "next/og";
import type { ReactElement } from "react";
import fs from "node:fs";
import path from "node:path";
import {
  BASE, fetchPostWithImages, fetchAuthor, firstImageBuffer, imageToBuffer, sniffImage,
  displayName, isPublic,
} from "../../../lib/postData";

// UEH crest, inlined as a data URL so the card renderer needs no network fetch.
let LOGO: string | null = null;
try {
  const svg = fs.readFileSync(path.join(process.cwd(), "public", "logo.svg"));
  LOGO = `data:image/svg+xml;base64,${svg.toString("base64")}`;
} catch { /* card still renders without the crest */ }

const CACHE_OK    = "public, max-age=300, s-maxage=300, stale-while-revalidate=600";
const CACHE_SHORT = "public, max-age=60, s-maxage=60"; // fallbacks: retry soon

const W  = 1200;
const H  = 630;
const AV = 256;   // avatar canvas (< ~300 px → WhatsApp uses the compact "thumbnail on the left" layout)
const AD = 156;   // diameter of the round photo inside that canvas
// WhatsApp ignores og:image files larger than ~300 KB (it falls back to a tiny thumbnail or nothing).
const MAX_BYTES = 280_000;
const RAW_LIMIT = 290_000;

const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e)).slice(0, 120);
const noteHeader = (notes: string[]) => notes.join("; ").replace(/[^\x20-\x7E]/g, " ").slice(0, 300);
const hdr = (type: string, tag: string, notes: string[], ok = true) => ({
  "Content-Type": type,
  "Cache-Control": ok ? CACHE_OK : CACHE_SHORT,
  "X-Og-Path": tag,
  "X-Og-Note": noteHeader(notes),
});

// ── sharp, loaded lazily so a missing native binary can never take the whole route down ──
type SharpFn = (typeof import("sharp"))["default"];
let sharpCache: SharpFn | null | undefined;
let sharpError = "";
async function getSharp(): Promise<SharpFn | null> {
  if (sharpCache !== undefined) return sharpCache;
  try {
    const mod = await import("sharp");
    // CJS/ESM interop: depending on the bundler the function is `mod.default` or `mod` itself.
    sharpCache = (mod as { default?: SharpFn }).default ?? (mod as unknown as SharpFn);
  } catch (e) {
    sharpError = errMsg(e);
    sharpCache = null;
  }
  return sharpCache;
}

/** Render a React element to a PNG response. Awaiting the bytes means render errors are catchable. */
async function renderPng(el: ReactElement, w: number, h: number, tag: string, notes: string[], ok: boolean): Promise<Response> {
  const buf = await new ImageResponse(el, { width: w, height: h }).arrayBuffer();
  return new Response(buf, { headers: hdr("image/png", tag, notes, ok) });
}

/** Photo → 1200×630 JPEG under MAX_BYTES (needs sharp). */
async function buildShareImage(sharp: SharpFn, raw: Buffer): Promise<Buffer> {
  const open = () => sharp(raw, { failOn: "none" }).rotate(); // .rotate() = apply EXIF orientation

  // Header-only read (fast) to know the orientation-corrected shape.
  const meta = await sharp(raw, { failOn: "none" }).metadata();
  const swap = (meta.orientation ?? 1) >= 5;
  const iw = (swap ? meta.height : meta.width)  ?? 0;
  const ih = (swap ? meta.width  : meta.height) ?? 0;
  const ratio = ih ? iw / ih : 0;

  let base: Buffer;
  if (ratio >= 1.5 && ratio <= 2.4) {
    // Close to the card's 1.91:1 → a plain cover crop loses almost nothing.
    base = await open().resize(W, H, { fit: "cover" })
      .flatten({ background: "#ffffff" }).jpeg({ quality: 92 }).toBuffer();
  } else {
    // Portrait / square / panoramic → show the WHOLE photo over a blurred, darkened copy of itself.
    const bg = await open().resize(W, H, { fit: "cover" }).blur(30).modulate({ brightness: 0.6 })
      .flatten({ background: "#ffffff" }).jpeg({ quality: 80 }).toBuffer();
    const fg = await open().resize(W, H, { fit: "inside" })
      .flatten({ background: "#ffffff" }).jpeg({ quality: 92 }).toBuffer();
    base = await sharp(bg).composite([{ input: fg, gravity: "center" }]).jpeg({ quality: 92 }).toBuffer();
  }

  // Walk the quality down until the file is small enough for WhatsApp.
  let out = Buffer.alloc(0);
  for (const quality of [82, 72, 62, 52, 42]) {
    out = await sharp(base).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (out.length <= MAX_BYTES) break;
  }
  return out;
}

/** Post photo response, or null when no usable preview image can be produced. */
async function photoResponse(raw: Buffer, notes: string[]): Promise<Response | null> {
  const sharp = await getSharp();
  if (sharp) {
    try { return new Response(new Uint8Array(await buildShareImage(sharp, raw)), { headers: hdr("image/jpeg", "photo", notes) }); }
    catch (e) { notes.push("sharp-failed:" + errMsg(e)); }
  } else {
    notes.push("sharp-unavailable:" + sharpError);
  }

  // Fallback: no resizing possible → serve the stored bytes untouched if WhatsApp will accept them.
  const kind = sniffImage(raw);
  if ((kind === "jpeg" || kind === "png") && raw.length <= RAW_LIMIT) {
    notes.push("raw-passthrough");
    return new Response(new Uint8Array(raw), { headers: hdr(`image/${kind}`, "photo-raw", notes, false) });
  }
  notes.push(`photo-not-usable:${kind ?? "unknown"}:${raw.length}B`);
  return null;
}

/**
 * Profile photo → a data URL the renderer can always decode (verified JPEG/PNG), or null.
 * Re-encodes WebP/GIF to PNG and shrinks very large photos when sharp is available.
 */
async function avatarSrc(photo: string | null, notes: string[]): Promise<string | null> {
  if (!photo) { notes.push("no-profile-photo"); return null; }
  let s = photo.trim();
  if (s.startsWith("/")) s = BASE + s;

  const buf = await imageToBuffer(s);
  if (!buf) { notes.push("profile-photo-unreadable"); return null; }

  let kind = sniffImage(buf);
  let bytes = buf;
  const sharp = await getSharp();

  if (kind !== "jpeg" && kind !== "png") {
    if (!sharp) { notes.push(`profile-photo-format:${kind}`); return null; }
    try { bytes = await sharp(buf, { failOn: "none" }).png().toBuffer(); kind = "png"; }
    catch { notes.push("profile-photo-convert-failed"); return null; }
  } else if (sharp && buf.length > 300_000) {
    try { bytes = await sharp(buf, { failOn: "none" }).rotate().resize(400, 400, { fit: "cover" }).jpeg({ quality: 85 }).toBuffer(); kind = "jpeg"; }
    catch { /* keep the original */ }
  }
  return `data:image/${kind};base64,${bytes.toString("base64")}`;
}

const safeColor = (c: string | null | undefined) =>
  c && /^(#[0-9a-f]{3,8}|rgb|hsl)/i.test(c.trim()) ? c.trim() : "#c3353f";

/**
 * Author avatar: round photo with a white ring on a solid tile in the author's colour.
 * The tile is opaque on purpose — WhatsApp flattens transparent PNGs onto white (ugly in dark mode),
 * and the round crop also hides the black corners baked into old circle-clipped JPEG avatars.
 */
async function avatarResponse(photo: string | null, color: string | null, name: string, notes: string[]): Promise<Response> {
  const bg  = safeColor(color);
  const src = await avatarSrc(photo, notes);

  if (src) {
    try {
      return await renderPng(
        <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center", background: bg }}>
          <div style={{
            width: AD + 12, height: AD + 12, borderRadius: AD + 12, background: "rgba(255,255,255,0.95)",
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={src} width={AD} height={AD} alt="" style={{ width: AD, height: AD, borderRadius: AD, objectFit: "cover" }} />
          </div>
        </div>,
        AV, AV, "avatar", notes, true,
      );
    } catch (e) {
      notes.push("avatar-render-failed:" + errMsg(e));
    }
  }

  // No photo (or it couldn't be decoded): coloured tile with the initial.
  return renderPng(
    <div style={{
      width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
      background: bg, color: "#fff", fontSize: 128, fontWeight: 700,
    }}>
      {(name[0] ?? "C").toUpperCase()}
    </div>,
    AV, AV, "avatar-initial", notes, false,
  );
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const notes: string[] = [];

  const found = await fetchPostWithImages(id);
  // Posts restricted to a faculty/class are treated like "not found" → neutral card.
  const post  = found && isPublic(found) ? found : null;
  if (!found) notes.push("post-not-found");
  else if (!post) notes.push("post-restricted");

  if (post) {
    notes.push(`imgs=${post.imgs?.length ?? 0}`);

    // Start both lookups together: the post photo and the author's avatar.
    const [raw, author] = await Promise.all([firstImageBuffer(post), fetchAuthor(post.author_id)]);
    notes.push(`raw=${raw ? raw.length + "B" : "none"}`, author ? "author=ok" : "author=none");

    // ── Post has a picture → large preview, like X with media ──
    if (raw) {
      const res = await photoResponse(raw, notes);
      if (res) return res;
    }

    // ── Text-only post (or photo unusable) → avatar; name, handle and text travel as og:title / og:description ──
    return avatarResponse(author?.profile_photo ?? null, author?.avatar_color ?? null, displayName(post), notes);
  }

  // ── Missing / restricted post → neutral Civic card ──
  return renderPng(
    <div style={{
      width: "100%", height: "100%", display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center", background: "#ffffff",
    }}>
      {LOGO && (
        // eslint-disable-next-line @next/next/no-img-element
        <img src={LOGO} height={160} width={129} alt="" />
      )}
      <div style={{ display: "flex", fontSize: 84, fontWeight: 700, color: "#c3353f", marginTop: 28 }}>Civic</div>
      <div style={{ display: "flex", fontSize: 36, color: "#6B6A64", marginTop: 12 }}>Le campus étudiant</div>
    </div>,
    W, H, "neutral", notes, false,
  );
}
