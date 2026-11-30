"use client";
import { useEffect } from "react";

// Humans landing on a shared link go straight into the app; crawlers (no JS) just read the meta tags.
export default function OpenInApp({ postId }: { postId: string }) {
  const target = `/?post=${encodeURIComponent(postId)}`;
  useEffect(() => { window.location.replace(target); }, [target]);
  return (
    <div style={{ minHeight: "100dvh", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center", gap: 16, fontFamily: "var(--f-sans)" }}>
      <div style={{ fontSize: 32, fontWeight: 700 }}>Civic</div>
      <a href={target} style={{ background: "#c3353f", color: "#fff", padding: "12px 28px", borderRadius: 999, textDecoration: "none", fontWeight: 700 }}>
        Voir le post →
      </a>
    </div>
  );
}
