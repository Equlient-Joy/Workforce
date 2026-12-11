import { forwardRef, type ButtonHTMLAttributes, type InputHTMLAttributes, type ReactNode, type SelectHTMLAttributes } from "react";
import { clsx } from "clsx";
import { AlertCircle, Inbox, Layers3, LoaderCircle } from "lucide-react";

export const Button = forwardRef<HTMLButtonElement, ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: "primary" | "secondary" | "outline" | "danger" | "ghost";
  size?: "sm" | "md";
}>(function Button({ variant = "primary", size = "md", className, ...props }, ref) {
  return <button ref={ref} className={clsx("ui-button", "ui-button--" + variant, "ui-button--" + size, className)} {...props} />;
});

export function Card({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={clsx("ui-card", className)}>{children}</div>;
}

type Tone = "slate" | "indigo" | "green" | "amber" | "rose";

export function Badge({ children, tone = "slate" }: { children: ReactNode; tone?: Tone }) {
  return <span className={"ui-badge ui-badge--" + tone}>{children}</span>;
}

export function Input({ className, ...props }: InputHTMLAttributes<HTMLInputElement>) {
  return <input className={clsx("ui-field", className)} {...props} />;
}

export function Select({ className, ...props }: SelectHTMLAttributes<HTMLSelectElement>) {
  return <select className={clsx("ui-field", className)} {...props} />;
}

export function PageHeader({ title, description, actions }: {
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
}) {
  return (
    <header className="page-header">
      <div className="min-w-0">
        <h1>{title}</h1>
        {description && <p>{description}</p>}
      </div>
      {actions && <div className="page-header-actions">{actions}</div>}
    </header>
  );
}

export function Avatar({ name, size = "md", variant = "teal" }: {
  name: string;
  size?: "sm" | "md" | "lg";
  variant?: "teal" | "warm";
}) {
  const initials = name.trim().split(/\s+/).filter(Boolean).slice(0, 2).map((part) => part[0].toUpperCase()).join("");
  return <span aria-hidden="true" className={clsx("avatar", "avatar--" + size, "avatar--" + variant)}>{initials || "W"}</span>;
}

export function Brand({ className }: { className?: string }) {
  return (
    <span className={clsx("brand", className)}>
      <span className="brand-mark"><Layers3 size={21} aria-hidden /></span>
      <span className="brand-word">Workforce</span>
    </span>
  );
}

export function ViewTabs<T extends string>({ label, options, value, onChange, className }: {
  label: string;
  options: ReadonlyArray<{ value: T; label: string }>;
  value: T;
  onChange: (value: T) => void;
  className?: string;
}) {
  return (
    <div role="group" aria-label={label} className={clsx("view-tabs", className)}>
      {options.map((option) => (
        <button key={option.value} type="button" aria-pressed={option.value === value} onClick={() => onChange(option.value)}>
          {option.label}
        </button>
      ))}
    </div>
  );
}

export function LoadingState({ label = "Loading…" }: { label?: string }) {
  return <p role="status" className="loading-state"><LoaderCircle className="animate-spin" size={17} aria-hidden />{label}</p>;
}

export function EmptyState({ title, description }: { title: string; description?: string }) {
  return <div className="empty-state"><Inbox size={22} aria-hidden /><p>{title}</p>{description && <span>{description}</span>}</div>;
}

export function ErrorState({ title = "Couldn’t load this view.", onRetry }: { title?: string; onRetry?: () => void }) {
  return (
    <div className="error-state">
      <p role="alert"><AlertCircle size={16} aria-hidden />{title}</p>
      {onRetry && <Button type="button" variant="outline" size="sm" onClick={onRetry}>Retry</Button>}
    </div>
  );
}

export function statusTone(status: string): Tone {
  if (["approved", "done", "complete", "finalized", "published", "resolved", "returned", "ready", "sent"].includes(status)) return "green";
  if (["pending", "awaiting_manager", "in_progress", "draft", "open", "submitted", "previewed"].includes(status)) return "amber";
  if (["rejected", "blocked", "missing", "failed", "archived", "cancelled"].includes(status)) return "rose";
  if (["issued", "corrected"].includes(status)) return "indigo";
  return "slate";
}

export function humanize(value: string) {
  return value.replace(/_/g, " ").replace(/^./, (initial) => initial.toUpperCase());
}
