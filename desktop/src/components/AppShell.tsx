import type { ReactNode } from "react";
import {
  AudioWaveform,
  History,
  LayoutDashboard,
  Menu,
  Mic,
  Settings,
  Sparkles,
  Volume2,
  X,
} from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import type { NavSection } from "@/types/desktop";
import { clsx } from "clsx";

const NAV_ITEMS: { id: NavSection; label: string; icon: typeof LayoutDashboard }[] = [
  { id: "dashboard", label: "Dashboard", icon: LayoutDashboard },
  { id: "stt", label: "Speech to Text", icon: Mic },
  { id: "tts", label: "Text to Speech", icon: Volume2 },
  { id: "enhance", label: "AI Text Enhancement", icon: Sparkles },
  { id: "history", label: "History", icon: History },
  { id: "settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: ReactNode }) {
  const { section, setSection, mobileNavOpen, setMobileNavOpen, backend, appInfo } =
    useAppStore();

  const sidebarContent = (
    <div
      className="flex h-full flex-col"
      style={{ backgroundColor: "var(--bg-surface)" }}
    >
      {/* Brand header */}
      <div
        className="flex items-center justify-between gap-2 px-5 py-5"
        style={{ borderBottom: "1px solid var(--border-subtle)" }}
      >
        <button
          type="button"
          onClick={() => setSection("dashboard")}
          className="flex cursor-pointer items-center gap-2.5 text-left"
        >
          <div
            className="flex h-9 w-9 shrink-0 items-center justify-center border border-[#000000]"
            style={{ backgroundColor: "#3B5BFF", color: "#FFE600" }}
          >
            <AudioWaveform className="h-4 w-4" />
          </div>
          <div className="min-w-0 leading-tight">
            <div className="truncate font-display text-[15px] font-semibold tracking-[-0.02em]">
              Voice <span style={{ color: "var(--accent)" }}>Studio</span>
            </div>
            <div
              className="truncate text-[10px] uppercase tracking-[0.06em]"
              style={{ color: "var(--ink-secondary)" }}
            >
              Desktop v{appInfo?.version ?? "0.2.0"} · Phase {appInfo?.phase_completed ?? 10}
            </div>
          </div>
        </button>
        <button
          type="button"
          className="cursor-pointer p-1.5 lg:hidden"
          style={{ border: "1px solid var(--border-subtle)" }}
          aria-label="Close navigation"
          onClick={() => setMobileNavOpen(false)}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation links */}
      <nav aria-label="Primary navigation" className="flex-1 space-y-1 overflow-y-auto px-3 py-4">
        {NAV_ITEMS.map(({ id, label, icon: Icon }) => {
          const active = section === id;
          return (
            <button
              key={id}
              type="button"
              onClick={() => setSection(id)}
              aria-current={active ? "page" : undefined}
              className={clsx(
                "flex w-full cursor-pointer items-center gap-3 border-l-[3px] px-3 py-2.5 text-left text-[13px] transition-colors",
                active ? "font-semibold" : "font-medium hover:opacity-85"
              )}
              style={
                active
                  ? {
                      borderLeftColor: "var(--accent)",
                      backgroundColor: "var(--accent-soft)",
                      color: "var(--ink-primary)",
                    }
                  : {
                      borderLeftColor: "transparent",
                      color: "var(--ink-secondary)",
                    }
              }
            >
              <Icon
                className="h-4 w-4 shrink-0"
                style={{ color: active ? "var(--accent)" : "var(--ink-secondary)" }}
              />
              <span className="truncate">{label}</span>
            </button>
          );
        })}
      </nav>

      {/* Deep-blue terminal surface matching DESIGN.md footer */}
      <div
        className="space-y-2 border-t border-[#000000] p-4 text-xs text-[#FFFFFF]"
        style={{ backgroundColor: "#2A3FCC" }}
      >
        <div className="flex items-center justify-between gap-2">
          <span className="text-[10px] uppercase tracking-[0.05em] text-white/80">
            Local Sidecar
          </span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#FFFFFF]">
            <span
              className="h-2 w-2 rounded-full"
              style={{
                backgroundColor: backend?.online ? "#FFE600" : "#FCA5A5",
              }}
            />
            {backend?.online ? "Online" : "Offline"}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-[10px] uppercase tracking-[0.05em] text-white/80">
            Ready Models
          </span>
          <span className="font-mono font-semibold text-[#FFE600]">
            {backend?.ready_models.length ?? 0}
          </span>
        </div>
        <div className="border-t border-white/15 pt-1.5 text-[11px] leading-snug text-white/80">
          100% local · Zero external upload
        </div>
      </div>
    </div>
  );

  return (
    <div className="min-h-dvh" style={{ backgroundColor: "var(--bg-canvas)" }}>
      {/* Fixed desktop sidebar */}
      <aside
        className="hidden lg:fixed lg:inset-y-0 lg:left-0 lg:z-30 lg:flex lg:w-60 lg:flex-col"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderRight: "1px solid var(--border-subtle)",
        }}
      >
        {sidebarContent}
      </aside>

      {/* Mobile header */}
      <header
        className="sticky top-0 z-20 flex h-14 items-center justify-between px-4 lg:hidden"
        style={{
          backgroundColor: "var(--bg-surface)",
          borderBottom: "1px solid var(--border-subtle)",
        }}
      >
        <button
          type="button"
          className="inline-flex cursor-pointer items-center gap-2 px-2.5 py-1.5 text-xs font-semibold uppercase tracking-[0.04em]"
          style={{
            border: "1px solid var(--border-strong)",
            backgroundColor: "var(--bg-surface)",
            color: "var(--ink-primary)",
          }}
          aria-label="Open navigation"
          onClick={() => setMobileNavOpen(true)}
        >
          <Menu className="h-4 w-4" />
          <span>Menu</span>
        </button>
        <span className="font-display text-base font-semibold tracking-[-0.02em]">
          Voice <span style={{ color: "var(--accent)" }}>Studio</span>
        </span>
        <button
          type="button"
          onClick={() => setSection("stt")}
          className="btn-cta"
          style={{ minHeight: "2rem", padding: "0.25rem 0.6rem", fontSize: "0.625rem" }}
        >
          Dictate
        </button>
      </header>

      {/* Mobile drawer */}
      {mobileNavOpen && (
        <div className="fixed inset-0 z-40 lg:hidden">
          <div
            className="absolute inset-0 bg-black/45"
            onClick={() => setMobileNavOpen(false)}
            aria-hidden="true"
          />
          <aside
            className="absolute inset-y-0 left-0 w-64 max-w-[85vw] shadow-2xl"
            style={{
              backgroundColor: "var(--bg-surface)",
              borderRight: "1px solid var(--border-strong)",
            }}
          >
            {sidebarContent}
          </aside>
        </div>
      )}

      {/* Scrollable main content */}
      <main className="min-h-dvh lg:pl-60">
        <div className="mx-auto max-w-6xl px-5 py-6 sm:px-8 sm:py-8">
          {children}
        </div>
      </main>
    </div>
  );
}
