# CLAUDE.md — Civic (UEH student platform)

> Read this first. It summarises what the project is, how it is built, the decisions already taken, and what is still open.

## What this is
**Civic** is a mobile-first student platform for the **UEH** (Université d'État d'Haïti, FDSE faculty): social feed, posts with images, comments, DMs, elections, student verification (ID badge photo + admin approval).
- Installed as a **PWA** (Chrome "Install app"). Plan: wrap it as an Android app (see "Android / Play Store").
- Live at **https://civicueh.vercel.app** (Vercel). Local dev: `npm run dev` → http://localhost:3000.
- **UI language: French.** The owner writes in French/English mixed; answer in the language of his latest message.

## Stack
- **Next.js (App Router) + TypeScript** (check `package.json` for exact versions), deployed on Vercel.
- **Supabase** as backend, queried through PostgREST (`fetch` in `app/lib/postData.ts`, client calls in `app/components/db.ts`). Keys live in `.env.local` — never print or commit them.
- Mostly **inline styles** + theme tokens from `useC()` (`app/components/tokens`); accent colour token is `C.gold`. Fonts via CSS vars (`--f-sans`, `--f-mono`).
- `sharp` is used server-side for image processing; `next/og` `ImageResponse` for generated images.
- Source files use **CRLF** line endings.

## Map of the code
| Path | Role |
|---|---|
| `app/components/AuthFlow.tsx` | Sign-up / sign-in flow, ID-badge step, `ProcessingScreen` (verification animation), biometric setup |
| `app/components/PhotoCropper.tsx` | Full-screen crop tool (see below) |
| `app/components/CommunityTab.tsx` | Feed, composer, `PostCard`, `PostDetail`, `ImgGrid`, `ImageViewer`, WhatsApp share (~3,500 lines — grep, don't read whole) |
| `app/components/db.ts` | Supabase types/helpers (`DBPost`, `postToDb`, `loadPosts`, `uploadPostImage`…) |
| `app/post/[id]/page.tsx` (+ `OpenInApp.tsx`) | Public share page: Open Graph metadata for link previews |
| `app/api/og/[id]/route.tsx` | Share image for a post |
| `app/lib/postData.ts` | Server-side post/author fetch, `displayName`, `displayHandle`, `snippet`, `isPublic`, `imageToBuffer` |
| `middleware.ts` | `/post/:id`: crawlers get the OG page, humans are redirected to the SPA (`/?post=…`) |
| `app/layout.tsx` | Global metadata, icons, OG defaults |
| `public/` | `manifest.json`, `sw.js` (push + offline fallback), `offline.html`, `.well-known/assetlinks.json`, icons, `logo.svg`, `og-default.png` |

## Data facts (do not get these wrong)
- `civique_posts` columns used: `id, author_id, author_nom, author_prenom, author_tag, author_color, author_badge, body, imgs, …` and optionally `audience` (`"everyone"` or a restricted audience). **There is NO `author_handle` column.**
  - Selecting an unknown column makes PostgREST reject the whole request → `fetchPost` returns `null` → every shared link showed the generic "Civic" card. This was a real bug; only select columns that exist.
- Handle is derived, not stored: `@nom.prenom` lowercased, accents stripped, spaces → dots (same rule in `dbToAuthor` and `displayHandle`).
- Post images: uploaded to Supabase Storage (public URL); falls back to base64 data URL if upload fails. Old posts may still hold base64.
- Old profile photos are circle-clipped **JPEGs with black corners baked in** — any avatar output must re-mask to a real circle.
- Max 4 images per post (`maxImgs`).

## Features already built (and the decisions behind them)
1. **Photo cropper** (`PhotoCropper.tsx`, used in AuthFlow step 2 for the ID badge): whole photo visible, resizable frame (corners; edges in free mode), drag to move, presets Libre / Carte / 4:3 / A4 + portrait/landscape flip, rotate 90°, reset, edge snapping, rule-of-thirds grid while dragging, live size readout, exports JPEG up to 1600 px. After cropping, a "Recadrer" button lets the user re-crop. A `"square"` mode exists (circle, 1:1) but is unused.
2. **ProcessingScreen animations**: constant-speed spinning arc (never stops/snaps), icon layers cross-fade, step indicators are layered (spinner → gold fill → self-drawing check), all text blocks reserve space so nothing shifts. Keyframes are namespaced `pcSpin / pcHalo / pcBreathe`.
3. **Link previews** — final design: **left = Civic crest on white (no text), right = plain text** from the page's meta tags (`og:title` = `Nom Prénom (@nom.prenom) sur Civic`, `og:description` = post text, then the domain). `/api/og/[id]` returns the SAME 256×256 logo tile for every post and never touches the database.
   - History: we tried the author's avatar and the post's own photo as the preview image (with `sharp`, then `ImageResponse`). They were unreliable in production (native `sharp` binary, slow base64 downloads, WhatsApp's short fetch timeout, avatar-colour tile backgrounds) and previews often came out with no image. The constant logo removes every one of those failure points.
   - `app/lib/postData.ts` still contains the unused photo/avatar helpers (`fetchPostWithImages`, `fetchAuthor`, `imageToBuffer`, `sniffImage`, `normalizeImgs`) in case rich previews come back later.
   - Title falls back to plain "Civic / Le campus étudiant" when the post is missing OR restricted (`isPublic()` gate — nothing private leaks).
   - WhatsApp builds a preview once, when the link is sent, and caches it per URL → test with a freshly shared link (or add `?v=N`). WhatsApp cannot reach `localhost`.
4. **Feed images, X-style** (`ImgGrid` + `ImageViewer` in CommunityTab): 1 image at natural ratio (clamped 4:5 → 2.4:1, max 520 px high, ratio cache to avoid layout jumps); 2 = side by side; 3 = one large + two stacked; 4 = 2×2; all inside a 16:9 frame with 16 px radius. Tapping opens a lightbox straight from the feed (swipe between images, swipe up/down to dismiss, counter, arrows on desktop). `ImgGrid` owns its viewer; the viewer root calls `stopPropagation` so closing never opens the post underneath.
5. **PWA**: `manifest.json` (name/short_name **"UEH"**, with `id`, `start_url`, `scope`, `display: standalone`, `orientation`, categories, 192/512/maskable icons). `sw.js` has push handlers, network-first fetch, and an offline fallback page (`offline.html`, cache `civic-cache-v3`). **App icon**: white crest on brand red (`#c3353f`), slightly zoomed and bolder. It is generated by `app/api/icon/[name]/route.tsx` from `public/logo.svg` (constants `STROKE` and per-icon `crest` control boldness/zoom); `next.config.ts` rewrites `/icon-192.png`, `/icon-512.png`, `/icon-maskable-512.png`, `/apple-touch-icon.png` and `/favicon.ico` to it, so the old files in `public/` are no longer served.

## Android / Play Store plan (not done yet)
- Route chosen: **Trusted Web Activity** wrapping the live PWA (PWABuilder or `npx @bubblewrap/cli init --manifest=https://civicueh.vercel.app/manifest.json`). Output `.aab` for Play, `.apk` for direct install. Android only.
- `public/.well-known/assetlinks.json` is a **placeholder**: package name `app.vercel.civicueh.twa` (permanent once published — decide before first upload; it does not need to match the domain) and two `REPLACE_WITH_…` SHA-256 fingerprints (Play App Signing key + upload key). Must be deployed on Vercel to take effect.
- A custom domain is **not required**; changing the site address later means shipping a new build.
- Play requirements to plan for: developer account (one-time fee); **closed test with 12 testers for 14 days** if it is a personal account created after 13 Nov 2023 (organisation accounts skip it but need a D-U-N-S number); privacy policy URL, Data safety form, **in-app account deletion**, **report/block tools for user content** (posts + DMs); ID-badge photos are sensitive data and must be declared. Store listing needs screenshots, 512 px icon, 1024×500 banner.
- Android **developer verification** is rolling out (from 30 Sep 2026 in Brazil/Indonesia/Singapore/Thailand, global in 2027): even sideloaded APKs will eventually require a verified developer.
- Risk: naming the Play listing "UEH" can be rejected as impersonation without written authorisation from the university/faculty; safer title "Civic" + subtitle "pour les étudiants de l'UEH".

## Open items / ideas
- Test real WhatsApp previews on the deployed site (photo post, text post, restricted post).
- Pinch / double-tap zoom in `ImageViewer`.
- Fill in `assetlinks.json` fingerprints; decide the package name.
- Privacy policy page, account deletion, report/block UI (Play requirements).
- Clean up `layout.tsx` metadata title/description if the product name should be "UEH" instead of "Civic" in tabs and link previews.

## Working agreements for Claude
- Use the **Filesystem MCP tools** (allowed directory: `C:\Users\betas\civic with github fetch\civic`). `CommunityTab.tsx` is too large to read in one go — pull it to a scratch copy and `grep`/`sed` it, then edit with exact-match `edit_file`.
- Claude **cannot run or deploy the app**: say clearly what was not tested.
- Keep UI text in French, keep the existing inline-style + `useC()` approach, no new dependencies unless clearly needed.
- Don't touch `.env.local`; never echo secrets.
- Prefer small, reviewable edits; remove dead code you orphan (unused props/imports).
