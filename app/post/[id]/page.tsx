// app/post/[id]/page.tsx
// Public share URL for a post. Crawlers (WhatsApp, X, Telegram…) read the Open Graph
// tags below; real users are bounced into the app at /?post=<id>.
import type { Metadata } from "next";
import { BASE, fetchPost, displayName, displayHandle, snippet } from "../../lib/postData";
import OpenInApp from "./OpenInApp";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const post   = await fetchPost(id);

  const title = post ? `${displayName(post)} (${displayHandle(post)}) sur Civic` : "Civic";
  const desc  = post ? snippet(post.body) || "Voir le post sur Civic" : "Le campus étudiant";
  const url   = `${BASE}/post/${id}`;
  // /api/og serves the post's own picture (resized) when it has one, else a generated card.
  const image = `${BASE}/api/og/${id}`;

  return {
    metadataBase: new URL(BASE),
    title,
    description: desc,
    alternates: { canonical: url },
    openGraph: {
      title, description: desc, url, siteName: "Civic", type: "article", locale: "fr_FR",
      images: [{ url: image, width: 1200, height: 630, alt: title }],
    },
    twitter: { card: "summary_large_image", title, description: desc, images: [image] },
  };
}

export default async function PostSharePage({ params }: Props) {
  const { id } = await params;
  return <OpenInApp postId={id} />;
}
