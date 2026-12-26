import {
  ArrowRight,
  Check,
  Download,
  Keyboard,
  Lock,
  Mic,
  Mic2,
  ShieldCheck,
  Sparkles,
} from "lucide-react";
import Link from "next/link";
import { LandingHeader } from "@/components/landing-header";
import { Button } from "@/components/ui/primitives";

const INSTALLER_SHA256 = "315871919D7FEA3D927FA139959E0DACEB595E1810BF63249FA55461C1250C68";

const METRICS = [
  {
    value: "0.31×",
    label: "Measured English STT real-time factor on CPU (faster-whisper small int8).",
  },
  {
    value: "2.39 MB",
    label: "Compressed Windows x64 NSIS desktop installer built with Rust & Tauri 2.",
  },
  {
    value: "337 MB",
    label: "Default Kokoro v1.0 ONNX voice pack covering Hindi, Hinglish & English.",
  },
  {
    value: "Ctrl+Space",
    label: "Default system-wide Windows voice typing shortcut (Toggle & Push-to-Talk).",
  },
  {
    value: "0",
    label: "Mandatory paid cloud APIs. Core TTS, STT, and VAD run 100% locally.",
  },
  {
    value: "50 / 50",
    label: "Passing automated checks (28 Python pytest + 22 Rust tests incl. live hardware).",
  },
];

const FEATURES = [
  {
    icon: Mic2,
    title: "Natural Text-to-Speech Studio",
    description:
      "Generate crisp Hindi Devanagari, Hinglish, and English narration with Kokoro v1.0 ONNX, chunk-level editing, FFmpeg loudness merging, WAV/MP3 export, and optional ElevenLabs-compatible API support.",
    href: "/tts",
    cta: "Open TTS Studio",
  },
  {
    icon: Mic,
    title: "Real-Time Speech-to-Text",
    description:
      "Speak naturally with native 16 kHz capture, pre-roll & hangover VAD, PARTIAL/FINAL overlap deduplication, custom technical vocabulary, and SQLite transcript history.",
    href: "/stt",
    cta: "Open Voice to Text",
  },
  {
    icon: Keyboard,
    title: "System-Wide Windows Dictation",
    description:
      "Press Ctrl+Space inside Chrome, VS Code, Notepad, Word, or WhatsApp Desktop. A non-focus-stealing overlay previews your words and inserts Unicode text safely via Win32 SendInput.",
    href: "#download",
    cta: "Get Desktop App",
  },
  {
    icon: Sparkles,
    title: "Optional AI Cleanup (Off by Default)",
    description:
      "AI enhancement stays OFF by default so raw transcripts are never overwritten. Use offline cleanup or plug in OpenRouter/Groq with API keys stored securely in Windows Credential Manager.",
    href: "/dashboard",
    cta: "Open Studio",
  },
];

const STACK = [
  "Kokoro v1.0 ONNX",
  "faster-whisper",
  "Silero VAD v6",
  "Tauri 2 + Rust",
  "Next.js 16",
  "FFmpeg 9.1",
  "SQLite WAL",
];

export default function LandingPage() {
  return (
    <div className="min-h-dvh bg-[#FFFFFF] text-[#000000]">
      <LandingHeader />

      {/* 1. Editorial Hero Band (DESIGN.md: mixed serif + electric blue sans headline + 3D graphic) */}
      <section className="w-full border-b border-black/12 bg-[#FFFFFF]">
        <div className="mx-auto grid max-w-7xl grid-cols-1 items-center gap-12 px-5 py-16 sm:px-8 lg:grid-cols-12 lg:py-24">
          <div className="lg:col-span-7 space-y-6 text-center lg:text-left">
            <div className="inline-flex items-center gap-2 border border-[#000000] bg-[#FFE600] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.06em] text-[#000000]">
              <ShieldCheck className="h-3.5 w-3.5 shrink-0 text-[#000000]" />
              100% Free · No Login Required
            </div>

            <h1 className="font-display text-[3rem] font-medium leading-[1.08] tracking-[-0.02em] text-[#000000] sm:text-[3.75rem] lg:text-[4rem]">
              We Turn{" "}
              <span className="font-sans-accent font-semibold text-[#3B5BFF]">Voice</span>{" "}
              Into Studio Audio &amp; Instant Text.
            </h1>

            <p className="mx-auto max-w-xl text-base leading-[1.6] text-[#666666] lg:mx-0">
              AI Voice Studio combines ElevenLabs-style Hindi, Hinglish &amp; English Text-to-Speech
              with Wispr Flow-style real-time dictation across any Windows app—powered by Rust,
              Tauri 2, and local open-source AI models.
            </p>

            <div className="flex flex-wrap items-center justify-center gap-3 pt-2 lg:justify-start">
              <a href="/downloads/windows" download>
                <Button variant="primary" size="lg">
                  <Download className="h-4 w-4" />
                  Download for Windows (.exe)
                </Button>
              </a>
              <Link href="/dashboard">
                <Button variant="secondary" size="lg">
                  Launch Web Studio
                  <ArrowRight className="h-4 w-4" />
                </Button>
              </Link>
            </div>

            <p className="text-xs text-[#666666]">
              100% Free Forever · No account or login needed · v0.2.0 · 2.39 MB Windows installer
            </p>
          </div>

          <div className="lg:col-span-5 flex justify-center lg:justify-end">
            <img
              src="/images/hero-mic-3d.jpg"
              alt="3D electric blue and white studio condenser microphone representing local AI voice synthesis and real-time speech recognition"
              className="w-64 sm:w-80 lg:w-[22rem] xl:w-[26rem] h-auto object-contain mix-blend-multiply select-none"
            />
          </div>
        </div>
      </section>

      {/* 2. Full-width Open-Source Trust Bar */}
      <section aria-label="Built on open-source technologies" className="border-b border-black/12 bg-[#FFFFFF] py-10">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 text-center space-y-5">
          <p className="text-xs uppercase tracking-[0.1em] text-[#666666]">
            Built on proven open-source foundations
          </p>
          <div className="flex flex-wrap items-center justify-center gap-x-10 gap-y-3 text-sm font-semibold tracking-tight text-[#000000]/65">
            {STACK.map((item) => (
              <span key={item}>{item}</span>
            ))}
          </div>
        </div>
      </section>

      {/* 3. Manifesto + 2x3 Metric Card Grid + Right 3D Equalizer (DESIGN.md About Rhythm) */}
      <section id="metrics" className="bg-[#FFFFFF] py-20 lg:py-24 border-b border-black/12">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 space-y-12">
          <div className="max-w-3xl space-y-3">
            <h2 className="font-display text-3xl sm:text-[2.5rem] font-medium leading-[1.15] tracking-[-0.02em] text-[#000000]">
              Built for creators &amp; developers who want{" "}
              <span className="font-sans-accent font-semibold text-[#3B5BFF]">privacy</span>{" "}
              without sacrificing speed.
            </h2>
            <p className="text-base leading-[1.6] text-[#666666]">
              Every metric below is measured on a real mid-range Windows laptop (Ryzen 5 5600H,
              16 GB RAM, CPU inference)—no synthetic cloud hype.
            </p>
          </div>

          <div className="grid grid-cols-1 items-center gap-10 lg:grid-cols-12">
            <div className="grid grid-cols-1 gap-5 sm:grid-cols-2 lg:col-span-8">
              {METRICS.map((m) => (
                <div
                  key={m.value}
                  className="rounded-[0.5rem] border border-black/12 bg-[#FFFFFF] p-8"
                >
                  <div className="font-sans-accent text-[2.5rem] font-normal leading-[1.1] tracking-[-0.02em] text-[#3B5BFF]">
                    {m.value}
                  </div>
                  <p className="mt-3 text-sm leading-[1.6] text-[#666666]">{m.label}</p>
                </div>
              ))}
            </div>

            <div className="flex justify-center lg:col-span-4 lg:justify-end">
              <img
                src="/images/studio-wave-3d.jpg"
                alt="3D blue and white equalizer waveform blocks illustrating local audio processing and voice metrics"
                className="w-64 sm:w-72 lg:w-full max-w-sm h-auto object-contain mix-blend-multiply select-none"
              />
            </div>
          </div>
        </div>
      </section>

      {/* 4. SaaS Product Features Grid */}
      <section id="features" className="bg-[#FFFFFF] py-20 lg:py-24 border-b border-black/12">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 space-y-12">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-sans-accent text-3xl sm:text-[2.5rem] font-normal leading-[1.2] tracking-[-0.01em] text-[#000000]">
              Everything in one studio.
            </h2>
            <p className="text-base leading-[1.6] text-[#666666]">
              Switch seamlessly between Speech → Text, Text → Speech, and AI-enhanced scripts across
              both web and native Windows desktop.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {FEATURES.map(({ icon: Icon, title, description, href, cta }) => (
              <div
                key={title}
                className="flex flex-col justify-between rounded-[0.5rem] border border-black/12 bg-[#FFFFFF] p-8"
              >
                <div className="space-y-4">
                  <div className="inline-flex h-10 w-10 items-center justify-center border border-[#000000] bg-[#FFFFFF] text-[#3B5BFF]">
                    <Icon className="h-5 w-5" />
                  </div>
                  <h3 className="font-display text-2xl font-medium tracking-[-0.01em] text-[#000000]">
                    {title}
                  </h3>
                  <p className="text-sm leading-[1.6] text-[#666666]">{description}</p>
                </div>
                <div className="pt-6">
                  <Link
                    href={href}
                    className="inline-flex items-center gap-1.5 text-xs font-semibold uppercase tracking-[0.04em] text-[#3B5BFF] hover:underline"
                  >
                    {cta}
                    <ArrowRight className="h-3.5 w-3.5" />
                  </Link>
                </div>
              </div>
            ))}
          </div>
        </div>
      </section>

      {/* 5. 100% Free Forever Pricing Transparency Band */}
      <section id="pricing" className="bg-[#FFFFFF] py-20 lg:py-24 border-b border-black/12">
        <div className="mx-auto max-w-7xl px-5 sm:px-8 space-y-12">
          <div className="max-w-2xl space-y-2">
            <h2 className="font-display text-3xl sm:text-[2.5rem] font-medium leading-[1.15] tracking-[-0.02em] text-[#000000]">
              Core studio is{" "}
              <span className="font-sans-accent font-semibold text-[#3B5BFF]">100% free</span>{" "}
              forever.
            </h2>
            <p className="text-base leading-[1.6] text-[#666666]">
              No subscriptions, no hidden usage limits, no watermarks, and no credit card needed.
              Everything runs on your own machine—optional cloud APIs are strictly bring-your-own-key
              and OFF by default.
            </p>
          </div>

          <div className="grid grid-cols-1 gap-6 md:grid-cols-2">
            {/* Free forever local card */}
            <div className="flex flex-col justify-between rounded-[0.5rem] border-2 border-[#000000] bg-[#FFFFFF] p-8">
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#3B5BFF]">
                    Local Studio (Default)
                  </span>
                  <span className="border border-[#000000] bg-[#FFE600] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#000000]">
                    100% Free Forever
                  </span>
                </div>

                <div className="flex items-baseline gap-2">
                  <span className="font-sans-accent text-[3rem] font-semibold leading-none tracking-[-0.03em] text-[#000000]">
                    ₹0 / $0
                  </span>
                  <span className="text-sm text-[#666666]">forever · unlimited local use</span>
                </div>

                <ul className="space-y-2.5 text-sm text-[#000000]">
                  {[
                    "Kokoro v1.0 ONNX TTS (Hindi, Hinglish & English, WAV/MP3 export)",
                    "Real-time faster-whisper STT + Silero VAD v6 (offline)",
                    "System-wide Windows dictation (Ctrl+Space + floating overlay)",
                    "Offline rule-based text cleanup & developer vocabulary casing",
                    "Local dubbing audio extraction, chunk editor & FFmpeg merge",
                    "Zero login or signup required — install & start immediately",
                    "Zero usage caps, zero watermarks, zero audio uploads",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="h-4 w-4 shrink-0 text-[#3B5BFF] mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-8">
                <a href="/downloads/windows" download className="inline-block w-full sm:w-auto">
                  <Button variant="primary" size="lg" className="w-full sm:w-auto">
                    <Download className="h-4 w-4" />
                    Download Free for Windows
                  </Button>
                </a>
              </div>
            </div>

            {/* Honest optional BYOK card */}
            <div className="flex flex-col justify-between rounded-[0.5rem] border border-black/15 bg-[#FFFFFF] p-8">
              <div className="space-y-5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-semibold uppercase tracking-[0.06em] text-[#666666]">
                    Optional Cloud Add-Ons
                  </span>
                  <span className="border border-black/20 bg-[#F7F8FC] px-2.5 py-0.5 text-[11px] font-semibold uppercase tracking-[0.04em] text-[#666666]">
                    Off by Default
                  </span>
                </div>

                <div className="flex items-baseline gap-2">
                  <span className="font-sans-accent text-[3rem] font-semibold leading-none tracking-[-0.03em] text-[#000000]">
                    BYOK
                  </span>
                  <span className="text-sm text-[#666666]">only if you connect your own key</span>
                </div>

                <p className="text-sm leading-[1.6] text-[#666666]">
                  You never need these to use AI Voice Studio. If you want cloud LLMs or third-party
                  voices, connect your own API key securely inside Windows Credential Manager:
                </p>

                <ul className="space-y-2.5 text-sm text-[#666666]">
                  {[
                    "OpenRouter API for LLM grammar/style cleanup (billed by provider if used)",
                    "Groq API for fast cloud text enhancement (provider free tier / billing)",
                    "ElevenLabs-compatible API for optional cloud TTS voices",
                  ].map((item) => (
                    <li key={item} className="flex items-start gap-2.5">
                      <Check className="h-4 w-4 shrink-0 text-[#666666] mt-0.5" />
                      <span>{item}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <div className="pt-8">
                <Link href="/dashboard" className="inline-block w-full sm:w-auto">
                  <Button variant="secondary" size="lg" className="w-full sm:w-auto">
                    Explore Web Studio
                    <ArrowRight className="h-4 w-4" />
                  </Button>
                </Link>
              </div>
            </div>
          </div>
        </div>
      </section>

      {/* 6. Desktop App Download Conversion Band */}
      <section id="download" className="bg-[#FFFFFF] py-20 lg:py-24">
        <div className="mx-auto max-w-4xl px-5 sm:px-8 text-center space-y-6">
          <div className="inline-flex items-center gap-2 border border-[#000000] bg-[#FFFFFF] px-3 py-1 text-[11px] font-semibold uppercase tracking-[0.05em] text-[#000000]">
            <Lock className="h-3.5 w-3.5 text-[#3B5BFF]" />
            Windows 10 &amp; Windows 11 (x64)
          </div>
          <h2 className="font-display text-3xl sm:text-[2.75rem] font-medium leading-[1.1] tracking-[-0.02em] text-[#000000]">
            Download AI Voice Studio{" "}
            <span className="font-sans-accent font-semibold text-[#3B5BFF]">Desktop</span>.
          </h2>
          <p className="mx-auto max-w-2xl text-base leading-[1.6] text-[#666666]">
            Native Rust + Tauri 2 shell with global hotkeys, non-focus-stealing dictation overlay,
            Win32 Unicode Hindi insertion, Windows Credential Manager secrets, and system tray.
          </p>

          <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
            <a href="/downloads/windows" download>
              <Button variant="primary" size="lg">
                <Download className="h-4 w-4" />
                Download Installer (2.39 MB)
              </Button>
            </a>
            <Link href="/dashboard">
              <Button variant="secondary" size="lg">
                Launch Web Studio
              </Button>
            </Link>
          </div>

          <div className="mx-auto mt-8 max-w-3xl rounded-[0.5rem] border border-black/12 bg-[#FFFFFF] p-6 text-left text-xs text-[#666666] space-y-3">
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1.6fr_0.9fr_0.9fr] text-[#000000]">
              <div>
                <div className="uppercase tracking-[0.04em] text-[#666666] text-[10px]">File</div>
                <div className="mt-0.5 font-mono-num font-semibold whitespace-nowrap overflow-hidden text-ellipsis">
                  AI-Voice-Studio_0.2.0_x64-setup.exe
                </div>
              </div>
              <div>
                <div className="uppercase tracking-[0.04em] text-[#666666] text-[10px]">Version &amp; Size</div>
                <div className="mt-0.5 font-mono-num font-semibold">v0.2.0 · 2.39 MB</div>
              </div>
              <div>
                <div className="uppercase tracking-[0.04em] text-[#666666] text-[10px]">Privileges</div>
                <div className="mt-0.5 font-semibold">Per-user (No admin)</div>
              </div>
            </div>

            <div className="border-t border-black/10 pt-3">
              <div className="uppercase tracking-[0.04em] text-[10px] text-[#666666]">SHA-256 Checksum</div>
              <code className="mt-1 block break-all font-mono-num text-[11px] text-[#000000]">
                {INSTALLER_SHA256}
              </code>
            </div>

            <ul className="space-y-1.5 border-t border-black/10 pt-3">
              <li className="flex items-start gap-2">
                <Check className="h-3.5 w-3.5 shrink-0 text-[#3B5BFF] mt-0.5" />
                <span>
                  Local Python sidecar (<code>backend/.venv</code>), FFmpeg, and downloaded model
                  weights must be present alongside your deployment directory for offline TTS/STT.
                </span>
              </li>
              <li className="flex items-start gap-2">
                <Check className="h-3.5 w-3.5 shrink-0 text-[#3B5BFF] mt-0.5" />
                <span>
                  100% free &amp; no account required — launch directly into the studio after setup.
                </span>
              </li>
            </ul>
          </div>
        </div>
      </section>

      {/* 6. Inverted Deep Blue Terminal Footer (#2A3FCC) per DESIGN.md */}
      <footer className="relative overflow-hidden bg-[#2A3FCC] text-[#FFFFFF]">
        {/* Subtle decorative flat geometric rings echoing DESIGN.md right-edge bleed */}
        <div
          aria-hidden="true"
          className="pointer-events-none hidden lg:block absolute -right-24 -bottom-24 h-80 w-80 rounded-full border-[40px] border-white/10"
        />

        <div className="relative mx-auto max-w-7xl px-5 py-16 sm:px-8 lg:py-20">
          <div className="grid grid-cols-1 gap-12 lg:grid-cols-12">
            {/* Column 1: Large stacked primary navigation */}
            <div className="lg:col-span-5 space-y-3">
              {[
                { href: "/dashboard", label: "Dashboard" },
                { href: "/tts", label: "Text to Speech" },
                { href: "/stt", label: "Voice to Text" },
                { href: "/voices", label: "Voice Library" },
              ].map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="block font-sans-accent text-3xl sm:text-[2.25rem] font-normal leading-[1.2] tracking-[-0.01em] text-[#FFFFFF] hover:text-[#FFE600] transition-colors"
                >
                  {item.label}
                </Link>
              ))}
            </div>

            {/* Column 2: Studio links */}
            <div className="lg:col-span-2 space-y-3 text-sm">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-white/70">
                Studio
              </div>
              <ul className="space-y-2.5 text-white/90">
                <li><Link href="/dubbing" className="hover:text-[#FFE600]">Dubbing</Link></li>
                <li><Link href="/projects" className="hover:text-[#FFE600]">My Projects</Link></li>
                <li><Link href="/history" className="hover:text-[#FFE600]">Audio History</Link></li>
                <li><Link href="/settings" className="hover:text-[#FFE600]">Settings</Link></li>
              </ul>
            </div>

            {/* Column 3: Overview links */}
            <div className="lg:col-span-2 space-y-3 text-sm">
              <div className="text-[11px] font-semibold uppercase tracking-[0.06em] text-white/70">
                Product
              </div>
              <ul className="space-y-2.5 text-white/90">
                <li><Link href="#features" className="hover:text-[#FFE600]">Features</Link></li>
                <li><Link href="#metrics" className="hover:text-[#FFE600]">Benchmarks</Link></li>
                <li><Link href="#pricing" className="hover:text-[#FFE600]">Free Forever</Link></li>
                <li><Link href="#download" className="hover:text-[#FFE600]">Windows App</Link></li>
              </ul>
            </div>

            {/* Column 4: Final CTA */}
            <div className="lg:col-span-3 space-y-4">
              <h3 className="font-display text-2xl font-medium text-[#FFFFFF]">
                Ready to dictate &amp; synthesize offline?
              </h3>
              <a href="/downloads/windows" download className="inline-block">
                <Button variant="primary" size="lg">
                  <Download className="h-4 w-4" />
                  Download for Windows
                </Button>
              </a>
            </div>
          </div>

          <div className="mt-14 flex flex-wrap items-center justify-between gap-4 border-t border-white/20 pt-6 text-xs text-white/75">
            <span>© 2026 AI Voice Studio · Local-first open-source software</span>
            <span>Windows 10/11 · Kokoro v1.0 ONNX · faster-whisper · Tauri 2</span>
          </div>
        </div>
      </footer>
    </div>
  );
}
