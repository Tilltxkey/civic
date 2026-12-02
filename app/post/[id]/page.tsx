// app/post/[id]/page.tsx
// Public share URL for a post. Crawlers (WhatsApp, X, Telegram…) read the Open Graph
// tags below; real users are bounced into the app at /?post=<id>.
import type { Metadata } from "next";
import { BASE, fetchPostWithImages, displayName, displayHandle, snippet, isPublic } from "../../lib/postData";
import OpenInApp from "./OpenInApp";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const found  = await fetchPostWithImages(id);
  // Posts limited to a faculty/class never expose their content in a public preview.
  const post   = found && isPublic(found) ? found : null;

  // Same pattern as X: "Name (@handle) on X" + the post text as description.
  // WhatsApp prints these two as real text next to / under the image.
  const title = post ? `${displayName(post)} (${displayHandle(post)}) sur Civic` : "Civic";
  const desc  = post ? snippet(post.body) || "Voir le post sur Civic" : "Le campus étudiant";
  const url   = `${BASE}/post/${id}`;
  // /api/og returns: the post's photo (large) · the author's avatar for text-only posts (compact) · a neutral card.
  const image   = `${BASE}/api/og/${id}`;
  const compact = !!post && !(post.imgs && post.imgs.length > 0);
  const size    = compact ? { width: 256, height: 256 } : { width: 1200, height: 630 };

  return {
    metadataBase: new URL(BASE),
    title,
    description: desc,
    alternates: { canonical: url },
    openGraph: {
      title, description: desc, url, siteName: "Civic", type: "article", locale: "fr_FR",
      images: [{ url: image, ...size, alt: title }],
    },
    twitter: { card: compact ? "summary" : "summary_large_image", title, description: desc, images: [image] },
  };
}

export default async function PostSharePage({ params }: Props) {
  const { id } = await params;
  return <OpenInApp postId={id} />;
}
