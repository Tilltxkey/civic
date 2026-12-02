"use client";

/**
 * PhotoCropper.tsx
 * ─────────────────────────────────────────────────────────────
 * Plein écran, recadrage "à la iOS / Google Photos" :
 *   • la photo est affichée en entier (jamais rognée d'office)
 *   • cadre redimensionnable par les 4 coins (+ 4 bords en mode libre)
 *   • déplacement du cadre en le glissant
 *   • ratios prédéfinis : Libre · Carte · 4:3 · A4  (+ inversion portrait/paysage)
 *   • rotation 90°, réinitialisation
 *   • magnétisme sur les bords de l'image, grille des tiers pendant le geste
 *   • export JPEG haute qualité (jusqu'à 1600 px) → lisible pour la vérification
 *
 * Modes :
 *   "rectangle" → document (badge, fiche…) — ratio libre ou prédéfini
 *   "square"    → photo de profil — ratio 1:1 verrouillé, cadre circulaire
 * ─────────────────────────────────────────────────────────────
 */

import React, { useEffect, useMemo, useRef, useState } from "react";
import { useC } from "./tokens";

export type CropMode = "square" | "rectangle";

interface Crop { x: number; y: number; w: number; h: number } // normalisé 0..1
type Handle = "move" | "n" | "s" | "e" | "w" | "nw" | "ne" | "sw" | "se";

const PRESETS: { id: string; label: string; ratio: number | null }[] = [
  { id: "free", label: "Libre", ratio: null },
  { id: "card", label: "Carte", ratio: 1.586 },
  { id: "4:3",  label: "4:3",   ratio: 4 / 3 },
  { id: "a4",   label: "A4",    ratio: 1 / 1.414 },
];

const MAX_OUT   = 1600; // px, plus grand côté du fichier exporté
const MIN_PX    = 64;   // taille mini du cadre (px écran)
const SNAP      = 8;    // magnétisme sur les bords (px écran)
const STAGE_PAD = 20;   // marge autour de la photo

const CURSORS: Record<Handle, string> = {
  move: "move", n: "ns-resize", s: "ns-resize", e: "ew-resize", w: "ew-resize",
  nw: "nwse-resize", se: "nwse-resize", ne: "nesw-resize", sw: "nesw-resize",
};

const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

function fitCrop(nw: number, nh: number, r: number | null): Crop {
  if (!r) return { x: 0.05, y: 0.05, w: 0.9, h: 0.9 };
  let w = nw * 0.9;
  let h = w / r;
  if (h > nh * 0.9) { h = nh * 0.9; w = h * r; }
  return { x: (nw - w) / 2 / nw, y: (nh - h) / 2 / nh, w: w / nw, h: h / nh };
}

export default function PhotoCropper({
  src, mode, onConfirm, onCancel,
}: {
  src:       string;
  mode:      CropMode;
  onConfirm: (dataUrl: string) => void;
  onCancel:  () => void;
}) {
  const C = useC();
  const isSquare = mode === "square";

  const stageRef  = useRef<HTMLDivElement>(null);
  const imgEl     = useRef<HTMLImageElement | null>(null);
  const generated = useRef<string[]>([]);
  const drag      = useRef<{ h: Handle; px: number; py: number; l: number; t: number; r: number; b: number } | null>(null);

  const [workSrc, setWorkSrc]   = useState(src);
  const [nat, setNat]           = useState<{ w: number; h: number } | null>(null);
  const [stage, setStage]       = useState({ w: 0, h: 0 });
  const [crop, setCrop]         = useState<Crop>({ x: 0.05, y: 0.05, w: 0.9, h: 0.9 });
  const [presetId, setPresetId] = useState<string>("free");
  const [flipped, setFlipped]   = useState(false);
  const [dragging, setDragging] = useState(false);
  const [touched, setTouched]   = useState(false);
  const [busy, setBusy]         = useState(false);

  // Ratio verrouillé (null = libre)
  const ratio: number | null = isSquare
    ? 1
    : (() => {
        const p = PRESETS.find(p => p.id === presetId);
        if (!p || p.ratio === null) return null;
        return flipped ? 1 / p.ratio : p.ratio;
      })();
  const ratioRef = useRef<number | null>(ratio);
  ratioRef.current = ratio;

  // ── Chargement de l'image de travail ──────────────────────
  useEffect(() => {
    let alive = true;
    const im = new window.Image();
    im.onload = () => {
      if (!alive) return;
      imgEl.current = im;
      const n = { w: im.naturalWidth, h: im.naturalHeight };
      setNat(n);
      setCrop(fitCrop(n.w, n.h, ratioRef.current));
    };
    im.src = workSrc;
    return () => { alive = false; };
  }, [workSrc]);

  // ── Taille de la scène ────────────────────────────────────
  useEffect(() => {
    const el = stageRef.current;
    if (!el) return;
    const update = () => setStage({ w: el.clientWidth, h: el.clientHeight });
    update();
    const ro = new ResizeObserver(update);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  // ── Nettoyage des blobs de rotation ───────────────────────
  useEffect(() => () => { generated.current.forEach(u => URL.revokeObjectURL(u)); }, []);

  // ── Échap = annuler ───────────────────────────────────────
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") onCancel(); };
    window.addEventListener("keydown", k);
    return () => window.removeEventListener("keydown", k);
  }, [onCancel]);

  // Rectangle d'affichage de la photo (contain)
  const disp = useMemo(() => {
    if (!nat || !stage.w || !stage.h) return null;
    const s = Math.max(0.01, Math.min(
      (stage.w - STAGE_PAD * 2) / nat.w,
      (stage.h - STAGE_PAD * 2) / nat.h,
    ));
    const w = nat.w * s, h = nat.h * s;
    return { w, h, x: (stage.w - w) / 2, y: (stage.h - h) / 2 };
  }, [nat, stage]);

  const box = disp
    ? { l: crop.x * disp.w, t: crop.y * disp.h, w: crop.w * disp.w, h: crop.h * disp.h }
    : null;

  // ── Gestes ────────────────────────────────────────────────
  const down = (h: Handle) => (e: React.PointerEvent<HTMLDivElement>) => {
    if (!disp) return;
    e.preventDefault();
    e.stopPropagation();
    e.currentTarget.setPointerCapture(e.pointerId);
    drag.current = {
      h, px: e.clientX, py: e.clientY,
      l: crop.x * disp.w, t: crop.y * disp.h,
      r: (crop.x + crop.w) * disp.w, b: (crop.y + crop.h) * disp.h,
    };
    setDragging(true);
    setTouched(true);
  };

  const move = (e: React.PointerEvent<HTMLDivElement>) => {
    const d = drag.current;
    if (!d || !disp) return;
    const IW = disp.w, IH = disp.h;
    const dx = e.clientX - d.px, dy = e.clientY - d.py;
    let { l, t, r, b } = d;
    const minH = Math.min(MIN_PX, IH);
    let minW = Math.min(MIN_PX, IW);

    if (d.h === "move") {
      const w = r - l, h = b - t;
      l = clamp(l + dx, 0, IW - w);
      t = clamp(t + dy, 0, IH - h);
      if (l < SNAP) l = 0; else if (IW - (l + w) < SNAP) l = IW - w;
      if (t < SNAP) t = 0; else if (IH - (t + h) < SNAP) t = IH - h;
      r = l + w; b = t + h;
    } else if (ratio && d.h.length === 2) {
      // Coin + ratio verrouillé : le coin opposé reste ancré
      const west = d.h.includes("w"), north = d.h.includes("n");
      const ax = west ? r : l, ay = north ? b : t;
      const mx = (west ? l : r) + dx, my = (north ? t : b) + dy;
      const w1 = west ? ax - mx : mx - ax;
      const h1 = north ? ay - my : my - ay;
      minW = Math.max(minW, minH * ratio);
      const maxW = Math.min(west ? ax : IW - ax, (north ? ay : IH - ay) * ratio);
      let w = Math.max(w1, h1 * ratio);
      w = Math.max(Math.min(w, maxW), Math.min(minW, maxW));
      const h = w / ratio;
      l = west ? ax - w : ax; r = l + w;
      t = north ? ay - h : ay; b = t + h;
    } else {
      // Mode libre : chaque bord / coin bouge indépendamment
      if (d.h.includes("w")) { l = clamp(l + dx, 0, r - minW); if (l < SNAP) l = 0; }
      if (d.h.includes("e")) { r = clamp(r + dx, l + minW, IW); if (IW - r < SNAP) r = IW; }
      if (d.h.includes("n")) { t = clamp(t + dy, 0, b - minH); if (t < SNAP) t = 0; }
      if (d.h.includes("s")) { b = clamp(b + dy, t + minH, IH); if (IH - b < SNAP) b = IH; }
    }

    setCrop({ x: l / IW, y: t / IH, w: (r - l) / IW, h: (b - t) / IH });
  };

  const up = () => { drag.current = null; setDragging(false); };

  const bind = (h: Handle) => ({
    onPointerDown: down(h), onPointerMove: move, onPointerUp: up, onPointerCancel: up,
  });

  // ── Actions ───────────────────────────────────────────────
  const choosePreset = (id: string) => {
    if (!nat) return;
    const p = PRESETS.find(p => p.id === id);
    setPresetId(id);
    setFlipped(false);
    if (p && p.ratio !== null) setCrop(fitCrop(nat.w, nat.h, p.ratio));
  };

  const flip = () => {
    if (!nat || !ratio) return;
    setFlipped(f => !f);
    setCrop(fitCrop(nat.w, nat.h, 1 / ratio));
  };

  const rotate = () => {
    const im = imgEl.current;
    if (!im || busy) return;
    setBusy(true);
    const c = document.createElement("canvas");
    c.width = im.naturalHeight;
    c.height = im.naturalWidth;
    const ctx = c.getContext("2d");
    if (!ctx) { setBusy(false); return; }
    ctx.translate(c.width, 0);
    ctx.rotate(Math.PI / 2);
    ctx.drawImage(im, 0, 0);
    c.toBlob(blob => {
      if (blob) {
        const u = URL.createObjectURL(blob);
        generated.current.push(u);
        setWorkSrc(u);
      }
      setBusy(false);
    }, "image/jpeg", 0.95);
  };

  const reset = () => {
    const r = isSquare ? 1 : null;
    ratioRef.current = r;
    setPresetId("free");
    setFlipped(false);
    if (workSrc !== src) setWorkSrc(src);
    else if (nat) setCrop(fitCrop(nat.w, nat.h, r));
  };

  const confirm = () => {
    const im = imgEl.current;
    if (!im || !nat || busy) return;
    const sx = crop.x * nat.w, sy = crop.y * nat.h;
    const sw = crop.w * nat.w, sh = crop.h * nat.h;
    const k  = Math.min(1, MAX_OUT / Math.max(sw, sh));
    const out = document.createElement("canvas");
    out.width  = Math.max(1, Math.round(sw * k));
    out.height = Math.max(1, Math.round(sh * k));
    const ctx = out.getContext("2d");
    if (!ctx) return;
    ctx.imageSmoothingQuality = "high";
    ctx.drawImage(im, sx, sy, sw, sh, 0, 0, out.width, out.height);
    onConfirm(out.toDataURL("image/jpeg", 0.9));
  };

  // ── Éléments de poignée ───────────────────────────────────
  const WHITE = "3px solid #fff";

  const cornerEl = (h: "nw" | "ne" | "sw" | "se") => {
    const w = h.includes("w"), n = h.includes("n");
    return (
      <div
        key={h}
        {...bind(h)}
        style={{
          position: "absolute",
          [w ? "left" : "right"]: -22,
          [n ? "top" : "bottom"]: -22,
          width: 44, height: 44,
          cursor: CURSORS[h], touchAction: "none", zIndex: 3,
        } as React.CSSProperties}
      >
        <div style={{
          position: "absolute",
          left: w ? 20 : 2, top: n ? 20 : 2,
          width: 22, height: 22, borderRadius: 2,
          [n ? "borderTop" : "borderBottom"]: WHITE,
          [w ? "borderLeft" : "borderRight"]: WHITE,
          filter: "drop-shadow(0 1px 3px rgba(0,0,0,.55))",
          pointerEvents: "none",
        } as React.CSSProperties} />
      </div>
    );
  };

  const edgeEl = (h: "n" | "s" | "e" | "w") => {
    const horiz = h === "n" || h === "s";
    const pos: React.CSSProperties = horiz
      ? { left: 22, right: 22, height: 28, [h === "n" ? "top" : "bottom"]: -14 }
      : { top: 22, bottom: 22, width: 28, [h === "w" ? "left" : "right"]: -14 };
    return (
      <div
        key={h}
        {...bind(h)}
        style={{
          position: "absolute", ...pos,
          cursor: CURSORS[h], touchAction: "none", zIndex: 2,
          display: "flex", alignItems: "center", justifyContent: "center",
        }}
      >
        <div style={{
          width: horiz ? 28 : 4, height: horiz ? 4 : 28,
          borderRadius: 2, background: "#fff",
          boxShadow: "0 1px 4px rgba(0,0,0,.5)", pointerEvents: "none",
        }} />
      </div>
    );
  };

  const dims = nat ? `${Math.round(crop.w * nat.w)} × ${Math.round(crop.h * nat.h)} px` : "";

  const iconBtn: React.CSSProperties = {
    width: 40, height: 40, borderRadius: "50%", border: "none",
    background: "rgba(255,255,255,.08)", color: "#fff",
    display: "flex", alignItems: "center", justifyContent: "center",
    cursor: "pointer", WebkitTapHighlightColor: "transparent", flexShrink: 0,
  };

  const showEdges = !ratio && !isSquare && box;

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 500,
      background: "#0a0a0b", color: "#fff",
      display: "flex", flexDirection: "column",
      fontFamily: "var(--f-sans)",
      animation: "pc-in .2s ease both",
      userSelect: "none", WebkitUserSelect: "none",
    }}>
      <style>{`
        @keyframes pc-in   { from { opacity: 0; } to { opacity: 1; } }
        @keyframes pc-spin { to { transform: rotate(360deg); } }
        .pc-chips::-webkit-scrollbar { display: none; }
      `}</style>

      {/* ── Barre du haut ── */}
      <div style={{
        display: "flex", alignItems: "center", justifyContent: "space-between",
        padding: "calc(env(safe-area-inset-top, 0px) + 10px) 12px 8px",
        flexShrink: 0,
      }}>
        <button onClick={onCancel} aria-label="Annuler" style={iconBtn}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <path d="M18 6L6 18M6 6l12 12" stroke="#fff" strokeWidth="2.2" strokeLinecap="round" />
          </svg>
        </button>

        <div style={{ textAlign: "center" }}>
          <div style={{ fontSize: 15, fontWeight: 700 }}>
            {isSquare ? "Recadrer la photo" : "Recadrer le document"}
          </div>
          <div style={{
            fontSize: 11, color: "rgba(255,255,255,.5)", marginTop: 2,
            fontVariantNumeric: "tabular-nums", minHeight: 14,
          }}>
            {dims}
          </div>
        </div>

        <button onClick={reset} aria-label="Réinitialiser" style={iconBtn}>
          <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
            <path d="M3 12a9 9 0 1 0 3-6.7" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
            <path d="M3 4v5h5" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
          </svg>
        </button>
      </div>

      {/* ── Scène ── */}
      <div ref={stageRef} style={{ flex: 1, position: "relative", overflow: "hidden", minHeight: 0 }}>
        {!disp && (
          <div style={{
            position: "absolute", inset: 0,
            display: "flex", alignItems: "center", justifyContent: "center",
          }}>
            <div style={{
              width: 28, height: 28, borderRadius: "50%",
              border: "3px solid rgba(255,255,255,.15)", borderTopColor: C.gold,
              animation: "pc-spin .8s linear infinite",
            }} />
          </div>
        )}

        {disp && box && (
          <div style={{
            position: "absolute",
            left: disp.x, top: disp.y, width: disp.w, height: disp.h,
            touchAction: "none",
          }}>
            <img
              src={workSrc} alt="" draggable={false}
              style={{
                width: "100%", height: "100%", display: "block",
                pointerEvents: "none", borderRadius: 2,
              }}
            />

            {/* Cadre de recadrage — l'ombre assombrit tout ce qui est dehors */}
            <div
              {...bind("move")}
              style={{
                position: "absolute",
                left: box.l, top: box.t, width: box.w, height: box.h,
                boxSizing: "border-box",
                border: "1px solid rgba(255,255,255,.9)",
                borderRadius: isSquare ? "50%" : 2,
                boxShadow: "0 0 0 9999px rgba(8,8,10,.64)",
                cursor: "move", touchAction: "none",
                transition: dragging ? "none" : "box-shadow .2s",
              }}
            >
              {/* Grille des tiers (visible pendant le geste) */}
              <div style={{
                position: "absolute", inset: 0, pointerEvents: "none",
                opacity: dragging ? 1 : 0, transition: "opacity .15s",
              }}>
                {[1, 2].map(n => (
                  <React.Fragment key={n}>
                    <div style={{ position: "absolute", top: 0, bottom: 0, left: `${(100 / 3) * n}%`, width: 1, background: "rgba(255,255,255,.35)" }} />
                    <div style={{ position: "absolute", left: 0, right: 0, top: `${(100 / 3) * n}%`, height: 1, background: "rgba(255,255,255,.35)" }} />
                  </React.Fragment>
                ))}
              </div>

              {cornerEl("nw")}
              {cornerEl("ne")}
              {cornerEl("sw")}
              {cornerEl("se")}

              {showEdges && box.w > 120 && edgeEl("n")}
              {showEdges && box.w > 120 && edgeEl("s")}
              {showEdges && box.h > 120 && edgeEl("w")}
              {showEdges && box.h > 120 && edgeEl("e")}
            </div>
          </div>
        )}
      </div>

      {/* ── Panneau du bas ── */}
      <div style={{
        flexShrink: 0,
        padding: "10px 16px calc(env(safe-area-inset-bottom, 0px) + 16px)",
        display: "flex", flexDirection: "column", gap: 12,
      }}>
        <div style={{
          textAlign: "center", fontSize: 12, color: "rgba(255,255,255,.5)",
          height: 16, opacity: touched ? 0 : 1, transition: "opacity .25s",
        }}>
          {isSquare
            ? "Déplacez et redimensionnez le cadre"
            : "Tirez sur les coins pour ajuster le cadre"}
        </div>

        <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
          {!isSquare ? (
            <div className="pc-chips" style={{
              display: "flex", gap: 8, flex: 1, overflowX: "auto", scrollbarWidth: "none",
            }}>
              {PRESETS.map(p => {
                const on = presetId === p.id;
                return (
                  <button
                    key={p.id}
                    onClick={() => choosePreset(p.id)}
                    style={{
                      padding: "9px 15px", borderRadius: 99, border: "none",
                      fontSize: 13, fontWeight: 600, whiteSpace: "nowrap",
                      fontFamily: "var(--f-sans)", cursor: "pointer",
                      background: on ? C.gold : "rgba(255,255,255,.08)",
                      color: on ? "#fff" : "rgba(255,255,255,.75)",
                      transition: "background .15s, color .15s",
                      WebkitTapHighlightColor: "transparent",
                    }}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          ) : <div style={{ flex: 1 }} />}

          {!isSquare && ratio && (
            <button onClick={flip} aria-label="Inverser portrait / paysage" style={iconBtn}>
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none">
                <path d="M7 4L3 8l4 4M3 8h14M17 20l4-4-4-4M21 16H7" stroke="#fff" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" />
              </svg>
            </button>
          )}

          <button onClick={rotate} aria-label="Pivoter de 90°" disabled={busy} style={{ ...iconBtn, opacity: busy ? .5 : 1 }}>
            <svg width="19" height="19" viewBox="0 0 24 24" fill="none">
              <path d="M21 12a9 9 0 1 1-3-6.7" stroke="#fff" strokeWidth="2" strokeLinecap="round" />
              <path d="M21 4v5h-5" stroke="#fff" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" />
            </svg>
          </button>
        </div>

        <button
          onClick={confirm}
          disabled={!nat || busy}
          style={{
            width: "100%", padding: "15px", borderRadius: 14, border: "none",
            background: !nat || busy ? "rgba(255,255,255,.12)" : C.gold,
            color: "#fff", fontSize: 15, fontWeight: 700,
            fontFamily: "var(--f-sans)", letterSpacing: ".2px",
            cursor: !nat || busy ? "not-allowed" : "pointer",
            transition: "background .2s",
            WebkitTapHighlightColor: "transparent",
          }}
        >
          Valider le recadrage
        </button>
      </div>
    </div>
  );
}
