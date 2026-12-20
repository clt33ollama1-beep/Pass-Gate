import { useCallback, useEffect, useState } from 'react';
import {
  Check,
  Copy,
  Menu,
  Plus,
  RefreshCw,
} from 'lucide-react';
import {
  evaluatePasswordStrength,
  generatePassphrase,
  generatePin,
  generateRandomPassword,
} from '../lib/passwords';
import { ColoredPassword } from './ColoredPassword';

type GenMode = 'password' | 'passphrase' | 'pin';

export function GeneratorView({
  colorPasswords,
  onCopy,
  onUseForNewLogin,
  onOpenMobileMenu,
}: {
  colorPasswords: boolean;
  onCopy: (val: string, label: string, sensitive?: boolean) => void;
  onUseForNewLogin: (password: string) => void;
  onOpenMobileMenu: () => void;
}) {
  const [mode, setMode] = useState<GenMode>('password');
  const [value, setValue] = useState('');
  const [copied, setCopied] = useState(false);

  // Random password options
  const [length, setLength] = useState(20);
  const [uppercase, setUppercase] = useState(true);
  const [lowercase, setLowercase] = useState(true);
  const [numbers, setNumbers] = useState(true);
  const [symbols, setSymbols] = useState(true);
  const [avoidAmbiguous, setAvoidAmbiguous] = useState(true);

  // Passphrase options
  const [words, setWords] = useState(4);
  const [separator, setSeparator] = useState<'-' | '.' | ' ' | '_' | ''>('-');
  const [capitalize, setCapitalize] = useState(true);
  const [includeNumber, setIncludeNumber] = useState(true);

  // PIN options
  const [pinLength, setPinLength] = useState(6);

  // Recent history kept strictly in React memory for this session
  const [history, setHistory] = useState<string[]>([]);

  const regenerate = useCallback(() => {
    let next = '';
    if (mode === 'password') {
      next = generateRandomPassword({
        length,
        uppercase,
        lowercase,
        numbers,
        symbols,
        avoidAmbiguous,
      });
    } else if (mode === 'passphrase') {
      next = generatePassphrase({
        words,
        separator,
        capitalize,
        includeNumber,
      });
    } else {
      next = generatePin(pinLength);
    }
    setValue(next);
    setCopied(false);
    setHistory((prev) => [next, ...prev.filter((h) => h !== next)].slice(0, 6));
  }, [
    mode,
    length,
    uppercase,
    lowercase,
    numbers,
    symbols,
    avoidAmbiguous,
    words,
    separator,
    capitalize,
    includeNumber,
    pinLength,
  ]);

  useEffect(() => {
    regenerate();
  }, [regenerate]);

  const strength = evaluatePasswordStrength(value);
  const barColor =
    strength.score >= 3
      ? 'bg-emerald-500'
      : strength.score === 2
        ? 'bg-amber-500'
        : 'bg-rose-500';

  const handleCopy = (val: string) => {
    onCopy(val, 'Generated password', true);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1600);
  };

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-slate-50/60 dark:bg-slate-950/60 overflow-hidden">
      <div className="h-14 px-4 sm:px-6 flex items-center justify-between border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onOpenMobileMenu}
            className="lg:hidden p-1.5 -ml-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Open menu"
          >
            <Menu className="w-4 h-4" />
          </button>
          <h1 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100">
            Password Generator
          </h1>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto px-5 sm:px-8 lg:px-12 py-8">
        <div className="max-w-2xl space-y-6">
          {/* Segmented mode selector */}
          <div className="inline-flex items-center gap-1 p-1 rounded-lg bg-slate-200/70 dark:bg-slate-800/80">
            {([
              ['password', 'Random Password'],
              ['passphrase', 'Memorable Passphrase'],
              ['pin', 'PIN Code'],
            ] as const).map(([key, label]) => (
              <button
                key={key}
                type="button"
                onClick={() => setMode(key)}
                className={`px-3.5 py-1.5 text-xs font-medium rounded-md transition-colors whitespace-nowrap shrink-0 ${
                  mode === key
                    ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 shadow-sm'
                    : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-100'
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          {/* Generated display */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            <div className="min-h-[64px] flex items-center justify-center rounded-lg bg-slate-50 dark:bg-slate-950/70 border border-slate-200/80 dark:border-slate-800 px-5 py-4 text-center">
              <ColoredPassword
                value={value}
                revealed={true}
                colorize={colorPasswords}
                className="text-lg sm:text-xl font-medium tracking-wide"
              />
            </div>

            {/* Strength meter */}
            <div className="space-y-2">
              <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div
                  className={`h-full transition-all duration-200 ${barColor}`}
                  style={{ width: `${Math.max(12, ((strength.score + 1) / 5) * 100)}%` }}
                />
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  <span className="font-semibold text-slate-800 dark:text-slate-200">
                    {strength.label}
                  </span>
                  <span aria-hidden="true" className="mx-1.5">·</span>
                  {strength.entropyBits} bits of entropy
                </span>
                <span>Estimated crack time: {strength.crackTime}</span>
              </div>
            </div>

            {/* Actions */}
            <div className="flex flex-wrap items-center gap-2.5">
              <button
                type="button"
                onClick={() => handleCopy(value)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'Copied' : 'Copy password'}</span>
              </button>
              <button
                type="button"
                onClick={regenerate}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <RefreshCw className="w-4 h-4" />
                <span>Regenerate</span>
              </button>
              <button
                type="button"
                onClick={() => onUseForNewLogin(value)}
                className="inline-flex items-center gap-2 px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>New login with this</span>
              </button>
            </div>
          </section>

          {/* Controls */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-6 space-y-5">
            {mode === 'password' && (
              <>
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label htmlFor="gen-length" className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      Length
                    </label>
                    <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {length}
                    </span>
                  </div>
                  <input
                    id="gen-length"
                    type="range"
                    min={8}
                    max={48}
                    value={length}
                    onChange={(e) => setLength(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 text-sm text-slate-700 dark:text-slate-300">
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={uppercase} onChange={(e) => setUppercase(e.target.checked)} className="rounded text-blue-600" />
                    <span>Uppercase (A–Z)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={lowercase} onChange={(e) => setLowercase(e.target.checked)} className="rounded text-blue-600" />
                    <span>Lowercase (a–z)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={numbers} onChange={(e) => setNumbers(e.target.checked)} className="rounded text-blue-600" />
                    <span>Digits (0–9)</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={symbols} onChange={(e) => setSymbols(e.target.checked)} className="rounded text-blue-600" />
                    <span>Symbols (!@#)</span>
                  </label>
                  <label className="flex items-center gap-2 col-span-2">
                    <input type="checkbox" checked={avoidAmbiguous} onChange={(e) => setAvoidAmbiguous(e.target.checked)} className="rounded text-blue-600" />
                    <span>Avoid ambiguous chars (0/O, 1/l/I)</span>
                  </label>
                </div>
              </>
            )}

            {mode === 'passphrase' && (
              <>
                <div>
                  <div className="flex items-center justify-between mb-2">
                    <label htmlFor="gen-words" className="text-sm font-medium text-slate-700 dark:text-slate-300">
                      Words
                    </label>
                    <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                      {words}
                    </span>
                  </div>
                  <input
                    id="gen-words"
                    type="range"
                    min={3}
                    max={8}
                    value={words}
                    onChange={(e) => setWords(Number(e.target.value))}
                    className="w-full accent-blue-600"
                  />
                </div>
                <div className="flex flex-wrap items-center gap-6 text-sm text-slate-700 dark:text-slate-300">
                  <div className="flex items-center gap-2">
                    <label htmlFor="gen-sep">Separator</label>
                    <select
                      id="gen-sep"
                      value={separator}
                      onChange={(e) => setSeparator(e.target.value as '-' | '.' | ' ' | '_' | '')}
                      className="rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-800 px-2.5 py-1 text-xs"
                    >
                      <option value="-">Hyphen (-)</option>
                      <option value=".">Period (.)</option>
                      <option value="_">Underscore (_)</option>
                      <option value=" ">Space</option>
                      <option value="">None</option>
                    </select>
                  </div>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={capitalize} onChange={(e) => setCapitalize(e.target.checked)} className="rounded text-blue-600" />
                    <span>Capitalize words</span>
                  </label>
                  <label className="flex items-center gap-2">
                    <input type="checkbox" checked={includeNumber} onChange={(e) => setIncludeNumber(e.target.checked)} className="rounded text-blue-600" />
                    <span>Include number</span>
                  </label>
                </div>
              </>
            )}

            {mode === 'pin' && (
              <div>
                <div className="flex items-center justify-between mb-2">
                  <label htmlFor="gen-pin" className="text-sm font-medium text-slate-700 dark:text-slate-300">
                    PIN digits
                  </label>
                  <span className="font-mono text-sm font-semibold tabular-nums text-slate-900 dark:text-slate-100">
                    {pinLength}
                  </span>
                </div>
                <input
                  id="gen-pin"
                  type="range"
                  min={4}
                  max={12}
                  value={pinLength}
                  onChange={(e) => setPinLength(Number(e.target.value))}
                  className="w-full accent-blue-600"
                />
              </div>
            )}
          </section>

          {/* Session history */}
          {history.length > 1 && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-4">
              <div className="text-xs font-semibold text-slate-500 dark:text-slate-400 mb-2">
                Recently generated (cleared on lock)
              </div>
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {history.slice(1).map((h, idx) => (
                  <div key={`${h}-${idx}`} className="py-2 flex items-center justify-between gap-3">
                    <ColoredPassword value={h} revealed={true} colorize={colorPasswords} className="text-xs" />
                    <button
                      type="button"
                      onClick={() => onCopy(h, 'Generated password', true)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      aria-label="Copy password"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  );
}
