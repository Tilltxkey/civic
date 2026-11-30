/**
 * page.tsx
 * ─────────────────────────────────────────────────────────────
 * Root page for the Civique election dashboard.
 *
 * WHAT THIS FILE DOES:
 *  1. Detects screen width → mobile app vs desktop gate.
 *  2. Holds live state: vote counts, reporting %, dept data.
 *  3. Runs a simulation tick every 4 seconds (replace with
 *     a real API fetch when your backend is ready).
 *  4. Passes data down to child components.
 *  5. Persists the logged-in user's ID in localStorage so
 *     they don't have to log in again on reload.
 *
 * HOW TO REPLACE THE SIMULATION WITH A REAL API:
 *  - Remove the setInterval in the useEffect below.
 *  - Add a fetch inside a separate useEffect:
 *
 *    useEffect(() => {
 *      const id = setInterval(async () => {
 *        const data = await fetch("/api/results").then(r => r.json());
 *        setVA(data.votesA);
 *        setVB(data.votesB);
 *        setRep(data.reporting);
 *        setDepts(data.depts);
 *      }, 10_000); // poll every 10 seconds
 *      return () => clearInterval(id);
 *    }, []);
 * ─────────────────────────────────────────────────────────────
 */

"use client";

import { useEffect, useState, useCallback, useRef } from "react";
import type { ReactNode } from "react";
import { useC } from "./components/tokens";

// ── Components ───────────────────────────
import Ticker      from "./components/Ticker";
import Header      from "./components/Header";
import Race        from "./components/Race";
import Treemap, { PDFViewer, ThesesHeader } from "./components/Treemap";
import { CommunityHeader } from "./components/CommunityTab";
import { CommunityTab } from "./components/CommunityTab";
import type { Thesis } from "./components/Treemap";
import { UserSync } from "./components/UserSync";
import AuthFlow    from "./components/AuthFlow";
import type { UserProfile } from "./components/AuthFlow";
import InstallPrompt from "./components/InstallPrompt";

// ── Data & helpers ───────────────────────
import { useTheme } from "./components/ThemeContext";
import { useProfile } from "./components/ProfileContext";
import { useLang } from "./components/LangContext";
import { signInUser, getUserById } from "./components/db";
import {
  DEPTS,
  Dept,
  INITIAL_VOTES_A,
  INITIAL_VOTES_B,
  INITIAL_REPORTING,
  ALL_RACES,
} from "./components/data";
import { useWindowWidth, useBreakpoint } from "./components/helpers";
import { ElectionProvider, useElection, POSTS, OVERLAY_SECS } from "./components/ElectionContext";
import { C }               from "./components/tokens";

// ─── localStorage key for session persistence ─────────────────
const SESSION_KEY = "civique_user_id";

// ─── GLOBAL CSS ──────────────────────────────────────────────
// Keyframes and global rules injected once into the document.
// Animations referenced by component inline styles live here.

const CSS = `
  /* Scrolling ticker */
  @keyframes scroll {
    from { transform: translateX(0);    }
    to   { transform: translateX(-50%); }
  }

  /* Blinking live dot */
  @keyframes dot {
    0%, 100% { opacity: 1;   }
    50%       { opacity: .15; }
  }

  /* Page fade-in on load */
  @keyframes fadeup {
    from { opacity: 0; transform: translateY(8px);  }
    to   { opacity: 1; transform: translateY(0);    }
  }

  /* Phone mockup float-in on desktop gate */
  @keyframes rise {
    from { opacity: 0; transform: translateY(20px); }
    to   { opacity: 1; transform: translateY(0);    }
  }

  /* Department cell hover dim */
  .dept:hover { filter: brightness(.75); }

  /* Hide scrollbars globally */
  ::-webkit-scrollbar { display: none; }
`;


// ─── PAGE ROOT ───────────────────────────────────────────────

// ─── ELECTION COUNTDOWN OVERLAY ─────────────────────────────
// Full-screen overlay shown on launch and between sequential posts.
// The overlay lasts exactly OVERLAY_SECS seconds (imported from
// ElectionContext). During this window the election timers are NOT
// ticking — launchElection already pushed every endsAt forward by
// OVERLAY_SECS so the overlay duration never eats into voting time.
// All clients derive timing from the same DB timestamp, so they
// stay in sync regardless of when they joined the session.

function ElectionCountdownOverlay({
  label,
  overlayEndsAt, // ISO timestamp = launch time + OVERLAY_SECS
  onDone,
}: {
  label:          string;
  overlayEndsAt:  string;
  onDone:         () => void;
}) {
  const C = useC();
  const { isDark } = useTheme();

  const calc = () => Math.max(0, Math.floor((new Date(overlayEndsAt).getTime() - Date.now()) / 1000));
  const [secs, setSecs] = useState(calc);

  useEffect(() => {
    const s = calc();
    setSecs(s);
    if (s === 0) { setTimeout(onDone, 0); return; }
    const iv = setInterval(() => {
      const r = calc();
      setSecs(r);
      if (r === 0) { clearInterval(iv); setTimeout(onDone, 0); }
    }, 500);
    return () => clearInterval(iv);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayEndsAt]);

  const pad = (n: number) => String(n).padStart(2, "0");
  const elapsed = Math.max(0, OVERLAY_SECS - secs);

  return (
    <div style={{
      position: "fixed", inset: 0, zIndex: 500,
      background: isDark ? "rgba(0,0,0,.82)" : "rgba(255,255,255,.88)",
      backdropFilter: "blur(20px)",
      WebkitBackdropFilter: "blur(20px)",
      display: "flex", flexDirection: "column",
      alignItems: "center", justifyContent: "center",
      gap: 20, padding: "32px 24px",
      animation: "fadeup .35s ease both",
    }}>

      {/* Big countdown number */}
      <div style={{
        fontFamily: "var(--f-mono)",
        fontSize: "clamp(80px, 26vw, 140px)",
        fontWeight: 700,
        color: C.sub,
        lineHeight: 1,
        letterSpacing: "-6px",
        opacity: secs === 0 ? 0 : 1,
        transition: "opacity .3s",
      }}>
        {pad(Math.floor(secs / 60))}:{pad(secs % 60)}
      </div>

      {/* Label */}
      <div style={{
        fontSize: 15, fontWeight: 500,
        color: C.dim,
        textAlign: "center", lineHeight: 1.6,
        maxWidth: 260,
      }}>
        {label}
      </div>

      {/* Progress bar — sweeps left to right over OVERLAY_SECS */}
      <div style={{
        position: "absolute", bottom: 0, left: 0, right: 0,
        height: 3, background: C.border,
      }}>
        <div style={{
          height: "100%",
          width: `${(elapsed / OVERLAY_SECS) * 100}%`,
          background: C.sub,
          transition: "width .5s linear",
          borderRadius: "0 2px 2px 0",
        }} />
      </div>
    </div>
  );
}

// ─── ADAPTIVE NAVIGATION (tablet rail / laptop sidebar) ──────
type TabId = "results" | "vote" | "community";
type NavItem = { id: TabId; label: string; icon: ReactNode };

function SideNav({ items, active, onSelect, compact, user }: {
  items: NavItem[]; active: TabId; onSelect: (t: TabId) => void;
  compact: boolean; user: UserProfile;
}) {
  const C = useC();
  const { election } = useElection();
  const status = election?.status ?? "future";
  const STATUS: Record<string, string> = {
    future: "Élections à venir", inscription: "Candidatures ouvertes",
    ongoing: "Élections en cours", past: "Élections passées",
  };
  return (
    <nav aria-label="Navigation principale" style={{
      width: compact ? "var(--rail-w)" : "var(--sidebar-w)", flexShrink: 0,
      background: C.surface, borderRight: `1px solid ${C.border}`,
      display: "flex", flexDirection: "column",
      alignItems: compact ? "center" : "stretch",
      gap: compact ? 10 : 8, padding: compact ? "20px 0" : "24px 16px",
    }}>
      {/* Logo */}
      <div style={{
        display: "flex", alignItems: "center", gap: 12,
        justifyContent: compact ? "center" : "flex-start",
        padding: compact ? "0 0 18px" : "0 12px 24px",
      }}>
        <img src="/logo.svg" alt="Civic" style={{ height: compact ? 46 : 44, width: "auto", display: "block" }} />
        {!compact && <span style={{ fontWeight: 700, fontSize: 24, color: C.text, letterSpacing: "-.3px" }}>Civic</span>}
      </div>
      <div style={{
        flex: compact ? 1 : "0 0 auto", display: "flex", flexDirection: "column",
        justifyContent: compact ? "center" : "flex-start",
        alignItems: compact ? "center" : "stretch",
        gap: compact ? 22 : 12, width: "100%",
      }}>
      {items.map(({ id, label, icon }) => {
        const isActive = active === id;
        return (
          <button key={id} onClick={() => onSelect(id)}
            title={label} aria-label={label} aria-current={isActive ? "page" : undefined}
            style={{
              display: "flex", flexDirection: compact ? "column" : "row",
              alignItems: "center", gap: compact ? 4 : 14,
              width: compact ? "calc(100% - 16px)" : "auto", padding: compact ? "16px 8px 14px" : "14px 16px",
              border: "none", borderRadius: compact ? 20 : 16, cursor: "pointer",
              fontFamily: "var(--f-sans)", fontSize: compact ? 14 : 17,
              fontWeight: isActive ? 700 : 500,
              background: isActive ? C.goldBg : "transparent",
              color: isActive ? C.gold : C.sub,
            }}>
            <span className="nav-icon" style={{ lineHeight: 1, display: "flex" }}>{icon}</span>
            <span style={{ whiteSpace: "nowrap" }}>{label}</span>
          </button>
        );
      })}
      </div>
      {!compact && (
        <div style={{ marginTop: "auto", padding: "16px", borderTop: `1px solid ${C.border}`, fontSize: 15, color: C.sub, lineHeight: 1.5 }}>
          <div style={{ display: "flex", alignItems: "center", gap: 8, color: C.text, fontWeight: 600 }}>
            <span style={{ width: 7, height: 7, borderRadius: "50%", background: status === "ongoing" ? C.green : C.dim }} />
            {STATUS[status] ?? ""}
          </div>
          {user?.nom && <div style={{ marginTop: 6, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{user.nom}</div>}
        </div>
      )}
    </nav>
  );
}

// Laptop-only right panel: live election context beside the feed.
function RightPanel({ user }: { user: UserProfile }) {
  const C = useC();
  const { election } = useElection();
  const status = election?.status ?? "future";
  const TEXT: Record<string, string> = {
    future: "Aucune élection n'est ouverte pour le moment.",
    inscription: "Les candidatures sont ouvertes. Déposez la vôtre depuis l'onglet Vote.",
    ongoing: "Le vote est en cours. Rendez-vous dans l'onglet Vote.",
    past: "Les élections sont terminées.",
  };
  return (
    <aside aria-label="Informations" style={{
      width: "var(--panel-w)", flexShrink: 0, overflowY: "auto",
      background: C.bg, borderLeft: `1px solid ${C.border}`, padding: 20,
    }}>
      <div style={{ background: C.surface, border: `1px solid ${C.border}`, borderRadius: 16, padding: 18 }}>
        <div style={{ fontWeight: 700, fontSize: 16, color: C.text, marginBottom: 8 }}>Élections</div>
        <div style={{ fontSize: 14, color: C.sub, lineHeight: 1.6 }}>{TEXT[status] ?? ""}</div>
      </div>
      {user?.faculty && (
        <div style={{ marginTop: 14, fontSize: 13, color: C.sub, padding: "0 4px" }}>{user.faculty}</div>
      )}
    </aside>
  );
}

// ─── APP SHELL ───────────────────────────────────────────────
// Lives inside ElectionProvider so it can call useElection()
// and keep selectedRaceId in sync with the active post.

interface AppShellProps {
  user:             UserProfile;
  vA: number; vB: number; rep: number; depts: Dept[];
  activeTab:        "results" | "vote" | "community";
  setActiveTab:     (t: "results" | "vote" | "community") => void;
  communityFeed:    "all" | "mine";
  setCommunityFeed: (f: "all" | "mine") => void;
  openThesis:       Thesis | null;
  setOpenThesis:    (t: Thesis | null) => void;
  composePrefill:   string;
  setComposePrefill:(s: string) => void;
  onBadgeGranted:   () => void;
}

function AppShell({
  user, vA, vB, rep, depts,
  activeTab, setActiveTab,
  communityFeed, setCommunityFeed,
  openThesis, setOpenThesis,
  composePrefill, setComposePrefill,
  onBadgeGranted,
}: AppShellProps) {
  const C = useC();
  const { t } = useLang();
  const { isPhone, isLaptop } = useBreakpoint();

  // ── Double back-press to exit ─────────────────────────────
  const backPressedRef = useRef(false);
  const backTimerRef   = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [showBackToast, setShowBackToast] = useState(false);
  const toastTimerRef  = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    // Hijacking history only makes sense on touch devices (phones/tablets);
    // on laptops it would break the browser back button.
    if (!window.matchMedia("(pointer: coarse)").matches) return;
    history.pushState({ civic: true }, "");

    const onPopState = () => {
      if (backPressedRef.current) {
        history.back();
        return;
      }
      history.pushState({ civic: true }, "");
      backPressedRef.current = true;
      setShowBackToast(true);
      if (backTimerRef.current)  clearTimeout(backTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
      backTimerRef.current  = setTimeout(() => { backPressedRef.current = false; }, 2000);
      toastTimerRef.current = setTimeout(() => setShowBackToast(false), 2000);
    };

    window.addEventListener("popstate", onPopState);
    return () => {
      window.removeEventListener("popstate", onPopState);
      if (backTimerRef.current)  clearTimeout(backTimerRef.current);
      if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
    };
  }, []);
  const TAB_ORDER = ["community", "vote", "results"] as const;
  const swipeRef = useRef<{ x: number; y: number } | null>(null);

  const handleTouchStart = (e: React.TouchEvent) => {
    const touch = e.touches[0];
    swipeRef.current = { x: touch.clientX, y: touch.clientY };
  };

  const handleTouchEnd = (e: React.TouchEvent) => {
    if (!swipeRef.current || !isPhone) return;
    const dx = e.changedTouches[0].clientX - swipeRef.current.x;
    const dy = e.changedTouches[0].clientY - swipeRef.current.y;
    swipeRef.current = null;
    if (Math.abs(dy) > Math.abs(dx)) return; // vertical scroll — ignore
    if (Math.abs(dx) < 50) return;            // too short — ignore
    const idx = TAB_ORDER.indexOf(activeTab as any);
    if (dx < 0 && idx < TAB_ORDER.length - 1) setActiveTab(TAB_ORDER[idx + 1]);
    if (dx > 0 && idx > 0)                    setActiveTab(TAB_ORDER[idx - 1]);
  };
  const { election } = useElection();

  const [selectedRaceId, setSelectedRaceIdRaw] = useState<string>(() => {
    if (typeof window === "undefined") return "president";
    return localStorage.getItem("civique_selected_race") ?? "president";
  });
  const setSelectedRaceId = (id: string) => {
    setSelectedRaceIdRaw(id);
    localStorage.setItem("civique_selected_race", id);
  };
  const [userPicked, setUserPicked]         = useState(false);

  // Overlay state — shown on election launch and between sequential posts.
  // overlayEndsAt = DB launch time + OVERLAY_SECS (same for all clients).
  const [overlay, setOverlay] = useState<{ label: string; overlayEndsAt: string } | null>(null);
  const prevStatus    = useRef<string>("future");
  const prevPost      = useRef<string | null>(null);
  const lateJoinCheck = useRef(false); // runs once when election first loads

  const elStatus   = election?.status ?? "future";
  const isOngoing  = elStatus === "ongoing";
  const activePost = election?.activePostId ?? null;
  const elMode     = election?.mode ?? null;

  // ── Late-join guard ───────────────────────────────────────────
  // Fires once when election data arrives. If the election is already
  // ongoing AND the overlay window hasn't elapsed yet, show the overlay
  // immediately so late-joining users see the same countdown as everyone else.
  useEffect(() => {
    if (lateJoinCheck.current || !election) return; // only run once, only when data is ready
    lateJoinCheck.current = true;
    if (election.status !== "ongoing") return;

    // Derive overlayEndsAt the same way the transition effect does:
    // timer.endsAt − timer.durationSecs = the moment launch happened + OVERLAY_SECS.
    const refTimer = election.timers.find(t => !!t.endsAt);
    if (!refTimer?.endsAt) return;
    const overlayEndsAt = new Date(
      new Date(refTimer.endsAt).getTime() - refTimer.durationSecs * 1000
    ).toISOString();

    // Only show if the overlay window is still active (i.e. we're inside the 30s gap)
    if (new Date(overlayEndsAt).getTime() > Date.now()) {
      const label = election.mode === "sequentiel" && election.activePostId
        ? `Prochain poste : ${POSTS.find(p => p.id === election.activePostId)?.label ?? ""}. Le vote commence dans quelques instants…`
        : "Les élections vont commencer. Préparez-vous à voter !";
      setOverlay({ label, overlayEndsAt });
    }
    // Sync prevStatus so the transition effect doesn't double-fire
    prevStatus.current = "ongoing";
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [election]);

  // Detect election launch → show launch overlay.
  // overlayEndsAt is derived from the first active timer's endsAt minus its
  // durationSecs — that gives exactly the launch instant + OVERLAY_SECS,
  // which is the same wall-clock moment for every client.
  useEffect(() => {
    const prev = prevStatus.current;
    prevStatus.current = elStatus;
    if ((prev === "future" || prev === "inscription") && elStatus === "ongoing") {
      // Derive overlayEndsAt from DB: earliest timer endsAt minus its durationSecs
      // = the moment the CEP hit launch + OVERLAY_SECS. Consistent across clients.
      const firstTimer = election?.timers.find(t => !!t.endsAt);
      const overlayEndsAt = firstTimer?.endsAt
        ? new Date(new Date(firstTimer.endsAt).getTime() - firstTimer.durationSecs * 1000).toISOString()
        : new Date(Date.now() + OVERLAY_SECS * 1000).toISOString(); // fallback
      setOverlay({ label: "Les élections vont commencer. Préparez-vous à voter !", overlayEndsAt });
    }
    if (elStatus === "future" || elStatus === "past") {
      setOverlay(null);
      setSelectedRaceId("president");
      setUserPicked(false);
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [elStatus]);

  // Detect sequential post change → show transition overlay.
  // Same derivation: next post's endsAt minus its durationSecs = advance time + OVERLAY_SECS.
  useEffect(() => {
    const prev = prevPost.current;
    prevPost.current = activePost;
    if (!isOngoing || !activePost) return;
    if (prev !== null && prev !== activePost && elMode === "sequentiel") {
      const nextTimer = election?.timers.find(t => t.postId === activePost && !!t.endsAt);
      const overlayEndsAt = nextTimer?.endsAt
        ? new Date(new Date(nextTimer.endsAt).getTime() - nextTimer.durationSecs * 1000).toISOString()
        : new Date(Date.now() + OVERLAY_SECS * 1000).toISOString(); // fallback
      const postLabel = POSTS.find(p => p.id === activePost)?.label ?? "";
      setOverlay({ label: `Prochain poste : ${postLabel}. Le vote commence dans quelques instants…`, overlayEndsAt });
    }
    setSelectedRaceId(activePost);
    setUserPicked(false);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOngoing, activePost, elMode]);

  const handleSelectRace = (id: string) => {
    setSelectedRaceId(id);
    setUserPicked(true);
    const s = document.getElementById("main-scroll");
    if (s) s.scrollTop = 0;
  };

  // Card click: user taps a candidate card in Race → open vote sheet pre-selected
  const [pendingVote, setPendingVote] = useState<{ candidateId: string; postId: string } | null>(null);
  const handleCardClick = useCallback((candidateId: string, postId: string) => {
    setPendingVote({ candidateId, postId });
  }, []);
  const handlePendingVoteDone = useCallback(() => setPendingVote(null), []);

  const handleOverlayDone = useCallback(() => setOverlay(null), []);

  const navItems: NavItem[] = [
    { id: "community", label: t("nav.community"), icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <circle cx="9.5" cy="8" r="3" stroke="currentColor" strokeWidth="1.7" fill="none"/>
        <path d="M3 19c0-3 2.9-5 6.5-5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
        <circle cx="16.5" cy="8" r="2.2" stroke="currentColor" strokeWidth="1.5" fill="none"/>
        <path d="M20.5 18.5c0-2.2-1.8-3.8-4-3.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
      </svg>
    )},
    { id: "vote",      label: t("nav.vote"), icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <circle cx="10" cy="7" r="2.5" stroke="currentColor" strokeWidth="1.7"/>
        <path d="M4 7h3.5M12.5 7H20" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
        <circle cx="10" cy="12" r="2.5" fill="currentColor" stroke="currentColor" strokeWidth="1.5"/>
        <path d="M8.7 12l.9.9 1.7-1.8" stroke="white" strokeWidth="1.4" strokeLinecap="round" strokeLinejoin="round"/>
        <path d="M12.5 12H20" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
        <circle cx="10" cy="17" r="2.5" stroke="currentColor" strokeWidth="1.7"/>
        <path d="M12.5 17H20" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
      </svg>
    )},
    { id: "results",   label: t("nav.theses"), icon: (
      <svg width="24" height="24" viewBox="0 0 24 24" fill="none">
        <path d="M4 19.5A2.5 2.5 0 0 1 6.5 17H20" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round"/>
        <path d="M4 4.5A2.5 2.5 0 0 1 6.5 2H20v20H6.5A2.5 2.5 0 0 1 4 19.5v-15Z" stroke="currentColor" strokeWidth="1.7"/>
        <path d="M9 7h7M9 11h5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round"/>
      </svg>
    )},
          ];

  return (
    <>
      {/* ── Full-screen pre-election countdown overlay ── */}
      {overlay && (
        <ElectionCountdownOverlay
          label={overlay.label}
          overlayEndsAt={overlay.overlayEndsAt}
          onDone={handleOverlayDone}
        />
      )}

      {/* Outer shell — fixed to viewport */}
      <div style={{ position: "fixed", inset: 0, display: "flex", flexDirection: isPhone ? "column" : "row" }}>

        {/* Tablet rail / laptop sidebar */}
        {!isPhone && (
          <SideNav items={navItems} active={activeTab} onSelect={setActiveTab} compact={!isLaptop} user={user} />
        )}

        {/* Center column — .app-zoom scales text/UI up on tablet (see globals.css) */}
        <div className="app-zoom" style={{ flex: 1, minWidth: 0, minHeight: 0, display: "flex", flexDirection: "column" }}>

        {/* ── Tab headers ── (Header hidden on wide screens: the sidebar carries status) */}
        {isPhone && activeTab === "vote" && <Header user={user} />}
        {activeTab === "results"   && <ThesesHeader user={user} />}
        {/* CommunityHeader is now inside CommunityTab's scroll container — scrolls with feed like X */}

        {/* Scrollable content */}
        <div id="main-scroll" onTouchStart={handleTouchStart} onTouchEnd={handleTouchEnd} style={{ flex: 1, overflowY: "auto", display: "flex", flexDirection: "column", background: C.bg }}>
          <div style={{ width: "100%", flex: 1, display: "flex", flexDirection: "column", minHeight: 0 }}>
          {activeTab === "vote" && (!user || (user.year >= 1 && !!user.field)) && (
            <Race votesA={vA} votesB={vB} reporting={rep} selectedRaceId={selectedRaceId} onCardClick={handleCardClick} />
          )}
          {activeTab !== "community" && (
            <Treemap
              depts={depts}
              selectedRaceId={selectedRaceId}
              onSelectRace={handleSelectRace}
              pendingVote={pendingVote}
              onPendingVoteDone={handlePendingVoteDone}
              activeTab={activeTab}
              onTabChange={setActiveTab}
              onOpenThesis={setOpenThesis}
              currentUser={user}
              onBadgeGranted={onBadgeGranted}
              onGoToComm={(prefill) => { setComposePrefill(prefill); setActiveTab("community"); }}
            />
          )}
          {activeTab === "community" && (
            <CommunityTab
              key={composePrefill || "community"}
              feedTab={communityFeed}
              setFeedTab={setCommunityFeed}
              currentUser={user}
              autoOpenCompose={!!composePrefill}
              composePrefill={composePrefill}
              onComposeClosed={() => setComposePrefill("")}
            />
          )}
          </div>
        </div>
        </div>

        {isLaptop && <RightPanel user={user} />}

        {/* ── NavBar (phone only) ── */}
        {isPhone && <div style={{
          position: "fixed", bottom: 0, left: 0, right: 0,
          zIndex: 10, background: C.surface, borderTop: `1px solid ${C.border}`,
          display: "flex", alignItems: "stretch",
          paddingTop: "5px",
          paddingBottom: "env(safe-area-inset-bottom)",
        }}>
          {navItems.map(({ id, label, icon }) => {
            const isActive = activeTab === id;
            return (
              <button
                key={id}
                onClick={() => setActiveTab(id)}
                style={{
                  flex: 1, display: "flex", flexDirection: "column",
                  alignItems: "center", justifyContent: "center",
                  gap: 4, padding: "10px 4px 12px",
                  border: "none", cursor: "pointer",
                  fontFamily: "var(--f-sans)", background: "transparent",
                  color: isActive ? C.gold : C.sub,
                  WebkitTapHighlightColor: "transparent", position: "relative",
                }}
              >
                {isActive && (
                  <div style={{
                    position: "absolute", top: 8,
                    left: "50%", transform: "translateX(-50%)",
                    width: 64, height: 32, borderRadius: 999, background: C.goldBg,
                  }} />
                )}
                <div style={{ lineHeight: 1, position: "relative", zIndex: 1 }}>{icon}</div>
                <div style={{
                  fontSize: 11, fontWeight: isActive ? 700 : 400,
                  letterSpacing: ".1px", lineHeight: 1, whiteSpace: "nowrap",
                  position: "relative", zIndex: 1,
                }}>{label}</div>
              </button>
            );
          })}
        </div>}
      </div>

      {/* Sync user into ProfileContext */}
      {user && <UserSync user={user} />}

      {/* PDF Viewer — page level, covers navbar */}
      {openThesis && <PDFViewer thesis={openThesis} onClose={() => setOpenThesis(null)} />}

      {/* ── Double back-press toast ── */}
      {showBackToast && (
        <div style={{
          position: "fixed", bottom: 80, left: "50%", transform: "translateX(-50%)",
          background: "rgba(0,0,0,0.75)", color: "#fff",
          fontSize: 13, fontWeight: 500, letterSpacing: ".2px",
          padding: "10px 10px", borderRadius: 99,
          pointerEvents: "none", zIndex: 9999,
          animation: "fadeInUp .2s ease",
        }}>
          Appuyez encore pour quitter
        </div>
      )}
    </>
  );
}

export default function Page() {
  // ── Auth state ────────────────────────────────────────────────
  const [user, setUser]       = useState<UserProfile | null>(null);
  const [hydrated, setHydrated] = useState(false); // true once localStorage check is done
  const { setUser: setProfileUser } = useProfile();

  // ── Rehydrate session from localStorage on first mount ───────
  // Reads the saved user ID, fetches fresh data from DB, and
  // restores the session — no login screen needed on reload.
  // Also checks for civique_post_prefill (set before a candidacy reload)
  // so the community compose box opens with the draft post on return.
  useEffect(() => {
    const savedId = localStorage.getItem(SESSION_KEY);
    if (!savedId) {
      setHydrated(true);
      return;
    }
    getUserById(savedId).then(({ user: saved }) => {
      if (saved) {
        setUser(saved);
        setProfileUser(saved);
      } else {
        // ID in storage is stale (user deleted, DB reset, etc.) — clear it
        localStorage.removeItem(SESSION_KEY);
      }
      // ── Post-candidacy redirect ──────────────────────────────
      // If a candidacy registration just triggered a reload, restore
      // the community tab with the pre-filled post draft.
      const prefill = localStorage.getItem("civique_post_prefill");
      if (prefill) {
        localStorage.removeItem("civique_post_prefill");
        setActiveTab("community");
        setComposePrefill(prefill);
      }
      // Shared-post deep link (/?post=<id>) -> open the community tab
      const sharedPost = new URLSearchParams(window.location.search).get("post");
      if (sharedPost) {
        setActiveTab("community");
        window.history.replaceState(null, "", window.location.pathname);
      }
      setHydrated(true);
    });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ── Called when the user completes AuthFlow (sign-in or register) ──
  // Saves the user's ID so they stay logged in across reloads.
  const handleAuth = useCallback((u: UserProfile) => {
    setUser(u);
    setProfileUser(u);
    localStorage.setItem(SESSION_KEY, u.id);
  }, [setProfileUser]);

  // Re-fetch current user from DB and push fresh badge/role into all contexts.
  // Called by ElectionContext after endElection and resetElection.
  const handleUserRefresh = useCallback(async () => {
    if (!user) return;
    const { user: fresh } = await signInUser(user.matricule, user.nom);
    if (fresh) {
      setUser(fresh);
      setProfileUser(fresh);
      localStorage.setItem(SESSION_KEY, fresh.id);
    }
  }, [user, setProfileUser]);

  // ── Live state ─────────────────────────
  const [vA,    setVA]    = useState(INITIAL_VOTES_A);
  const [vB,    setVB]    = useState(INITIAL_VOTES_B);
  const [rep,   setRep]   = useState(INITIAL_REPORTING);
  const [depts, setDepts] = useState<Dept[]>(DEPTS);

  // ── Persist active tab + selected race across PWA background kills ──
  const [activeTab, setActiveTabRaw]   = useState<"results"|"vote"|"community">(() => {
    if (typeof window === "undefined") return "community";
    return (localStorage.getItem("civique_active_tab") as any) ?? "community";
  });
  const setActiveTab = (t: "results"|"vote"|"community") => {
    setActiveTabRaw(t);
    localStorage.setItem("civique_active_tab", t);
  };

  const [communityFeed, setCommunityFeed] = useState<"all"|"mine">("all");
  const [openThesis, setOpenThesis] = useState<Thesis | null>(null);
  const [composePrefill, setComposePrefill] = useState("");
  const C = useC();
  const { t } = useLang();
  // ── Responsive ─────────────────────────
  // 0 during SSR — return null to avoid hydration mismatch
  const vw = useWindowWidth();

  // Vote counts are driven by real DB data via ElectionContext (allVotes).

  // ── Render guard ───────────────────────
  // vw = 0 means the browser hasn't measured yet (SSR).
  // hydrated = false means we're still checking localStorage.
  // Returning null prevents a flash of wrong layout.
  if (vw === 0 || !hydrated) return null;

  // ── Auth gate — show AuthFlow until user is set ────────────
  if (!user) {
    return (
      <>
        <style>{CSS}</style>
        <AuthFlow onAuth={handleAuth} />
      </>
    );
  }

  return (
    <>
      {/* Inject global keyframes once */}
      <style>{CSS}</style>

      {/* Adaptive shell: phone / tablet / laptop handled inside AppShell */}
      {(
        <ElectionProvider user={user} onUserRefresh={handleUserRefresh}>
          <AppShell
            user={user}
            vA={vA} vB={vB} rep={rep} depts={depts}
            activeTab={activeTab} setActiveTab={setActiveTab}
            communityFeed={communityFeed} setCommunityFeed={setCommunityFeed}
            openThesis={openThesis} setOpenThesis={setOpenThesis}
            composePrefill={composePrefill} setComposePrefill={setComposePrefill}
            onBadgeGranted={() => { /* badge only awarded to winners by endElection */ }}
          /> 
        </ElectionProvider>
      )}
    </>
  );
}