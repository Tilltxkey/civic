// GET /api/icon/:name → the app icon, drawn from public/logo.svg.
//
// White crest on the brand red, slightly zoomed and slightly bolder than the original (red-on-white)
// artwork so it stays readable at phone-icon sizes. next.config.ts rewrites the usual icon URLs
// (/icon-192.png, /icon-512.png, /icon-maskable-512.png, /apple-touch-icon.png, /favicon.ico) to this route,
// so manifest.json and layout.tsx keep pointing at the same paths.
//
// To tweak the look, change the constants below:
//   STROKE  → boldness (0 = original line weight; ~2.4 = "a bit bolder"; > 3.5 starts to clog the details)
//   crest   → zoom, as a share of the icon's height (per icon below)
import { ImageResponse } from "next/og";
import fs from "node:fs";
import path from "node:path";

const RED    = "#c3353f";                 // same as theme_color in manifest.json
const STROKE = 2.4;
const ASPECT = 163.53 / 205.11;           // width / height of the crest's viewBox

type Spec = { size: number; crest: number };
const ICONS: Record<string, Spec> = {
  "48":       { size: 48,  crest: 0.80 }, // favicon
  "192":      { size: 192, crest: 0.70 }, // Android / manifest, purpose "any"
  "512":      { size: 512, crest: 0.70 },
  // Android crops maskable icons to a circle/squircle: keep the crest inside the central safe zone.
  "maskable": { size: 512, crest: 0.58 },
  "apple":    { size: 180, crest: 0.68 }, // iOS rounds the corners itself and needs an opaque background
};

// Crest recoloured white + outlined, as a data URL so the renderer needs no network fetch.
let LOGO: string | null = null;
try {
  const raw = fs.readFileSync(path.join(process.cwd(), "public", "logo.svg"), "utf8");
  const white = raw
    .replace(/<metadata>[\s\S]*?<\/metadata>/, "") // drop the large embedded C2PA blob
    .replace(
      /\.cls-2\s*\{[^}]*\}/,
      `.cls-2 { fill: #ffffff; stroke: #ffffff; stroke-width: ${STROKE}; stroke-linejoin: round; }`,
    );
  LOGO = `data:image/svg+xml;base64,${Buffer.from(white).toString("base64")}`;
} catch { /* falls back to a plain "C" below */ }

export async function GET(_req: Request, { params }: { params: Promise<{ name: string }> }) {
  const { name } = await params;
  const spec = ICONS[name];
  if (!spec) return new Response("Unknown icon", { status: 404 });

  const h = Math.round(spec.size * spec.crest);
  const w = Math.round(h * ASPECT);

  return new ImageResponse(
    (
      <div style={{
        width: "100%", height: "100%", display: "flex",
        alignItems: "center", justifyContent: "center", background: RED,
      }}>
        {LOGO ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={LOGO} width={w} height={h} alt="" />
        ) : (
          <div style={{ display: "flex", color: "#fff", fontSize: Math.round(spec.size * 0.55), fontWeight: 700 }}>C</div>
        )}
      </div>
    ),
    {
      width: spec.size,
      height: spec.size,
      headers: { "Cache-Control": "public, max-age=86400, s-maxage=604800, stale-while-revalidate=86400" },
    },
  );
}
