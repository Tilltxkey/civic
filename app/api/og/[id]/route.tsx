// GET /api/og/:id → 1200×630 share card for a post (used when the post has no public image).
import { ImageResponse } from "next/og";
import fs from "node:fs";
import path from "node:path";
import { fetchPostWithImages, fetchAuthor, firstImageBuffer, displayName, displayHandle, snippet } from "../../../lib/postData";

// UEH crest, inlined as a data URL so the card renderer needs no network fetch.
let LOGO: string | null = null;
try {
  const svg = fs.readFileSync(path.join(process.cwd(), "public", "logo.svg"));
  LOGO = `data:image/svg+xml;base64,${svg.toString("base64")}`;
} catch { /* card still renders without the crest */ }

const HEADERS = { "Cache-Control": "public, max-age=300, s-maxage=300, stale-while-revalidate=600" };

export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const post   = await fetchPostWithImages(id);

  // ── Post has a picture → serve it like X does (1200×630 JPEG, small enough for WhatsApp) ──
  const raw = post ? await firstImageBuffer(post) : null;
  if (raw) {
    try {
      const sharp = (await import("sharp")).default;
      const jpeg  = await sharp(raw).rotate()
        .resize(1200, 630, { fit: "cover", position: "attention" })
        .jpeg({ quality: 82, mozjpeg: true })
        .toBuffer();
      return new Response(new Uint8Array(jpeg), { headers: { ...HEADERS, "Content-Type": "image/jpeg" } });
    } catch (e) {
      console.error("og image resize failed:", e); // fall through to the generated card
    }
  }

  // ── Otherwise → generated card ──
  const author = post ? await fetchAuthor(post.author_id) : null;

  const name   = post ? displayName(post)   : "Civic";
  const handle = post ? displayHandle(post) : "";
  const body   = post ? snippet(post.body, 260) : "Le campus étudiant";
  const photo  = author?.profile_photo || null;
  const color  = author?.avatar_color || "#c3353f";
  const AV     = 104;

  return new ImageResponse(
    (
      <div style={{
        width: "100%", height: "100%", display: "flex", flexDirection: "column",
        justifyContent: "space-between", background: "#ffffff", padding: 60,
      }}>
        <div style={{ display: "flex", alignItems: "center" }}>
          {photo ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={photo} width={AV} height={AV} alt="" style={{ borderRadius: AV, objectFit: "cover" }} />
          ) : (
            <div style={{
              width: AV, height: AV, borderRadius: AV, background: color, color: "#fff",
              display: "flex", alignItems: "center", justifyContent: "center", fontSize: 48, fontWeight: 700,
            }}>
              {(name[0] ?? "C").toUpperCase()}
            </div>
          )}
          <div style={{ display: "flex", flexDirection: "column", marginLeft: 28 }}>
            <div style={{ display: "flex", fontSize: 46, fontWeight: 700, color: "#111110" }}>{name}</div>
            <div style={{ display: "flex", fontSize: 30, color: "#6B6A64", marginTop: 4 }}>{handle}</div>
          </div>
        </div>

        <div style={{
          display: "flex", fontSize: body.length > 140 ? 42 : 54, lineHeight: 1.35,
          color: "#111110", maxHeight: 330, overflow: "hidden",
        }}>
          {body}
        </div>

        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between" }}>
          <div style={{ display: "flex", alignItems: "center" }}>
            {LOGO && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={LOGO} height={72} width={58} alt="" style={{ marginRight: 18 }} />
            )}
            <div style={{ display: "flex", fontSize: 38, fontWeight: 700, color: "#c3353f" }}>Civic</div>
          </div>
          <div style={{ display: "flex", fontSize: 26, color: "#B8B6AF" }}>civicfdse.vercel.app</div>
        </div>
      </div>
    ),
    { width: 1200, height: 630, headers: HEADERS },
  );
}
