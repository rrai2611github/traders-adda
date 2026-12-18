import type { ReactNode } from "react";
import { NavIcon, type NavIconName } from "./NavIcons";

/** Page heading: icon tile, eyebrow, title and description on the page surface. */
export function WorkspaceHero({
  eyebrow,
  title,
  description,
  icon,
  action,
  children,
  featured = false,
}: {
  eyebrow: string;
  title: string;
  description: string;
  icon?: NavIconName;
  action?: ReactNode;
  children?: ReactNode;
  featured?: boolean;
}) {
  return (
    <div className={`workspace-hero ${featured ? "workspace-hero-featured" : ""} relative border-b border-border px-6 py-6`}>
      <div className="workspace-hero-accent" aria-hidden />
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex min-w-0 items-start gap-3.5">
          {icon && (
            <span className="hero-icon mt-1 flex h-10 w-10 shrink-0 items-center justify-center rounded-xl border">
              <NavIcon name={icon} size={19} />
            </span>
          )}
          <div className="min-w-0">
            <p className="section-eyebrow">{eyebrow}</p>
            <h2 className="section-title mt-1">{title}</h2>
            <p className="section-copy mt-1 max-w-3xl">{description}</p>
          </div>
        </div>
        {action}
      </div>
      {children && <div className="mt-4">{children}</div>}
    </div>
  );
}

export function WorkspaceFrame({
  id,
  children,
  className = "",
  bare = false,
}: {
  id?: string;
  children: ReactNode;
  className?: string;
  /** No outer box: the page's own cards stand on the page background (the Today page). */
  bare?: boolean;
}) {
  return (
    <section id={id} className={`${bare ? "" : "surface-card overflow-hidden"} ${className}`}>
      {children}
    </section>
  );
}

/** Skeleton rows with an optional progress message, shown while a data set loads. */
export function LoadingState({ message, rows = 5 }: { message?: string | null; rows?: number }) {
  return (
    <div role="status" aria-live="polite" className="space-y-3 p-5">
      {message && (
        <p className="flex items-center gap-2 text-xs font-semibold text-muted">
          <span className="h-2 w-2 rounded-full bg-gold pulse-dot" aria-hidden />
          {message}
        </p>
      )}
      {Array.from({ length: rows }, (_, index) => (
        <div key={index} className="flex items-center gap-3" aria-hidden>
          <div className="skeleton h-8 w-8 rounded-lg" />
          <div className="flex-1 space-y-1.5">
            <div className="skeleton h-2.5 w-1/3 rounded" />
            <div className="skeleton h-2 w-1/2 rounded" />
          </div>
          <div className="skeleton h-5 w-20 rounded" />
        </div>
      ))}
    </div>
  );
}

const EMPTY_TONES = {
  neutral: { icon: "◌", badge: "bg-slate-100 text-slate-400", text: "text-slate-500" },
  error: { icon: "!", badge: "bg-rose-50 text-rose-500", text: "text-rose-700" },
  search: { icon: "⌕", badge: "bg-slate-100 text-slate-400", text: "text-slate-500" },
} as const;

/** Centred message for empty results, unavailable data or searches with no match. */
export function EmptyState({
  children,
  title,
  tone = "neutral",
  action,
}: {
  children: ReactNode;
  title?: string;
  tone?: keyof typeof EMPTY_TONES;
  action?: ReactNode;
}) {
  const style = EMPTY_TONES[tone];
  return (
    <div role={tone === "error" ? "alert" : undefined} className="flex min-h-[160px] flex-col items-center justify-center gap-2 px-6 py-8 text-center">
      <span className={`flex h-10 w-10 items-center justify-center rounded-xl text-lg font-black ${style.badge}`} aria-hidden>{style.icon}</span>
      {title && <p className="text-sm font-bold text-foreground">{title}</p>}
      <p className={`max-w-md text-xs leading-5 ${style.text}`}>{children}</p>
      {action}
    </div>
  );
}

export function WorkspaceTabs<T extends string>({
  items,
  active,
  onSelect,
}: {
  items: { key: T; icon: string; label: string; detail?: string }[];
  active: T;
  onSelect: (key: T) => void;
}) {
  return (
    <div className="workspace-tabs flex overflow-x-auto border-b border-border bg-raised">
      {items.map((item) => (
        <button
          key={item.key}
          type="button"
          onClick={() => onSelect(item.key)}
          aria-pressed={active === item.key}
          className={`flex min-w-[160px] flex-1 items-center gap-3 border-r border-border px-4 py-3 text-left last:border-r-0 focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-accent ${
            active === item.key ? "" : "hover:bg-surface/70"
          }`}
        >
          <span className="tab-icon flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-slate-100 text-sm font-black text-slate-600">
            {item.icon}
          </span>
          <span className="min-w-0">
            <span className="block truncate font-bold text-foreground">{item.label}</span>
            {item.detail && <span className="block truncate text-xs text-muted">{item.detail}</span>}
          </span>
        </button>
      ))}
    </div>
  );
}
