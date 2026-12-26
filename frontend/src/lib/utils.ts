import { clsx, type ClassValue } from "clsx";
import { twMerge } from "tailwind-merge";

export function cn(...inputs: ClassValue[]): string {
  return twMerge(clsx(inputs));
}

export function formatDuration(seconds: number | null | undefined): string {
  if (seconds == null || Number.isNaN(seconds) || seconds < 0) return "—";
  const mins = Math.floor(seconds / 60);
  const secs = Math.floor(seconds % 60);
  if (mins > 0) return `${mins}:${secs.toString().padStart(2, "0")}`;
  return `${seconds.toFixed(1)}s`;
}

export function formatRelativeDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return iso;
  return dt.toLocaleString(undefined, {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export function languageLabel(code: string): string {
  switch (code) {
    case "hi":
      return "Hindi";
    case "en":
      return "English";
    case "hinglish":
      return "Hinglish";
    default:
      return code.toUpperCase();
  }
}

export function extractErrorMessage(err: unknown): string {
  if (err instanceof Error) return err.message;
  return "Something went wrong. Check that the backend is running on port 8000.";
}
