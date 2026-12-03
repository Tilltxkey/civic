// GET /api/og/:id → the image WhatsApp / Telegram / iMessage show in the link preview.
// Mirrors how X does it — author + text are NOT drawn on the image, they travel as og:title /
// og:description (see app/post/[id]/page.tsx) and the chat app prints them as real text:
//   • post has a picture → that picture, 1200×630 (large preview, text underneath)
//   • text-only post     → the author's avatar, always a clean circle (compact preview: avatar left, text right)
//   • missing / restricted post → neutral Civic card (nothing private leaks)
//
// Debug: every response carries an `X-Og-Path` header (photo | avatar | avatar-initial | neutral)
// so you can see in DevTools → Network which branch ran.
import { ImageResponse } from "next/og";
import fs from "node:fs";
import path from "node:path";
import {
  fetchPostWithImages, fetchAuthor, firstImageBuffer, imageToBuffer,
  displayName, isPublic,
} from "../../../lib/postData";

// UEH crest, inlined as a data URL so the card renderer needs no network fetch.
let LOGO: string | null = null;
try {
  const svg = fs.readFileSync(path.join(process.cwd(), "public", "logo.svg"));
  LOGO = `data:image/svg+xml;base64,${svg.toString("base64")}`;
} catch { /* card still renders without the crest */ }

const CACHE = { "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600" };

const W  = 1200;
const H  = 630;
const AV = 256;   // avatar canvas (< ~300 px → WhatsApp uses the compact "thumbnail on the left" layout)
const AD = 156;   // visible round avatar inside that canvas — smaller = closer to X's small avatar
// WhatsApp ignores og:image files larger than ~300 KB (it falls back to a tiny thumbnail or nothing).
const MAX_BYTES = 280_000;

const jpeg = (buf: Buffer, tag: string) =>
  new Response(new Uint8Array(buf), { headers: { ...CACHE, "Content-Type": "image/jpeg", "X-Og-Path": tag } });
const png = (buf: Buffer, tag: string) =>
  new Response(new Uint8Array(buf), { headers: { ...CACHE, "Content-Type": "image/png", "X-Og-Path": tag } });

/** Photo → 1200×630 JPEG under MAX_BYTES. */
async function buildShareImage(raw: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const open  = () => sharp(raw, { failOn: "none" }).rotate(); // .rotate() = apply EXIF orientation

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

/**
 * Profile photo → transparent 256×256 PNG holding a perfect circle of diameter AD.
 * The circular mask also removes the black corners baked into old circle-clipped JPEG avatars.
 */
async function circleAvatar(raw: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;
  const mask  = Buffer.from(
    `<svg width="${AD}" height="${AD}"><circle cx="${AD / 2}" cy="${AD / 2}" r="${AD / 2 - 2}" fill="#fff"/></svg>`,
  );
  const disc = await sharp(raw, { failOn: "none" }).rotate()
    .resize(AD, AD, { fit: "cover" })
    .ensureAlpha()
    .composite([{ input: mask, blend: "dest-in" }])
    .png()
    .toBuffer();
  return sharp({ create: { width: AV, height: AV, channels: 4, background: { r: 0, g: 0, b: 0, alpha: 0 } } })
    .composite([{ input: disc, gravity: "center" }])
    .png({ compressionLevel: 9 })
    .toBuffer();
}

/** Author avatar: round profile photo, or a round coloured initial when there is none. */
async function avatarResponse(profilePhoto: string | null, color: string, name: string): Promise<Response> {
  if (profilePhoto) {
    const buf = await imageToBuffer(profilePhoto);
    if (buf) {
      try { return png(await circleAvatar(buf), "avatar"); }
      catch (e) { console.error("og avatar failed:", e); } // fall through to the initial
    }
  }
  const res = new ImageResponse(
    (
      <div style={{ width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{
          width: AD, height: AD, borderRadius: AD, background: color, color: "#fff",
          display: "flex", alignItems: "center", justifyContent: "center", fontSize: 84, fontWeight: 700,
        }}>
          {(name[0] ?? "C").toUpperCase()}
        </div>
      </div>
    ),
    { width: AV, height: AV, headers: { ...CACHE, "X-Og-Path": "avatar-initial" } },
  );
  return res;
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const found  = await fetchPostWithImages(id);
  // Posts restricted to a faculty/class are treated like "not found" → neutral card.
  const post   = found && isPublic(found) ? found : null;

  if (post) {
    // Start both lookups together: the post photo and the author's avatar.
    const [raw, author] = await Promise.all([firstImageBuffer(post), fetchAuthor(post.author_id)]);

    // ── Post has a picture → large preview, like X with media ──
    if (raw) {
      try { return jpeg(await buildShareImage(raw), "photo"); }
      catch (e) { console.error("og photo failed:", e); } // fall through to the avatar
    }

    // ── Text-only post → avatar only; name, handle and text are sent as og:title / og:description ──
    return avatarResponse(author?.profile_photo ?? null, author?.avatar_color || "#c3353f", displayName(post));
  }

  // ── Missing / restricted post → neutral Civic card ──
  return new ImageResponse(
    (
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
      </div>
    ),
    { width: W, height: H, headers: { ...CACHE, "X-Og-Path": "neutral" } },
  );
}
