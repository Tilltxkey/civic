// GET /api/og/:id → the image WhatsApp / Telegram / iMessage show on the LEFT of the link preview.
//
// Same image for every post: the Civic crest, centred on white, no text.
// The right-hand side of the preview is plain text and comes from the page's meta tags
// (see app/post/[id]/page.tsx):   "Nom Prénom (@handle) sur Civic"  ·  post text  ·  domain.
//
// Why a constant image: no database lookup, no photo to download or resize, no `sharp` —
// nothing that can time out or fail while the chat app is fetching the preview.
import { ImageResponse } from "next/og";
import fs from "node:fs";
import path from "node:path";

// UEH crest, inlined as a data URL so the renderer needs no network fetch.
let LOGO: string | null = null;
try {
  const svg = fs.readFileSync(path.join(process.cwd(), "public", "logo.svg"));
  LOGO = `data:image/svg+xml;base64,${svg.toString("base64")}`;
} catch { /* falls back to a plain red tile below */ }

// < ~300 px wide → WhatsApp uses the compact layout (thumbnail on the left, text on the right).
const SIZE = 256;

export async function GET() {
  return new ImageResponse(
    (
      <div style={{
        width: "100%", height: "100%", display: "flex",
        alignItems: "center", justifyContent: "center", background: "#ffffff",
      }}>
        {LOGO ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={LOGO} width={142} height={176} alt="" />
        ) : (
          <div style={{
            width: 150, height: 150, borderRadius: 150, background: "#c3353f", color: "#fff",
            display: "flex", alignItems: "center", justifyContent: "center", fontSize: 96, fontWeight: 700,
          }}>
            C
          </div>
        )}
      </div>
    ),
    {
      width: SIZE,
      height: SIZE,
      headers: { "Cache-Control": "public, max-age=3600, s-maxage=86400" },
    },
  );
}
