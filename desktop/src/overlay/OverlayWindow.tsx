import { useEffect, useState } from "react";
import { listen, type UnlistenFn } from "@tauri-apps/api/event";
import { AlertCircle, CheckCircle2, Loader2, Mic, Square, X } from "lucide-react";
import { hideOverlayPreview, isTauriRuntime, stopGlobalDictation } from "@/services/tauri";
import type { OverlayPayload } from "@/types/desktop";

const DEFAULT_PAYLOAD: OverlayPayload = {
  state: "idle",
  preview_text: "",
  target_app: null,
  message: "Ready",
  always_on_top: true,
};

export function OverlayWindow() {
  const [payload, setPayload] = useState<OverlayPayload>(DEFAULT_PAYLOAD);

  useEffect(() => {
    document.documentElement.style.background = "transparent";
    document.body.style.background = "transparent";

    if (!isTauriRuntime()) return;

    let unlisten: UnlistenFn | undefined;
    void listen<OverlayPayload>("overlay://state", (evt) => {
      setPayload(evt.payload);
    }).then((fn) => {
      unlisten = fn;
    });
    return () => {
      unlisten?.();
    };
  }, []);

  const stateColor =
    payload.state === "listening"
      ? "#3B5BFF"
      : payload.state === "processing"
        ? "#2A3FCC"
        : payload.state === "completed"
          ? "#3B5BFF"
          : payload.state === "error"
            ? "#B91C1C"
            : "#000000";

  return (
    <div className="flex h-screen w-screen items-center justify-center p-1.5 select-none">
      <div
        className="flex h-full w-full flex-col justify-between rounded-lg bg-[#FFFFFF] px-3.5 py-2.5 shadow-xl"
        style={{
          border: `2px solid ${payload.state === "error" ? "#B91C1C" : "#000000"}`,
          color: "#000000",
        }}
      >
        <div
          data-tauri-drag-region
          className="flex cursor-move items-center justify-between gap-2"
        >
          <div className="flex min-w-0 items-center gap-2" data-tauri-drag-region>
            {payload.state === "processing" ? (
              <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" style={{ color: stateColor }} />
            ) : payload.state === "completed" ? (
              <CheckCircle2 className="h-3.5 w-3.5 shrink-0" style={{ color: stateColor }} />
            ) : payload.state === "error" ? (
              <AlertCircle className="h-3.5 w-3.5 shrink-0" style={{ color: stateColor }} />
            ) : (
              <Mic className="h-3.5 w-3.5 shrink-0" style={{ color: stateColor }} />
            )}
            <span
              data-tauri-drag-region
              className="truncate text-[11px] font-semibold uppercase tracking-[0.05em]"
              style={{ color: stateColor }}
            >
              {payload.state}
            </span>
            {payload.target_app && (
              <span className="truncate text-[10px] text-[#666666]" data-tauri-drag-region>
                → {payload.target_app}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1">
            {(payload.state === "listening" || payload.state === "processing") && (
              <button
                type="button"
                title="Stop & insert"
                onClick={() => void stopGlobalDictation(true)}
                className="flex h-6 w-6 cursor-pointer items-center justify-center border border-[#000000] bg-[#FFE600] text-[#000000] hover:bg-[#F2D900]"
              >
                <Square className="h-3 w-3" />
              </button>
            )}
            <button
              type="button"
              title="Cancel / hide"
              onClick={() => {
                if (payload.state === "listening") {
                  void stopGlobalDictation(false);
                } else {
                  void hideOverlayPreview();
                }
              }}
              className="flex h-6 w-6 cursor-pointer items-center justify-center border border-[#000000] bg-[#FFFFFF] text-[#000000] hover:bg-[#000000] hover:text-[#FFFFFF]"
            >
              <X className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-hidden pt-1">
          <p className="line-clamp-2 text-xs leading-snug text-[#000000]">
            {payload.preview_text || payload.message || "Listening for speech..."}
          </p>
        </div>

        <div className="flex items-center gap-1 pt-1" aria-hidden="true">
          {[0.35, 0.7, 1, 0.6, 0.4, 0.85, 0.5, 0.3].map((h, i) => (
            <span
              key={i}
              className={payload.state === "listening" ? "h-2 flex-1 animate-pulse" : "h-1 flex-1"}
              style={{
                backgroundColor: payload.state === "listening" ? "#3B5BFF" : stateColor,
                opacity: payload.state === "listening" ? 0.35 + h * 0.65 : 0.25,
                animationDelay: `${i * 75}ms`,
              }}
            />
          ))}
        </div>
      </div>
    </div>
  );
}
