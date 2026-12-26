"use client";

import type { ButtonHTMLAttributes, CSSProperties, ReactNode } from "react";
import { cn } from "@/lib/utils";

type ButtonVariant = "primary" | "secondary" | "ghost" | "danger" | "ink";
type ButtonSize = "sm" | "md" | "lg";

export function Button({
  variant = "secondary",
  size = "md",
  className,
  type = "button",
  ...props
}: ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: ButtonVariant;
  size?: ButtonSize;
}) {
  return (
    <button
      type={type}
      className={cn(
        "inline-flex items-center justify-center gap-2 rounded-none transition-colors cursor-pointer select-none",
        "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#3B5BFF]",
        "disabled:opacity-40 disabled:cursor-not-allowed",
        // Primary CTA per DESIGN.md: sharp rectangular yellow stamp (#FFE600) with #000000 border & uppercase text
        variant === "primary" &&
          "bg-[#FFE600] text-[#000000] border border-[#000000] hover:bg-[#f2d900] uppercase font-semibold tracking-[0.04em]",
        variant === "secondary" &&
          "bg-[#FFFFFF] text-[#000000] border border-[#000000] hover:bg-[#000000] hover:text-[#FFFFFF] font-medium",
        variant === "ink" &&
          "bg-[#000000] text-[#FFFFFF] border border-[#000000] hover:bg-[#3B5BFF] hover:border-[#3B5BFF] uppercase font-semibold tracking-[0.04em]",
        variant === "ghost" &&
          "bg-transparent text-[#000000] border border-transparent hover:border-black/15 hover:bg-[#F7F8FC] font-medium",
        variant === "danger" &&
          "bg-[#FFFFFF] text-[#B91C1C] border border-[#B91C1C] hover:bg-[#B91C1C] hover:text-[#FFFFFF] font-medium",
        // Touch-friendly sizing (min 44px on primary lg / compact accessible targets)
        size === "sm" && "min-h-[36px] px-3 text-xs",
        size === "md" && "min-h-[40px] px-4 text-xs uppercase tracking-[0.03em]",
        size === "lg" && "min-h-[46px] px-6 text-xs",
        className
      )}
      {...props}
    />
  );
}

export function Card({
  className,
  children,
}: {
  className?: string;
  children: ReactNode;
}) {
  return (
    <div
      className={cn(
        "rounded-[0.5rem] border border-black/12 bg-[#FFFFFF]",
        className
      )}
    >
      {children}
    </div>
  );
}

type BadgeTone = "neutral" | "success" | "warning" | "danger" | "accent" | "blue";

export function Badge({
  tone = "neutral",
  className,
  children,
}: {
  tone?: BadgeTone;
  className?: string;
  children: ReactNode;
}) {
  return (
    <span
      className={cn(
        "inline-flex items-center gap-1 rounded-none px-2 py-0.5 text-[11px] font-medium uppercase tracking-[0.03em] border whitespace-nowrap shrink-0",
        tone === "neutral" && "bg-[#F5F6F8] text-[#444444] border-black/15",
        (tone === "accent" || tone === "blue") && "bg-[#EEF1FF] text-[#2A3FCC] border-[#3B5BFF]",
        tone === "success" && "bg-[#EEF1FF] text-[#2A3FCC] border-[#2A3FCC]",
        tone === "warning" && "bg-[#FFF8CC] text-[#000000] border-[#000000]/45",
        tone === "danger" && "bg-[#FEF2F2] text-[#991B1B] border-[#B91C1C]",
        className
      )}
    >
      {children}
    </span>
  );
}

export function StudioSlider({
  id,
  label,
  value,
  min,
  max,
  step,
  disabled,
  formatValue,
  hint,
  onChange,
}: {
  id: string;
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  formatValue?: (val: number) => string;
  hint?: string;
  onChange: (val: number) => void;
}) {
  const pct = max > min ? Math.max(0, Math.min(100, ((value - min) / (max - min)) * 100)) : 0;
  const display = formatValue ? formatValue(value) : value.toFixed(2);
  const style = { "--slider-progress": `${pct}%` } as CSSProperties;

  return (
    <div className={cn("space-y-1", disabled && "opacity-55")}>
      <div className="flex items-center justify-between gap-2">
        <label htmlFor={id} className="text-xs font-medium text-[#000000] uppercase tracking-[0.02em]">
          {label}
        </label>
        <span className="font-mono-num text-xs font-semibold text-[#3B5BFF]">{display}</span>
      </div>
      <input
        id={id}
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        disabled={disabled}
        aria-valuetext={display}
        style={style}
        className="studio-slider"
        onChange={(e) => onChange(parseFloat(e.target.value))}
      />
      {hint ? <p className="text-[11px] leading-snug text-[#666666]">{hint}</p> : null}
    </div>
  );
}

export function PageHeader({
  title,
  accentWord,
  suffix,
  description,
  actions,
}: {
  title: string;
  accentWord?: string;
  suffix?: string;
  description?: string;
  actions?: ReactNode;
}) {
  return (
    <div className="flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between border-b border-black/15 pb-6 mb-8">
      <div className="min-w-0">
        <h1 className="font-display text-3xl sm:text-[2.65rem] font-medium leading-[1.1] tracking-[-0.02em] text-[#000000]">
          {title}
          {accentWord ? (
            <>
              {" "}
              <span className="font-sans-accent font-semibold text-[#3B5BFF]">{accentWord}</span>
            </>
          ) : null}
          {suffix ? <> {suffix}</> : null}
        </h1>
        {description ? (
          <p className="mt-2 max-w-2xl text-sm sm:text-[15px] leading-relaxed text-[#666666]">
            {description}
          </p>
        ) : null}
      </div>
      {actions ? <div className="flex flex-wrap items-center gap-2 shrink-0">{actions}</div> : null}
    </div>
  );
}

export function EmptyState({
  icon,
  title,
  description,
  action,
}: {
  icon: ReactNode;
  title: string;
  description: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-[0.5rem] border border-dashed border-black/25 bg-[#F7F8FC] px-6 py-14 text-center">
      <div className="mb-3 text-[#3B5BFF]">{icon}</div>
      <p className="font-display text-lg font-medium text-[#000000]">{title}</p>
      <p className="mt-1 max-w-md text-xs text-[#666666] leading-relaxed">{description}</p>
      {action ? <div className="mt-5">{action}</div> : null}
    </div>
  );
}
