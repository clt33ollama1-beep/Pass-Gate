import { useState } from 'react';
import {
  Archive,
  ArchiveRestore,
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  Eye,
  EyeOff,
  History,
  Pencil,
  RotateCcw,
  ShieldAlert,
  Star,
  Trash2,
} from 'lucide-react';
import {
  CATEGORY_META,
  Vault,
  VaultItem,
  WatchtowerFinding,
} from '../types/vault';
import { evaluatePasswordStrength } from '../lib/passwords';
import {
  detectCardBrand,
  extractDomain,
  formatCardNumber,
  formatRelativeDate,
  maskCardNumber,
  sanitizeExternalUrl,
} from '../lib/storage';
import { ColoredPassword } from './ColoredPassword';
import { ItemAvatar } from './Icons';
import { TotpDisplay } from './TotpDisplay';

function CopyButton({
  value,
  label,
  onCopy,
}: {
  value: string;
  label: string;
  onCopy: (val: string, label: string) => void;
}) {
  const [copied, setCopied] = useState(false);

  const handleClick = () => {
    onCopy(value, label);
    setCopied(true);
    window.setTimeout(() => setCopied(false), 1500);
  };

  return (
    <button
      type="button"
      onClick={handleClick}
      className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-blue-500"
      title={`Copy ${label}`}
      aria-label={`Copy ${label}`}
    >
      {copied ? (
        <Check className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
      ) : (
        <Copy className="w-3.5 h-3.5" />
      )}
    </button>
  );
}

function FieldRow({
  label,
  value,
  copyValue,
  onCopy,
  mono = false,
  concealed = false,
  colorize = false,
  multiline = false,
  href,
}: {
  label: string;
  value?: string;
  copyValue?: string;
  onCopy: (val: string, label: string) => void;
  mono?: boolean;
  concealed?: boolean;
  colorize?: boolean;
  multiline?: boolean;
  href?: string | null;
}) {
  const [revealed, setRevealed] = useState(false);

  if (!value) return null;

  return (
    <div className="py-3.5 flex items-start justify-between gap-4 border-b border-slate-100 dark:border-slate-800/80 last:border-b-0">
      <div className="min-w-0 flex-1">
        <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
          {label}
        </div>
        {concealed ? (
          <div className={`text-[14.5px] leading-relaxed ${multiline ? 'whitespace-pre-wrap' : ''}`}>
            {colorize && !multiline ? (
              <ColoredPassword value={value} revealed={revealed} colorize={true} />
            ) : revealed ? (
              <span className={`${mono ? 'font-mono text-[13px]' : ''} text-slate-900 dark:text-slate-100 break-all`}>
                {value}
              </span>
            ) : (
              <span className="font-mono tracking-[0.22em] text-slate-500 dark:text-slate-400 select-none">
                {'•'.repeat(Math.min(Math.max(value.length, 8), 22))}
              </span>
            )}
          </div>
        ) : href ? (
          <a
            href={href}
            target="_blank"
            rel="noopener noreferrer"
            className="inline-flex items-center gap-1.5 text-[14.5px] text-blue-600 dark:text-blue-400 hover:underline break-all"
          >
            <span>{value}</span>
            <ExternalLink className="w-3.5 h-3.5 shrink-0" />
          </a>
        ) : (
          <div
            className={`text-[14.5px] leading-relaxed text-slate-900 dark:text-slate-100 break-words ${
              mono ? 'font-mono text-[13px]' : ''
            } ${multiline ? 'whitespace-pre-wrap' : ''}`}
          >
            {value}
          </div>
        )}
      </div>

      <div className="flex items-center gap-1 pt-4 shrink-0">
        {concealed && (
          <button
            type="button"
            onClick={() => setRevealed((v) => !v)}
            className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800 transition-colors"
            aria-label={revealed ? `Hide ${label}` : `Reveal ${label}`}
            title={revealed ? 'Hide' : 'Reveal'}
          >
            {revealed ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          </button>
        )}
        <CopyButton value={copyValue ?? value} label={label} onCopy={onCopy} />
      </div>
    </div>
  );
}

export function ItemDetail({
  item,
  vault,
  colorPasswords,
  findings,
  onCopy,
  onEdit,
  onDuplicate,
  onToggleFavorite,
  onToggleArchive,
  onTrash,
  onRestore,
  onDeleteForever,
  onBackMobile,
}: {
  item: VaultItem;
  vault?: Vault;
  colorPasswords: boolean;
  findings: WatchtowerFinding[];
  onCopy: (val: string, label: string, sensitive?: boolean) => void;
  onEdit: () => void;
  onDuplicate: () => void;
  onToggleFavorite: () => void;
  onToggleArchive: () => void;
  onTrash: () => void;
  onRestore: () => void;
  onDeleteForever: () => void;
  onBackMobile: () => void;
}) {
  const [showHistory, setShowHistory] = useState(false);
  const [showCardNumber, setShowCardNumber] = useState(false);

  const strength =
    item.category === 'login' && item.password
      ? evaluatePasswordStrength(item.password)
      : null;

  const strengthBarColor =
    strength && strength.score >= 3
      ? 'bg-emerald-500'
      : strength && strength.score === 2
        ? 'bg-amber-500'
        : 'bg-rose-500';

  const cardDigits = (item.cardNumber || '').replace(/\D/g, '');
  const cardBrand = item.cardBrand || detectCardBrand(item.cardNumber);

  return (
    <div className="flex-1 flex flex-col h-full min-w-0 bg-slate-50/60 dark:bg-slate-950/60 overflow-hidden">
      {/* Top toolbar */}
      <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            onClick={onBackMobile}
            className="md:hidden p-1.5 -ml-1.5 rounded-lg text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
            aria-label="Back to item list"
          >
            <ArrowLeft className="w-4 h-4" />
          </button>
          <span className="text-xs text-slate-500 dark:text-slate-400 truncate">
            {vault?.name || 'Vault'}
            <span aria-hidden="true" className="mx-1.5">
              /
            </span>
            {CATEGORY_META[item.category].label}
          </span>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {item.trashed ? (
            <>
              <button
                type="button"
                onClick={onRestore}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
              >
                <RotateCcw className="w-3.5 h-3.5" />
                <span>Restore</span>
              </button>
              <button
                type="button"
                onClick={onDeleteForever}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 text-xs font-medium rounded-lg bg-rose-600 hover:bg-rose-700 text-white transition-colors whitespace-nowrap shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Delete forever</span>
              </button>
            </>
          ) : (
            <>
              <button
                type="button"
                onClick={onToggleFavorite}
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label={item.favorite ? 'Remove from favorites' : 'Add to favorites'}
                title={item.favorite ? 'Remove from favorites' : 'Favorite'}
              >
                <Star
                  className={`w-4 h-4 ${
                    item.favorite ? 'fill-amber-400 text-amber-400' : ''
                  }`}
                />
              </button>
              <button
                type="button"
                onClick={onDuplicate}
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label="Duplicate item"
                title="Duplicate"
              >
                <Copy className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onToggleArchive}
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
                aria-label={item.archived ? 'Unarchive item' : 'Archive item'}
                title={item.archived ? 'Restore from archive' : 'Archive'}
              >
                {item.archived ? (
                  <ArchiveRestore className="w-4 h-4" />
                ) : (
                  <Archive className="w-4 h-4" />
                )}
              </button>
              <button
                type="button"
                onClick={onTrash}
                className="p-2 rounded-lg text-slate-500 dark:text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 hover:bg-rose-50 dark:hover:bg-rose-950/40 transition-colors"
                aria-label="Move to trash"
                title="Move to Recently Deleted"
              >
                <Trash2 className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={onEdit}
                className="inline-flex items-center gap-1.5 ml-1 px-3.5 py-1.5 text-xs font-semibold rounded-lg bg-slate-900 dark:bg-slate-100 text-white dark:text-slate-900 hover:bg-slate-800 dark:hover:bg-white transition-colors whitespace-nowrap shrink-0"
              >
                <Pencil className="w-3.5 h-3.5" />
                <span>Edit</span>
              </button>
            </>
          )}
        </div>
      </div>

      {/* Main detail content */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 lg:px-12 py-8">
        <div className="max-w-2xl space-y-6 animate-fade-in">
          {/* Item hero */}
          <div className="flex items-start gap-4">
            <ItemAvatar title={item.title} category={item.category} size="lg" />
            <div className="min-w-0 flex-1 pt-0.5">
              <h1 className="text-2xl font-semibold tracking-tight text-slate-900 dark:text-slate-100 break-words">
                {item.title}
              </h1>
              <div className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                <span>{CATEGORY_META[item.category].label}</span>
                {item.archived && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>Archived</span>
                  </>
                )}
                {item.trashed && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="text-rose-600 dark:text-rose-400 font-medium">
                      In Trash
                    </span>
                  </>
                )}
                <span aria-hidden="true">·</span>
                <span>Updated {formatRelativeDate(item.updatedAt)}</span>
                {item.tags.length > 0 && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span>{item.tags.join(', ')}</span>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Watchtower inline alerts (clean hairline container, no thick left bar) */}
          {findings.length > 0 && !item.trashed && (
            <div className="rounded-xl border border-amber-200 dark:border-amber-900/60 bg-amber-50/70 dark:bg-amber-950/30 p-4 space-y-2.5">
              {findings.map((f) => (
                <div key={f.id} className="flex items-start gap-2.5 text-sm">
                  <ShieldAlert
                    className={`w-4 h-4 mt-0.5 shrink-0 ${
                      f.severity === 'critical'
                        ? 'text-rose-600 dark:text-rose-400'
                        : 'text-amber-600 dark:text-amber-400'
                    }`}
                  />
                  <div className="min-w-0">
                    <span className="font-medium text-slate-900 dark:text-slate-100">
                      {f.title}
                    </span>
                    <span className="block text-xs text-slate-600 dark:text-slate-400 mt-0.5">
                      {f.detail}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Primary fields panel */}
          <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-1">
            {item.category === 'login' && (
              <>
                <FieldRow
                  label="Username"
                  value={item.username}
                  onCopy={(v, l) => onCopy(v, l, false)}
                />
                <FieldRow
                  label="Email"
                  value={item.email}
                  onCopy={(v, l) => onCopy(v, l, false)}
                />
                <FieldRow
                  label="Password"
                  value={item.password}
                  onCopy={(v, l) => onCopy(v, l, true)}
                  concealed
                  colorize={colorPasswords}
                />
                {strength && (
                  <div className="py-3 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-4">
                    <div className="flex-1 max-w-xs space-y-1.5">
                      <div className="h-1.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                        <div
                          className={`h-full transition-all duration-200 ${strengthBarColor}`}
                          style={{
                            width: `${Math.max(12, ((strength.score + 1) / 5) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                    <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums whitespace-nowrap">
                      <span className="font-medium text-slate-700 dark:text-slate-300">
                        {strength.label}
                      </span>
                      <span aria-hidden="true" className="mx-1.5">
                        ·
                      </span>
                      <span>{strength.entropyBits} bits</span>
                      <span aria-hidden="true" className="mx-1.5">
                        ·
                      </span>
                      <span>{strength.crackTime}</span>
                    </div>
                  </div>
                )}
                {item.totpSecret && (
                  <div className="border-b border-slate-100 dark:border-slate-800/80 last:border-b-0">
                    <TotpDisplay
                      secret={item.totpSecret}
                      onCopy={(v, l) => onCopy(v, l, true)}
                    />
                  </div>
                )}
                {(item.urls || []).map((url, idx) => {
                  const safe = sanitizeExternalUrl(url);
                  return (
                    <FieldRow
                      key={`${url}-${idx}`}
                      label={idx === 0 ? 'Website' : `Website ${idx + 1}`}
                      value={extractDomain(url) || url}
                      copyValue={safe || url}
                      href={safe}
                      onCopy={(v, l) => onCopy(v, l, false)}
                    />
                  );
                })}
              </>
            )}

            {item.category === 'card' && (
              <>
                <div className="py-3.5 border-b border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    <div className="text-xs font-medium text-slate-500 dark:text-slate-400 mb-1">
                      Card number ({cardBrand})
                    </div>
                    <div className="font-mono text-[15px] tracking-wider tabular-nums text-slate-900 dark:text-slate-100">
                      {showCardNumber
                        ? formatCardNumber(item.cardNumber)
                        : maskCardNumber(item.cardNumber)}
                    </div>
                  </div>
                  <div className="flex items-center gap-1 pt-4 shrink-0">
                    <button
                      type="button"
                      onClick={() => setShowCardNumber((v) => !v)}
                      className="p-1.5 rounded-md text-slate-400 hover:text-slate-800 dark:hover:text-slate-100 hover:bg-slate-200/60 dark:hover:bg-slate-800"
                      aria-label={showCardNumber ? 'Hide card number' : 'Reveal card number'}
                    >
                      {showCardNumber ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
                    </button>
                    <CopyButton
                      value={cardDigits || item.cardNumber || ''}
                      label="Card number"
                      onCopy={(v, l) => onCopy(v, l, true)}
                    />
                  </div>
                </div>
                <FieldRow
                  label="Cardholder"
                  value={item.cardholderName}
                  onCopy={(v, l) => onCopy(v, l, false)}
                />
                <FieldRow
                  label="Expiry date"
                  value={
                    item.expiryMonth && item.expiryYear
                      ? `${item.expiryMonth.padStart(2, '0')} / ${item.expiryYear}`
                      : undefined
                  }
                  mono
                  onCopy={(v, l) => onCopy(v, l, false)}
                />
                <FieldRow
                  label="Security code (CVV)"
                  value={item.cvv}
                  mono
                  concealed
                  onCopy={(v, l) => onCopy(v, l, true)}
                />
                <FieldRow
                  label="PIN"
                  value={item.cardPin}
                  mono
                  concealed
                  onCopy={(v, l) => onCopy(v, l, true)}
                />
                <FieldRow
                  label="Billing ZIP / Postal code"
                  value={item.billingZip}
                  mono
                  onCopy={(v, l) => onCopy(v, l, false)}
                />
              </>
            )}

            {item.category === 'note' && (
              <FieldRow
                label="Encrypted note"
                value={item.notes || 'No content yet.'}
                multiline
                mono
                onCopy={(v, l) => onCopy(v, l, true)}
              />
            )}

            {item.category === 'identity' && (
              <>
                <FieldRow label="Full name" value={item.fullName} onCopy={(v, l) => onCopy(v, l, false)} />
                <FieldRow label="Company" value={item.company} onCopy={(v, l) => onCopy(v, l, false)} />
                <FieldRow label="Job title" value={item.jobTitle} onCopy={(v, l) => onCopy(v, l, false)} />
                <FieldRow label="Email" value={item.identityEmail} onCopy={(v, l) => onCopy(v, l, false)} />
                <FieldRow label="Phone" value={item.phone} mono onCopy={(v, l) => onCopy(v, l, false)} />
                <FieldRow
                  label="Address"
                  value={[
                    item.address,
                    [item.city, item.region, item.postalCode].filter(Boolean).join(', '),
                    item.country,
                  ]
                    .filter(Boolean)
                    .join('\n')}
                  multiline
                  onCopy={(v, l) => onCopy(v, l, false)}
                />
                <FieldRow label="Date of birth" value={item.birthDate} mono onCopy={(v, l) => onCopy(v, l, false)} />
              </>
            )}

            {item.category === 'ssh_key' && (
              <>
                <FieldRow label="Host / Server" value={item.keyHost} mono onCopy={(v, l) => onCopy(v, l, false)} />
                <FieldRow label="Fingerprint" value={item.fingerprint} mono onCopy={(v, l) => onCopy(v, l, false)} />
                <FieldRow
                  label="Public key"
                  value={item.publicKey}
                  mono
                  multiline
                  onCopy={(v, l) => onCopy(v, l, false)}
                />
                <FieldRow
                  label="Private key"
                  value={item.privateKey}
                  mono
                  multiline
                  concealed
                  onCopy={(v, l) => onCopy(v, l, true)}
                />
                <FieldRow
                  label="Passphrase"
                  value={item.passphrase}
                  concealed
                  colorize={colorPasswords}
                  onCopy={(v, l) => onCopy(v, l, true)}
                />
              </>
            )}

            {item.category === 'api_credential' && (
              <>
                <FieldRow label="Environment" value={item.apiEnvironment} onCopy={(v, l) => onCopy(v, l, false)} />
                <FieldRow
                  label="Endpoint"
                  value={item.apiEndpoint}
                  mono
                  href={sanitizeExternalUrl(item.apiEndpoint)}
                  onCopy={(v, l) => onCopy(v, l, false)}
                />
                <FieldRow label="API Key / Client ID" value={item.apiKey} mono onCopy={(v, l) => onCopy(v, l, true)} />
                <FieldRow
                  label="Secret Key / Token"
                  value={item.apiSecret}
                  mono
                  concealed
                  colorize={colorPasswords}
                  onCopy={(v, l) => onCopy(v, l, true)}
                />
              </>
            )}

            {item.category === 'wifi' && (
              <>
                <FieldRow label="Network name (SSID)" value={item.networkName} onCopy={(v, l) => onCopy(v, l, false)} />
                <FieldRow
                  label="Password"
                  value={item.networkPassword}
                  concealed
                  colorize={colorPasswords}
                  onCopy={(v, l) => onCopy(v, l, true)}
                />
                <FieldRow label="Security" value={item.securityType} onCopy={(v, l) => onCopy(v, l, false)} />
                <FieldRow
                  label="Router admin URL"
                  value={item.routerUrl}
                  mono
                  href={sanitizeExternalUrl(item.routerUrl)}
                  onCopy={(v, l) => onCopy(v, l, false)}
                />
              </>
            )}
          </section>

          {/* Custom fields */}
          {item.customFields.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-1">
              {item.customFields.map((cf) => (
                <FieldRow
                  key={cf.id}
                  label={cf.label || 'Custom field'}
                  value={cf.value}
                  concealed={cf.type === 'concealed'}
                  mono={cf.type === 'concealed' || cf.type === 'otp'}
                  href={cf.type === 'url' ? sanitizeExternalUrl(cf.value) : null}
                  onCopy={(v, l) => onCopy(v, l, cf.type === 'concealed')}
                />
              ))}
            </section>
          )}

          {/* Notes (for non-note categories) */}
          {item.category !== 'note' && item.notes && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-1">
              <FieldRow
                label="Notes"
                value={item.notes}
                multiline
                onCopy={(v, l) => onCopy(v, l, false)}
              />
            </section>
          )}

          {/* Password history */}
          {item.passwordHistory && item.passwordHistory.length > 0 && (
            <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 px-5 py-3.5">
              <button
                type="button"
                onClick={() => setShowHistory((v) => !v)}
                className="w-full flex items-center justify-between text-xs font-medium text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-slate-100"
              >
                <span className="inline-flex items-center gap-2">
                  <History className="w-3.5 h-3.5" />
                  <span>Password history ({item.passwordHistory.length})</span>
                </span>
                <span>{showHistory ? 'Hide' : 'Show'}</span>
              </button>
              {showHistory && (
                <div className="mt-3 pt-2 border-t border-slate-100 dark:border-slate-800 divide-y divide-slate-100 dark:divide-slate-800">
                  {item.passwordHistory.map((entry, idx) => (
                    <div
                      key={`${entry.changedAt}-${idx}`}
                      className="py-2.5 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div className="text-xs text-slate-500 dark:text-slate-400 tabular-nums mb-0.5">
                          Replaced {formatRelativeDate(entry.changedAt)}
                        </div>
                        <ColoredPassword
                          value={entry.value}
                          revealed={true}
                          colorize={colorPasswords}
                          className="text-xs"
                        />
                      </div>
                      <CopyButton
                        value={entry.value}
                        label="Previous password"
                        onCopy={(v, l) => onCopy(v, l, true)}
                      />
                    </div>
                  ))}
                </div>
              )}
            </section>
          )}

          {/* Metadata footer */}
          <div className="pt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-slate-400 dark:text-slate-500 tabular-nums">
            <span>Created {new Date(item.createdAt).toLocaleDateString()}</span>
            <span aria-hidden="true">·</span>
            <span>Modified {new Date(item.updatedAt).toLocaleString()}</span>
            {item.passwordUpdatedAt && (
              <>
                <span aria-hidden="true">·</span>
                <span>
                  Password changed {formatRelativeDate(item.passwordUpdatedAt)}
                </span>
              </>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
