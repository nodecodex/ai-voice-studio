"use client";

import { AudioWaveform, Download, Menu, X } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/primitives";

const LINKS = [
  { href: "#features", label: "Features" },
  { href: "#metrics", label: "Benchmarks" },
  { href: "#pricing", label: "Free Forever" },
  { href: "#download", label: "Desktop App" },
  { href: "/dashboard", label: "Web Studio" },
];

export function LandingHeader() {
  const [open, setOpen] = useState(false);

  return (
    <header className="sticky top-0 z-40 w-full border-b border-black/12 bg-[#FFFFFF]">
      <div className="mx-auto flex h-16 max-w-7xl items-center justify-between gap-4 px-5 sm:px-8">
        <Link href="/" className="flex items-center gap-2.5 shrink-0">
          <div className="flex h-9 w-9 items-center justify-center border border-[#000000] bg-[#3B5BFF] text-[#FFE600]">
            <AudioWaveform className="h-4 w-4" />
          </div>
          <span className="font-display text-lg font-medium tracking-[-0.02em] text-[#000000]">
            Voice <span className="font-sans-accent font-semibold text-[#3B5BFF]">Studio</span>
          </span>
        </Link>

        <nav aria-label="Landing navigation" className="hidden md:flex items-center gap-7 text-sm text-[#000000]">
          {LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              className="whitespace-nowrap tracking-[0.01em] hover:text-[#3B5BFF] transition-colors"
            >
              {item.label}
            </Link>
          ))}
        </nav>

        <div className="flex items-center gap-2.5 shrink-0">
          <a href="/downloads/windows" download className="hidden sm:inline-block">
            <Button variant="primary" size="sm">
              <Download className="h-3.5 w-3.5" />
              Download App
            </Button>
          </a>
          <button
            type="button"
            aria-label={open ? "Close menu" : "Open menu"}
            aria-expanded={open}
            onClick={() => setOpen((v) => !v)}
            className="inline-flex md:hidden h-10 w-10 items-center justify-center border border-[#000000] bg-[#FFFFFF] text-[#000000] cursor-pointer"
          >
            {open ? <X className="h-4 w-4" /> : <Menu className="h-4 w-4" />}
          </button>
        </div>
      </div>

      {open && (
        <div className="border-t border-black/12 bg-[#FFFFFF] px-5 py-4 md:hidden space-y-2">
          {LINKS.map((item) => (
            <Link
              key={item.href}
              href={item.href}
              onClick={() => setOpen(false)}
              className="block py-2 text-sm font-medium text-[#000000] border-b border-black/8 last:border-0"
            >
              {item.label}
            </Link>
          ))}
          <div className="pt-2">
            <a href="/downloads/windows" download className="block" onClick={() => setOpen(false)}>
              <Button variant="primary" size="lg" className="w-full">
                <Download className="h-4 w-4" />
                Download Windows App
              </Button>
            </a>
          </div>
        </div>
      )}
    </header>
  );
}
