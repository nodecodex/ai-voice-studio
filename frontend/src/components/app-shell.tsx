"use client";

import { useQuery } from "@tanstack/react-query";
import {
  ArrowUpRight,
  AudioWaveform,
  Film,
  FolderKanban,
  History,
  LayoutDashboard,
  Menu,
  Mic,
  Mic2,
  Settings,
  Users,
  X,
} from "lucide-react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState, type ReactNode } from "react";
import { Button } from "@/components/ui/primitives";
import { api } from "@/lib/api";
import { cn } from "@/lib/utils";

const NAV_ITEMS = [
  { href: "/dashboard", label: "Dashboard", icon: LayoutDashboard },
  { href: "/tts", label: "Text to Speech", icon: Mic2 },
  { href: "/stt", label: "Voice to Text", icon: Mic },
  { href: "/voices", label: "Voice Library", icon: Users },
  { href: "/dubbing", label: "Dubbing", icon: Film },
  { href: "/projects", label: "My Projects", icon: FolderKanban },
  { href: "/history", label: "Audio History", icon: History },
  { href: "/settings", label: "Settings", icon: Settings },
];

export function AppShell({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const [mobileOpen, setMobileOpen] = useState(false);
  const isLanding = pathname === "/";

  const healthQuery = useQuery({
    queryKey: ["health"],
    queryFn: api.getHealth,
    refetchInterval: 30_000,
    enabled: !isLanding,
  });

  if (isLanding) {
    return <>{children}</>;
  }

  const readyCount = healthQuery.data?.ready_models.length ?? 0;
  const backendOnline = healthQuery.isSuccess;

  const sidebarContent = (
    <div className="flex h-full min-h-0 flex-col bg-[#FFFFFF]">
      {/* Brand header */}
      <div className="flex items-center justify-between px-5 py-5 border-b border-black/12">
        <Link href="/" className="flex items-center gap-2.5" onClick={() => setMobileOpen(false)}>
          <div className="flex h-9 w-9 items-center justify-center bg-[#3B5BFF] text-[#FFE600] border border-[#000000]">
            <AudioWaveform className="h-4 w-4" />
          </div>
          <div className="leading-tight">
            <div className="font-display text-[15px] font-semibold text-[#000000] tracking-[-0.02em]">
              Voice <span className="font-sans-accent text-[#3B5BFF]">Studio</span>
            </div>
            <div className="text-[10px] uppercase tracking-[0.06em] text-[#666666]">
              Local Open-Source
            </div>
          </div>
        </Link>
        <button
          type="button"
          className="lg:hidden p-1.5 text-[#000000] border border-black/15 hover:bg-[#F7F8FC] cursor-pointer"
          aria-label="Close navigation"
          onClick={() => setMobileOpen(false)}
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Navigation links */}
      <nav aria-label="Primary navigation" className="flex-1 space-y-1 px-3 py-4 overflow-y-auto">
        {NAV_ITEMS.map(({ href, label, icon: Icon }) => {
          const active = href === "/" ? pathname === "/" : pathname.startsWith(href);
          return (
            <Link
              key={href}
              href={href}
              onClick={() => setMobileOpen(false)}
              aria-current={active ? "page" : undefined}
              className={cn(
                "flex items-center gap-3 px-3 py-2.5 text-[13px] transition-colors border-l-[3px]",
                active
                  ? "border-[#3B5BFF] bg-[#EEF1FF] text-[#000000] font-semibold"
                  : "border-transparent text-[#444444] hover:bg-[#F7F8FC] hover:text-[#000000] font-medium"
              )}
            >
              <Icon className={cn("h-4 w-4 shrink-0", active ? "text-[#3B5BFF]" : "text-[#666666]")} />
              <span>{label}</span>
            </Link>
          );
        })}
      </nav>

      {/* Inverted deep-blue terminal status block echoing DESIGN.md footer */}
      <div className="bg-[#2A3FCC] text-[#FFFFFF] p-4 text-xs space-y-2 border-t border-[#000000]">
        <div className="flex items-center justify-between">
          <span className="text-white/80 uppercase tracking-[0.04em] text-[10px]">Backend API</span>
          <span className="inline-flex items-center gap-1.5 font-semibold text-[#FFFFFF]">
            <span
              className={cn(
                "h-2 w-2 rounded-full",
                backendOnline ? "bg-[#FFE600]" : healthQuery.isLoading ? "bg-white/70" : "bg-[#FCA5A5]"
              )}
            />
            {backendOnline ? "Online" : healthQuery.isLoading ? "Checking" : "Offline"}
          </span>
        </div>
        <div className="flex items-center justify-between">
          <span className="text-white/80 uppercase tracking-[0.04em] text-[10px]">Ready Models</span>
          <span className="font-mono-num font-semibold text-[#FFE600]">{readyCount}</span>
        </div>
        <p className="pt-1 text-[11px] text-white/75 border-t border-white/15">
          100% local · Zero paid cloud APIs
        </p>
      </div>
    </div>
  );

  return (
    <div className="min-h-screen flex bg-[#FFFFFF] text-[#000000] lg:h-dvh lg:overflow-hidden">
      {/* Desktop fixed full-height sidebar (never scrolls) */}
      <aside className="hidden lg:flex lg:flex-col lg:w-60 lg:h-full shrink-0 border-r border-black/15 bg-[#FFFFFF]">
        {sidebarContent}
      </aside>

      {/* Mobile / tablet slide-over drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 lg:hidden flex">
          <div className="w-64 bg-[#FFFFFF] border-r border-[#000000] h-full shadow-2xl">
            {sidebarContent}
          </div>
          <button
            type="button"
            aria-label="Close navigation backdrop"
            className="flex-1 bg-black/45 cursor-pointer"
            onClick={() => setMobileOpen(false)}
          />
        </div>
      ) : null}

      <div
        data-app-scroll-pane="true"
        className="flex-1 min-w-0 flex flex-col lg:h-full lg:overflow-y-auto lg:overscroll-contain"
      >
        {/* Compact mobile/tablet top header */}
        <header className="lg:hidden sticky top-0 z-30 flex items-center justify-between border-b border-black/15 bg-[#FFFFFF] px-4 h-14">
          <button
            type="button"
            onClick={() => setMobileOpen(true)}
            aria-label="Open navigation"
            className="p-2 border border-black/20 text-[#000000] hover:bg-[#F7F8FC] cursor-pointer"
          >
            <Menu className="h-4 w-4" />
          </button>
          <span className="font-display text-base font-semibold text-[#000000]">
            Voice <span className="font-sans-accent text-[#3B5BFF]">Studio</span>
          </span>
          <Link
            href="/tts"
            className="inline-flex items-center px-2.5 h-8 bg-[#FFE600] text-[#000000] border border-[#000000] text-[10px] font-semibold uppercase tracking-[0.04em]"
          >
            Studio
          </Link>
        </header>

        <main className="flex-1 w-full max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-8 lg:py-10">
          {children}
        </main>

        {/* DESIGN.md Deep-Blue Terminal Footer Band */}
        <footer className="mt-12 bg-[#2A3FCC] text-[#FFFFFF] border-t border-[#000000]">
          <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-10 grid grid-cols-1 md:grid-cols-12 gap-8 items-start">
            <div className="md:col-span-5 space-y-2">
              <div className="text-[11px] uppercase tracking-[0.08em] text-white/75">
                AI Voice Studio
              </div>
              <div className="font-display text-2xl sm:text-3xl font-medium leading-tight">
                Private, offline{" "}
                <span className="font-sans-accent text-[#FFE600]">narration</span> built for Hindi,
                Hinglish & English.
              </div>
            </div>

            <div className="md:col-span-3 space-y-2">
              <div className="text-[11px] uppercase tracking-[0.08em] text-white/75 mb-3">
                Workspace
              </div>
              <ul className="space-y-1.5 text-sm">
                <li><Link href="/tts" className="text-white/90 hover:text-[#FFE600]">Text to Speech</Link></li>
                <li><Link href="/stt" className="text-white/90 hover:text-[#FFE600]">Voice to Text</Link></li>
                <li><Link href="/voices" className="text-white/90 hover:text-[#FFE600]">Voice Library</Link></li>
                <li><Link href="/dubbing" className="text-white/90 hover:text-[#FFE600]">Dubbing</Link></li>
                <li><Link href="/projects" className="text-white/90 hover:text-[#FFE600]">My Projects</Link></li>
              </ul>
            </div>

            <div className="md:col-span-4 space-y-4">
              <div className="text-[11px] uppercase tracking-[0.08em] text-white/75">
                Start Creating
              </div>
              <p className="text-sm text-white/85 leading-relaxed">
                Paste a script and synthesize real local WAV or MP3 audio with FFmpeg mastering.
              </p>
              <div className="flex flex-wrap gap-2">
                <Link href="/tts">
                  <Button variant="primary" size="md">
                    Open Studio
                    <ArrowUpRight className="h-3.5 w-3.5" />
                  </Button>
                </Link>
              </div>
            </div>
          </div>

          <div className="border-t border-white/15">
            <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-10 py-4 flex flex-col sm:flex-row sm:items-center justify-between gap-2 text-xs text-white/75">
              <span>Local-only binding (127.0.0.1) · Kokoro v1.0 ONNX (Apache 2.0 / MIT)</span>
              <span>Zero external telemetry · Zero paid APIs</span>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
