import { useEffect, useState } from 'react';
import { Check, Copy } from 'lucide-react';
import { generateTotpCode } from '../lib/crypto';

export function TotpDisplay({
  secret,
  onCopy,
}: {
  secret: string;
  onCopy: (value: string, label: string) => void;
}) {
  const [code, setCode] = useState('------');
  const [remaining, setRemaining] = useState(30);
  const [period, setPeriod] = useState(30);
  const [error, setError] = useState(false);
  const [copied, setCopied] = useState(false);

  useEffect(() => {
    let active = true;

    const tick = async () => {
      try {
        const res = await generateTotpCode(secret, 30, 6, Date.now());
        if (!active) return;
        setCode(res.code);
        setRemaining(res.remaining);
        setPeriod(res.period);
        setError(false);
      } catch {
        if (!active) return;
        setError(true);
      }
    };

    tick();
    const timer = window.setInterval(tick, 1000);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [secret]);

  if (error) {
    return (
      <div className="py-3 text-sm text-rose-600 dark:text-rose-400">
        Invalid 2FA Base32 secret key. Edit this item to update it.
      </div>
    );
  }

  const formatted = `${code.slice(0, 3)} ${code.slice(3)}`;
  const pct = remaining / period;
  const r = 11;
  const circumference = 2 * Math.PI * r;
  const offset = circumference * (1 - pct);
  const urgent = remaining <= 5;

  const handleCopy = () => {
    onCopy(code, 'One-time password');
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex items-center justify-between gap-4 py-3">
      <div className="min-w-0">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
          One-time password
        </div>
        <div className="flex items-center gap-3">
          <span
            className={`font-mono text-2xl font-semibold tracking-[0.14em] tabular-nums ${
              urgent
                ? 'text-rose-600 dark:text-rose-400'
                : 'text-slate-900 dark:text-slate-100'
            }`}
          >
            {formatted}
          </span>
          <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            <svg className="w-7 h-7 -rotate-90" viewBox="0 0 28 28" aria-hidden="true">
              <circle
                cx="14"
                cy="14"
                r={r}
                fill="none"
                strokeWidth="2.5"
                className="stroke-slate-200 dark:stroke-slate-800"
              />
              <circle
                cx="14"
                cy="14"
                r={r}
                fill="none"
                strokeWidth="2.5"
                strokeLinecap="round"
                strokeDasharray={circumference}
                strokeDashoffset={offset}
                className={`transition-all duration-300 ${
                  urgent ? 'stroke-rose-500' : 'stroke-blue-600 dark:stroke-blue-400'
                }`}
              />
            </svg>
            <span className={urgent ? 'text-rose-600 dark:text-rose-400 font-medium' : ''}>
              {remaining}s
            </span>
          </div>
        </div>
      </div>

      <button
        type="button"
        onClick={handleCopy}
        className="inline-flex items-center gap-1.5 px-3 py-2 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-800/80 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      >
        {copied ? (
          <>
            <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
            <span>Copied</span>
          </>
        ) : (
          <>
            <Copy className="w-3.5 h-3.5" />
            <span>Copy</span>
          </>
        )}
      </button>
    </div>
  );
}
