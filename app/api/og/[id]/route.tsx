// GET /api/og/:id → the image WhatsApp / Telegram / iMessage show in the link preview.
// Mirrors how X does it — author + text are NOT drawn on the image, they travel as og:title /
// og:description (see app/post/[id]/page.tsx) and the chat app prints them as real text:
//   • post has a picture → that picture, 1200×630 (large preview, text underneath)
//   • text-only post     → the author's avatar, small + square (compact preview: avatar left, text right)
//   • missing / restricted post → neutral Civic card (nothing private leaks)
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

const HEADERS = { "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600" };

const W  = 1200;
const H  = 630;
const AV = 256; // under ~300 px wide, WhatsApp switches to the compact "thumbnail on the left" layout
// WhatsApp ignores og:image files larger than ~300 KB (it falls back to a tiny thumbnail or nothing).
const MAX_BYTES = 280_000;

/** Photo → 1200×630 JPEG under MAX_BYTES. */
async function buildShareImage(raw: Buffer): Promise<Buffer> {
  const sharp = (await import("sharp")).default;

  // Apply EXIF orientation first so width/height are what the user actually sees.
  const { data: upright, info } = await sharp(raw).rotate().toBuffer({ resolveWithObject: true });
  const ratio = info.width / info.height;

  let base: Buffer;
  if (ratio >= 1.5 && ratio <= 2.4) {
    // Close to the card's 1.91:1 → a normal smart crop loses almost nothing.
    base = await sharp(upright).resize(W, H, { fit: "cover", position: "attention" }).toBuffer();
  } else {
    // Portrait / square / panoramic → show the WHOLE photo over a blurred, darkened copy of itself.
    const bg = await sharp(upright).resize(W, H, { fit: "cover" }).blur(30).modulate({ brightness: 0.6 }).toBuffer();
    const fg = await sharp(upright).resize(W, H, { fit: "inside" }).toBuffer();
    base = await sharp(bg).composite([{ input: fg, gravity: "center" }]).toBuffer();
  }

  // Walk the quality down until the file is small enough for WhatsApp.
  let out = Buffer.alloc(0);
  for (const quality of [82, 72, 62, 52, 42]) {
    out = await sharp(base).jpeg({ quality, mozjpeg: true }).toBuffer();
    if (out.length <= MAX_BYTES) break;
  }
  return out;
}

/** Author avatar as a small square image (profile photo if any, else coloured initial). */
async function avatarResponse(profilePhoto: string | null, color: string, name: string): Promise<Response> {
  if (profilePhoto) {
    const buf = await imageToBuffer(profilePhoto);
    if (buf) {
      try {
        const sharp = (await import("sharp")).default;
        const jpeg  = await sharp(buf).rotate()
          .resize(AV, AV, { fit: "cover", position: "attention" })
          .jpeg({ quality: 85, mozjpeg: true })
          .toBuffer();
        return new Response(new Uint8Array(jpeg), { headers: { ...HEADERS, "Content-Type": "image/jpeg" } });
      } catch (e) {
        console.error("og avatar resize failed:", e); // fall through to the initial
      }
    }
  }
  return new ImageResponse(
    (
      <div style={{
        width: "100%", height: "100%", display: "flex", alignItems: "center", justifyContent: "center",
        background: color, color: "#fff", fontSize: 130, fontWeight: 700,
      }}>
        {(name[0] ?? "C").toUpperCase()}
      </div>
    ),
    { width: AV, height: AV, headers: HEADERS },
  );
}

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const found  = await fetchPostWithImages(id);
  // Posts restricted to a faculty/class are treated like "not found" → neutral card.
  const post   = found && isPublic(found) ? found : null;

  if (post) {
    // ── Post has a picture → large preview, like X with media ──
    const raw = await firstImageBuffer(post);
    if (raw) {
      try {
        const jpeg = await buildShareImage(raw);
        return new Response(new Uint8Array(jpeg), { headers: { ...HEADERS, "Content-Type": "image/jpeg" } });
      } catch (e) {
        console.error("og image build failed:", e); // fall through to the avatar
      }
    }

    // ── Text-only post → avatar only; name, handle and text are sent as og:title / og:description ──
    const author = await fetchAuthor(post.author_id);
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
    { width: W, height: H, headers: HEADERS },
  );
}
