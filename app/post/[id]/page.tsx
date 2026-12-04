// app/post/[id]/page.tsx
// Public share URL for a post. Crawlers (WhatsApp, X, Telegram…) read the Open Graph
// tags below; real users are bounced into the app at /?post=<id>.
import type { Metadata } from "next";
import { BASE, fetchPost, displayName, displayHandle, snippet, isPublic } from "../../lib/postData";
import OpenInApp from "./OpenInApp";

type Props = { params: Promise<{ id: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const { id } = await params;
  const found  = await fetchPost(id);
  // Posts limited to a faculty/class never expose their content in a public preview.
  const post   = found && isPublic(found) ? found : null;

  // Preview layout: [Civic crest]  "Nom Prénom (@handle) sur Civic" / post text / domain
  const title = post ? `${displayName(post)} (${displayHandle(post)}) sur Civic` : "Civic";
  const desc  = post ? snippet(post.body) || "Voir le post sur Civic" : "Le campus étudiant";
  const url   = `${BASE}/post/${id}`;
  // Same small logo tile for every post (see app/api/og/[id]/route.tsx).
  const image = `${BASE}/api/og/${id}`;

  return {
    metadataBase: new URL(BASE),
    title,
    description: desc,
    alternates: { canonical: url },
    openGraph: {
      title, description: desc, url, siteName: "Civic", type: "article", locale: "fr_FR",
      images: [{ url: image, width: 256, height: 256, alt: "Civic" }],
    },
    twitter: { card: "summary", title, description: desc, images: [image] },
  };
}

export default async function PostSharePage({ params }: Props) {
  const { id } = await params;
  return <OpenInApp postId={id} />;
}
