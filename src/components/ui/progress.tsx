import { cn } from "@/lib/cn";

export function Progress({
  value,
  label,
  color = "var(--text-in)",
  className,
  height = 6,
  ticks,
  marker,
  markerLabel,
}: {
  value: number; // 0-100
  /** Nome acessível da barra. Sem ele o leitor de tela anuncia só o número. */
  label: string;
  color?: string;
  className?: string;
  height?: number;
  ticks?: number[];
  marker?: number;
  markerLabel?: string;
}) {
  const v = Math.max(0, Math.min(100, value));
  const m = marker !== undefined ? Math.max(0, Math.min(100, marker)) : undefined;
  return (
    <div
      className={cn(
        "relative w-full overflow-hidden rounded-full bg-[var(--surface-3)]",
        className,
      )}
      style={{ height }}
      role="progressbar"
      aria-label={label}
      aria-valuetext={`${Math.round(v)}%`}
      aria-valuenow={Math.round(v)}
      aria-valuemin={0}
      aria-valuemax={100}
    >
      <div
        className="h-full rounded-full"
        style={{ width: `${v}%`, background: color }}
      />
      {ticks?.map((t) => (
        <span
          key={t}
          className="absolute top-0 bottom-0 w-px bg-[var(--line)] pointer-events-none"
          style={{ left: `${Math.max(0, Math.min(100, t))}%` }}
          aria-hidden="true"
        />
      ))}
      {m !== undefined ? (
        <span
          className="pointer-events-none absolute top-0 bottom-0 w-[2px] bg-[var(--text)]/70"
          style={{
            left: `${m}%`,
            transform: m === 0 ? "translateX(0%)" : m === 100 ? "translateX(-100%)" : "translateX(-50%)",
          }}
          aria-hidden="true"
          title={markerLabel}
        />
      ) : null}
    </div>
  );
}
