export function ColoredPassword({
  value,
  revealed,
  colorize = true,
  className = '',
}: {
  value: string;
  revealed: boolean;
  colorize?: boolean;
  className?: string;
}) {
  if (!revealed) {
    const dotCount = Math.min(Math.max(value.length, 8), 24);
    return (
      <span
        className={`font-mono tracking-[0.22em] text-slate-600 dark:text-slate-400 select-none ${className}`}
        aria-label="Concealed password"
      >
        {'•'.repeat(dotCount)}
      </span>
    );
  }

  if (!colorize) {
    return (
      <span className={`font-mono text-slate-900 dark:text-slate-100 break-all ${className}`}>
        {value}
      </span>
    );
  }

  return (
    <span className={`font-mono break-all ${className}`}>
      {Array.from(value).map((ch, idx) => {
        const isDigit = ch >= '0' && ch <= '9';
        const isLetter = (ch >= 'a' && ch <= 'z') || (ch >= 'A' && ch <= 'Z');
        const cls = isDigit
          ? 'text-blue-600 dark:text-blue-400'
          : isLetter
            ? 'text-slate-900 dark:text-slate-100'
            : 'text-amber-600 dark:text-amber-400';
        return (
          <span key={idx} className={cls}>
            {ch}
          </span>
        );
      })}
    </span>
  );
}
