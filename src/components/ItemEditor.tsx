import { FormEvent, useState } from 'react';
import {
  Dices,
  Eye,
  EyeOff,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import {
  CATEGORY_META,
  CustomField,
  ItemCategory,
  Vault,
  VaultItem,
} from '../types/vault';
import { createId } from '../lib/crypto';
import {
  evaluatePasswordStrength,
  generateRandomPassword,
} from '../lib/passwords';
import { detectCardBrand } from '../lib/storage';

const CATEGORIES: ItemCategory[] = [
  'login',
  'card',
  'note',
  'identity',
  'ssh_key',
  'api_credential',
  'wifi',
];

export function ItemEditor({
  initialItem,
  defaultVaultId,
  defaultCategory = 'login',
  defaultPassword = '',
  vaults,
  onSave,
  onCancel,
}: {
  initialItem?: VaultItem | null;
  defaultVaultId: string;
  defaultCategory?: ItemCategory;
  defaultPassword?: string;
  vaults: Vault[];
  onSave: (item: VaultItem) => void;
  onCancel: () => void;
}) {
  const isEditing = Boolean(initialItem);

  const [category, setCategory] = useState<ItemCategory>(
    initialItem?.category || defaultCategory
  );
  const [vaultId, setVaultId] = useState<string>(
    initialItem?.vaultId || defaultVaultId || vaults[0]?.id || 'vault_personal'
  );
  const [title, setTitle] = useState(initialItem?.title || '');
  const [favorite, setFavorite] = useState(initialItem?.favorite || false);
  const [tagsInput, setTagsInput] = useState((initialItem?.tags || []).join(', '));
  const [notes, setNotes] = useState(initialItem?.notes || '');
  const [customFields, setCustomFields] = useState<CustomField[]>(
    initialItem?.customFields || []
  );

  // Login
  const [username, setUsername] = useState(initialItem?.username || '');
  const [email, setEmail] = useState(initialItem?.email || '');
  const [password, setPassword] = useState(
    initialItem?.password ?? defaultPassword
  );
  const [showPassword, setShowPassword] = useState(Boolean(defaultPassword && !isEditing));
  const [urlsText, setUrlsText] = useState((initialItem?.urls || []).join('\n'));
  const [totpSecret, setTotpSecret] = useState(initialItem?.totpSecret || '');

  // Card
  const [cardholderName, setCardholderName] = useState(initialItem?.cardholderName || '');
  const [cardNumber, setCardNumber] = useState(initialItem?.cardNumber || '');
  const [expiryMonth, setExpiryMonth] = useState(initialItem?.expiryMonth || '');
  const [expiryYear, setExpiryYear] = useState(initialItem?.expiryYear || '');
  const [cvv, setCvv] = useState(initialItem?.cvv || '');
  const [cardPin, setCardPin] = useState(initialItem?.cardPin || '');
  const [billingZip, setBillingZip] = useState(initialItem?.billingZip || '');

  // Identity
  const [fullName, setFullName] = useState(initialItem?.fullName || '');
  const [company, setCompany] = useState(initialItem?.company || '');
  const [jobTitle, setJobTitle] = useState(initialItem?.jobTitle || '');
  const [identityEmail, setIdentityEmail] = useState(initialItem?.identityEmail || '');
  const [phone, setPhone] = useState(initialItem?.phone || '');
  const [address, setAddress] = useState(initialItem?.address || '');
  const [city, setCity] = useState(initialItem?.city || '');
  const [region, setRegion] = useState(initialItem?.region || '');
  const [postalCode, setPostalCode] = useState(initialItem?.postalCode || '');
  const [country, setCountry] = useState(initialItem?.country || '');
  const [birthDate, setBirthDate] = useState(initialItem?.birthDate || '');

  // SSH Key
  const [keyHost, setKeyHost] = useState(initialItem?.keyHost || '');
  const [fingerprint, setFingerprint] = useState(initialItem?.fingerprint || '');
  const [publicKey, setPublicKey] = useState(initialItem?.publicKey || '');
  const [privateKey, setPrivateKey] = useState(initialItem?.privateKey || '');
  const [passphrase, setPassphrase] = useState(initialItem?.passphrase || '');

  // API Credential
  const [apiEnvironment, setApiEnvironment] = useState(initialItem?.apiEnvironment || '');
  const [apiEndpoint, setApiEndpoint] = useState(initialItem?.apiEndpoint || '');
  const [apiKey, setApiKey] = useState(initialItem?.apiKey || '');
  const [apiSecret, setApiSecret] = useState(initialItem?.apiSecret || '');

  // Wi-Fi
  const [networkName, setNetworkName] = useState(initialItem?.networkName || '');
  const [networkPassword, setNetworkPassword] = useState(initialItem?.networkPassword || '');
  const [securityType, setSecurityType] = useState(initialItem?.securityType || 'WPA3-Personal');
  const [routerUrl, setRouterUrl] = useState(initialItem?.routerUrl || '');

  const [error, setError] = useState('');

  const strength = category === 'login' ? evaluatePasswordStrength(password) : null;

  const handleGenerateInline = (setter: (val: string) => void) => {
    const generated = generateRandomPassword({
      length: 20,
      uppercase: true,
      lowercase: true,
      numbers: true,
      symbols: true,
      avoidAmbiguous: true,
    });
    setter(generated);
    setShowPassword(true);
  };

  const addCustomField = () => {
    setCustomFields((prev) => [
      ...prev,
      { id: createId('cf'), label: '', value: '', type: 'text' },
    ]);
  };

  const updateCustomField = (id: string, patch: Partial<CustomField>) => {
    setCustomFields((prev) =>
      prev.map((cf) => (cf.id === id ? { ...cf, ...patch } : cf))
    );
  };

  const removeCustomField = (id: string) => {
    setCustomFields((prev) => prev.filter((cf) => cf.id !== id));
  };

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    const cleanTitle = title.trim();
    if (!cleanTitle) {
      setError('Give this item a title before saving.');
      return;
    }

    const now = new Date().toISOString();
    const tags = tagsInput
      .split(',')
      .map((t) => t.trim().toLowerCase())
      .filter(Boolean)
      .filter((t, idx, arr) => arr.indexOf(t) === idx);

    const urls = urlsText
      .split('\n')
      .map((u) => u.trim())
      .filter(Boolean);

    const cleanCustomFields = customFields.filter(
      (cf) => cf.label.trim() || cf.value.trim()
    );

    let passwordHistory = initialItem?.passwordHistory
      ? [...initialItem.passwordHistory]
      : [];
    let passwordUpdatedAt = initialItem?.passwordUpdatedAt;

    if (category === 'login') {
      if (isEditing && initialItem?.password && initialItem.password !== password) {
        passwordHistory = [
          { value: initialItem.password, changedAt: now },
          ...passwordHistory,
        ].slice(0, 12);
        passwordUpdatedAt = now;
      } else if (!isEditing && password) {
        passwordUpdatedAt = now;
      }
    }

    const item: VaultItem = {
      id: initialItem?.id || createId('item'),
      vaultId,
      category,
      title: cleanTitle,
      favorite,
      archived: initialItem?.archived || false,
      trashed: initialItem?.trashed || false,
      tags,
      notes,
      createdAt: initialItem?.createdAt || now,
      updatedAt: now,
      passwordUpdatedAt,
      passwordHistory,
      customFields: cleanCustomFields,
    };

    if (category === 'login') {
      item.username = username.trim() || undefined;
      item.email = email.trim() || undefined;
      item.password = password || undefined;
      item.urls = urls;
      item.totpSecret = totpSecret.trim() || undefined;
    } else if (category === 'card') {
      item.cardholderName = cardholderName.trim() || undefined;
      item.cardNumber = cardNumber.trim() || undefined;
      item.cardBrand = detectCardBrand(cardNumber);
      item.expiryMonth = expiryMonth.trim() || undefined;
      item.expiryYear = expiryYear.trim() || undefined;
      item.cvv = cvv.trim() || undefined;
      item.cardPin = cardPin.trim() || undefined;
      item.billingZip = billingZip.trim() || undefined;
    } else if (category === 'identity') {
      item.fullName = fullName.trim() || undefined;
      item.company = company.trim() || undefined;
      item.jobTitle = jobTitle.trim() || undefined;
      item.identityEmail = identityEmail.trim() || undefined;
      item.phone = phone.trim() || undefined;
      item.address = address.trim() || undefined;
      item.city = city.trim() || undefined;
      item.region = region.trim() || undefined;
      item.postalCode = postalCode.trim() || undefined;
      item.country = country.trim() || undefined;
      item.birthDate = birthDate.trim() || undefined;
    } else if (category === 'ssh_key') {
      item.keyHost = keyHost.trim() || undefined;
      item.fingerprint = fingerprint.trim() || undefined;
      item.publicKey = publicKey.trim() || undefined;
      item.privateKey = privateKey || undefined;
      item.passphrase = passphrase || undefined;
    } else if (category === 'api_credential') {
      item.apiEnvironment = apiEnvironment.trim() || undefined;
      item.apiEndpoint = apiEndpoint.trim() || undefined;
      item.apiKey = apiKey.trim() || undefined;
      item.apiSecret = apiSecret || undefined;
    } else if (category === 'wifi') {
      item.networkName = networkName.trim() || undefined;
      item.networkPassword = networkPassword || undefined;
      item.securityType = securityType.trim() || undefined;
      item.routerUrl = routerUrl.trim() || undefined;
    }

    onSave(item);
  };

  const inputClass =
    'w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100 placeholder:text-slate-400 focus:outline-none focus:ring-2 focus:ring-blue-500';
  const labelClass =
    'block text-xs font-medium text-slate-600 dark:text-slate-400 mb-1';

  return (
    <form
      onSubmit={handleSubmit}
      className="flex-1 flex flex-col h-full min-w-0 bg-slate-50/60 dark:bg-slate-950/60 overflow-hidden"
    >
      {/* Header */}
      <div className="h-14 px-4 sm:px-6 flex items-center justify-between gap-3 border-b border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-950 shrink-0">
        <h2 className="text-[15px] font-semibold text-slate-900 dark:text-slate-100 truncate">
          {isEditing ? `Edit ${initialItem?.title}` : `New ${CATEGORY_META[category].label}`}
        </h2>
        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={onCancel}
            className="px-3.5 py-1.5 text-xs font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap shrink-0"
          >
            Cancel
          </button>
          <button
            type="submit"
            className="px-4 py-1.5 text-xs font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors whitespace-nowrap shrink-0"
          >
            Save
          </button>
        </div>
      </div>

      {/* Form body */}
      <div className="flex-1 overflow-y-auto px-5 sm:px-8 lg:px-12 py-7">
        <div className="max-w-2xl space-y-6">
          {error && (
            <p
              role="alert"
              className="text-sm text-rose-600 dark:text-rose-400 bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-900/60 rounded-lg px-3.5 py-2.5"
            >
              {error}
            </p>
          )}

          {/* Core meta */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label htmlFor="editor-category" className={labelClass}>
                  Category
                </label>
                <select
                  id="editor-category"
                  value={category}
                  disabled={isEditing}
                  onChange={(e) => setCategory(e.target.value as ItemCategory)}
                  className={`${inputClass} disabled:opacity-60`}
                >
                  {CATEGORIES.map((c) => (
                    <option key={c} value={c}>
                      {CATEGORY_META[c].label}
                    </option>
                  ))}
                </select>
              </div>

              <div>
                <label htmlFor="editor-vault" className={labelClass}>
                  Vault
                </label>
                <select
                  id="editor-vault"
                  value={vaultId}
                  onChange={(e) => setVaultId(e.target.value)}
                  className={inputClass}
                >
                  {vaults.map((v) => (
                    <option key={v.id} value={v.id}>
                      {v.name}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            <div>
              <label htmlFor="editor-title" className={labelClass}>
                Title
              </label>
              <input
                id="editor-title"
                type="text"
                autoFocus
                value={title}
                onChange={(e) => {
                  setTitle(e.target.value);
                  if (error) setError('');
                }}
                placeholder="e.g. GitHub, Bank Card, Home Wi-Fi"
                className={inputClass}
              />
            </div>

            <div className="flex items-center justify-between gap-4">
              <div className="flex-1">
                <label htmlFor="editor-tags" className={labelClass}>
                  Tags <span className="font-normal text-slate-400">(comma-separated)</span>
                </label>
                <input
                  id="editor-tags"
                  type="text"
                  value={tagsInput}
                  onChange={(e) => setTagsInput(e.target.value)}
                  placeholder="work, finance, 2fa"
                  className={inputClass}
                />
              </div>
              <label className="pt-5 inline-flex items-center gap-2 text-xs font-medium text-slate-600 dark:text-slate-300 shrink-0">
                <input
                  type="checkbox"
                  checked={favorite}
                  onChange={(e) => setFavorite(e.target.checked)}
                  className="rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                />
                <span>Favorite</span>
              </label>
            </div>
          </div>

          {/* Category-specific fields */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-4">
            {category === 'login' && (
              <>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="login-username" className={labelClass}>
                      Username
                    </label>
                    <input
                      id="login-username"
                      type="text"
                      value={username}
                      onChange={(e) => setUsername(e.target.value)}
                      placeholder="username"
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label htmlFor="login-email" className={labelClass}>
                      Email
                    </label>
                    <input
                      id="login-email"
                      type="email"
                      value={email}
                      onChange={(e) => setEmail(e.target.value)}
                      placeholder="name@example.com"
                      className={inputClass}
                    />
                  </div>
                </div>

                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="login-password" className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Password
                    </label>
                    <button
                      type="button"
                      onClick={() => handleGenerateInline(setPassword)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      <Dices className="w-3.5 h-3.5" />
                      <span>Generate strong</span>
                    </button>
                  </div>
                  <div className="relative">
                    <input
                      id="login-password"
                      type={showPassword ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder="Enter or generate a password"
                      className={`${inputClass} font-mono pr-10`}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword((v) => !v)}
                      className="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                      aria-label={showPassword ? 'Hide password' : 'Show password'}
                    >
                      {showPassword ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  {strength && password && (
                    <div className="mt-1.5 text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                      Strength: <span className="font-medium text-slate-700 dark:text-slate-300">{strength.label}</span> · {strength.entropyBits} bits
                    </div>
                  )}
                </div>

                <div>
                  <label htmlFor="login-totp" className={labelClass}>
                    One-time password secret (TOTP Base32 or otpauth:// URI)
                  </label>
                  <input
                    id="login-totp"
                    type="text"
                    value={totpSecret}
                    onChange={(e) => setTotpSecret(e.target.value)}
                    placeholder="JBSWY3DPEHPK3PXP"
                    className={`${inputClass} font-mono`}
                  />
                </div>

                <div>
                  <label htmlFor="login-urls" className={labelClass}>
                    Websites <span className="font-normal text-slate-400">(one per line)</span>
                  </label>
                  <textarea
                    id="login-urls"
                    rows={2}
                    value={urlsText}
                    onChange={(e) => setUrlsText(e.target.value)}
                    placeholder="https://example.com/login"
                    className={`${inputClass} font-mono text-xs`}
                  />
                </div>
              </>
            )}

            {category === 'card' && (
              <>
                <div>
                  <label htmlFor="card-holder" className={labelClass}>
                    Cardholder name
                  </label>
                  <input
                    id="card-holder"
                    type="text"
                    value={cardholderName}
                    onChange={(e) => setCardholderName(e.target.value)}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label htmlFor="card-number" className={labelClass}>
                    Card number
                  </label>
                  <input
                    id="card-number"
                    type="text"
                    value={cardNumber}
                    onChange={(e) => setCardNumber(e.target.value)}
                    placeholder="4242 4242 4242 4242"
                    className={`${inputClass} font-mono`}
                  />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div>
                    <label htmlFor="card-month" className={labelClass}>Month</label>
                    <input
                      id="card-month"
                      type="text"
                      maxLength={2}
                      value={expiryMonth}
                      onChange={(e) => setExpiryMonth(e.target.value)}
                      placeholder="MM"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label htmlFor="card-year" className={labelClass}>Year</label>
                    <input
                      id="card-year"
                      type="text"
                      maxLength={4}
                      value={expiryYear}
                      onChange={(e) => setExpiryYear(e.target.value)}
                      placeholder="YYYY"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label htmlFor="card-cvv" className={labelClass}>CVV</label>
                    <input
                      id="card-cvv"
                      type="text"
                      maxLength={4}
                      value={cvv}
                      onChange={(e) => setCvv(e.target.value)}
                      placeholder="123"
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                  <div>
                    <label htmlFor="card-pin" className={labelClass}>PIN</label>
                    <input
                      id="card-pin"
                      type="text"
                      maxLength={8}
                      value={cardPin}
                      onChange={(e) => setCardPin(e.target.value)}
                      className={`${inputClass} font-mono`}
                    />
                  </div>
                </div>
                <div>
                  <label htmlFor="card-zip" className={labelClass}>Billing ZIP / Postal code</label>
                  <input
                    id="card-zip"
                    type="text"
                    value={billingZip}
                    onChange={(e) => setBillingZip(e.target.value)}
                    className={`${inputClass} font-mono`}
                  />
                </div>
              </>
            )}

            {category === 'note' && (
              <div>
                <label htmlFor="note-content" className={labelClass}>
                  Encrypted note content
                </label>
                <textarea
                  id="note-content"
                  rows={10}
                  value={notes}
                  onChange={(e) => setNotes(e.target.value)}
                  placeholder="Write recovery codes, private details, or confidential notes…"
                  className={`${inputClass} font-mono text-xs leading-relaxed`}
                />
              </div>
            )}

            {category === 'identity' && (
              <>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="id-fullname" className={labelClass}>Full name</label>
                    <input id="id-fullname" type="text" value={fullName} onChange={(e) => setFullName(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="id-company" className={labelClass}>Company</label>
                    <input id="id-company" type="text" value={company} onChange={(e) => setCompany(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="id-job" className={labelClass}>Job title</label>
                    <input id="id-job" type="text" value={jobTitle} onChange={(e) => setJobTitle(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="id-dob" className={labelClass}>Date of birth</label>
                    <input id="id-dob" type="text" placeholder="YYYY-MM-DD" value={birthDate} onChange={(e) => setBirthDate(e.target.value)} className={`${inputClass} font-mono`} />
                  </div>
                  <div>
                    <label htmlFor="id-email" className={labelClass}>Email</label>
                    <input id="id-email" type="email" value={identityEmail} onChange={(e) => setIdentityEmail(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="id-phone" className={labelClass}>Phone</label>
                    <input id="id-phone" type="text" value={phone} onChange={(e) => setPhone(e.target.value)} className={inputClass} />
                  </div>
                </div>
                <div>
                  <label htmlFor="id-address" className={labelClass}>Street address</label>
                  <input id="id-address" type="text" value={address} onChange={(e) => setAddress(e.target.value)} className={inputClass} />
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  <div className="col-span-2 sm:col-span-1">
                    <label htmlFor="id-city" className={labelClass}>City</label>
                    <input id="id-city" type="text" value={city} onChange={(e) => setCity(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="id-region" className={labelClass}>State / Region</label>
                    <input id="id-region" type="text" value={region} onChange={(e) => setRegion(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="id-zip" className={labelClass}>Postal code</label>
                    <input id="id-zip" type="text" value={postalCode} onChange={(e) => setPostalCode(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="id-country" className={labelClass}>Country</label>
                    <input id="id-country" type="text" value={country} onChange={(e) => setCountry(e.target.value)} className={inputClass} />
                  </div>
                </div>
              </>
            )}

            {category === 'ssh_key' && (
              <>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="ssh-host" className={labelClass}>Host / Server</label>
                    <input id="ssh-host" type="text" value={keyHost} onChange={(e) => setKeyHost(e.target.value)} placeholder="server.internal" className={`${inputClass} font-mono`} />
                  </div>
                  <div>
                    <label htmlFor="ssh-fp" className={labelClass}>Fingerprint</label>
                    <input id="ssh-fp" type="text" value={fingerprint} onChange={(e) => setFingerprint(e.target.value)} placeholder="SHA256:..." className={`${inputClass} font-mono`} />
                  </div>
                </div>
                <div>
                  <label htmlFor="ssh-pub" className={labelClass}>Public key</label>
                  <textarea id="ssh-pub" rows={2} value={publicKey} onChange={(e) => setPublicKey(e.target.value)} className={`${inputClass} font-mono text-xs`} />
                </div>
                <div>
                  <label htmlFor="ssh-priv" className={labelClass}>Private key</label>
                  <textarea id="ssh-priv" rows={5} value={privateKey} onChange={(e) => setPrivateKey(e.target.value)} className={`${inputClass} font-mono text-xs`} />
                </div>
                <div>
                  <label htmlFor="ssh-pass" className={labelClass}>Passphrase</label>
                  <input id="ssh-pass" type="text" value={passphrase} onChange={(e) => setPassphrase(e.target.value)} className={`${inputClass} font-mono`} />
                </div>
              </>
            )}

            {category === 'api_credential' && (
              <>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="api-env" className={labelClass}>Environment</label>
                    <input id="api-env" type="text" value={apiEnvironment} onChange={(e) => setApiEnvironment(e.target.value)} placeholder="Production, Staging, Sandbox" className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="api-endpoint" className={labelClass}>Endpoint URL</label>
                    <input id="api-endpoint" type="text" value={apiEndpoint} onChange={(e) => setApiEndpoint(e.target.value)} placeholder="https://api.example.com" className={`${inputClass} font-mono`} />
                  </div>
                </div>
                <div>
                  <label htmlFor="api-key" className={labelClass}>API key / Client ID</label>
                  <input id="api-key" type="text" value={apiKey} onChange={(e) => setApiKey(e.target.value)} className={`${inputClass} font-mono`} />
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="api-secret" className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Secret key / Access token
                    </label>
                    <button
                      type="button"
                      onClick={() => handleGenerateInline(setApiSecret)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      <Dices className="w-3.5 h-3.5" />
                      <span>Generate</span>
                    </button>
                  </div>
                  <input id="api-secret" type="text" value={apiSecret} onChange={(e) => setApiSecret(e.target.value)} className={`${inputClass} font-mono`} />
                </div>
              </>
            )}

            {category === 'wifi' && (
              <>
                <div className="grid sm:grid-cols-2 gap-4">
                  <div>
                    <label htmlFor="wifi-ssid" className={labelClass}>Network name (SSID)</label>
                    <input id="wifi-ssid" type="text" value={networkName} onChange={(e) => setNetworkName(e.target.value)} className={inputClass} />
                  </div>
                  <div>
                    <label htmlFor="wifi-sec" className={labelClass}>Security type</label>
                    <input id="wifi-sec" type="text" value={securityType} onChange={(e) => setSecurityType(e.target.value)} placeholder="WPA3-Personal" className={inputClass} />
                  </div>
                </div>
                <div>
                  <div className="flex items-center justify-between mb-1">
                    <label htmlFor="wifi-pass" className="text-xs font-medium text-slate-600 dark:text-slate-400">
                      Wireless password
                    </label>
                    <button
                      type="button"
                      onClick={() => handleGenerateInline(setNetworkPassword)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
                    >
                      <Dices className="w-3.5 h-3.5" />
                      <span>Generate</span>
                    </button>
                  </div>
                  <input id="wifi-pass" type="text" value={networkPassword} onChange={(e) => setNetworkPassword(e.target.value)} className={`${inputClass} font-mono`} />
                </div>
                <div>
                  <label htmlFor="wifi-router" className={labelClass}>Router admin URL</label>
                  <input id="wifi-router" type="text" value={routerUrl} onChange={(e) => setRouterUrl(e.target.value)} placeholder="http://192.168.1.1" className={`${inputClass} font-mono`} />
                </div>
              </>
            )}
          </div>

          {/* Custom fields */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5 space-y-3">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold text-slate-700 dark:text-slate-300">
                Custom fields
              </span>
              <button
                type="button"
                onClick={addCustomField}
                className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Add field</span>
              </button>
            </div>
            {customFields.length === 0 ? (
              <p className="text-xs text-slate-400">
                Store extra account IDs, security answers, or recovery tokens.
              </p>
            ) : (
              <div className="space-y-2.5">
                {customFields.map((cf) => (
                  <div key={cf.id} className="grid grid-cols-12 gap-2 items-center">
                    <input
                      type="text"
                      value={cf.label}
                      onChange={(e) => updateCustomField(cf.id, { label: e.target.value })}
                      placeholder="Label"
                      className={`${inputClass} col-span-4 py-1.5 text-xs`}
                    />
                    <input
                      type="text"
                      value={cf.value}
                      onChange={(e) => updateCustomField(cf.id, { value: e.target.value })}
                      placeholder="Value"
                      className={`${inputClass} col-span-4 py-1.5 text-xs font-mono`}
                    />
                    <select
                      value={cf.type}
                      onChange={(e) =>
                        updateCustomField(cf.id, {
                          type: e.target.value as CustomField['type'],
                        })
                      }
                      className={`${inputClass} col-span-3 py-1.5 text-xs`}
                    >
                      <option value="text">Text</option>
                      <option value="concealed">Secret</option>
                      <option value="url">URL</option>
                      <option value="email">Email</option>
                    </select>
                    <button
                      type="button"
                      onClick={() => removeCustomField(cf.id)}
                      className="col-span-1 flex items-center justify-center p-1.5 text-slate-400 hover:text-rose-600 rounded-md"
                      aria-label="Remove custom field"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>

          {/* Notes */}
          {category !== 'note' && (
            <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-5">
              <label htmlFor="editor-notes" className={labelClass}>
                Notes
              </label>
              <textarea
                id="editor-notes"
                rows={3}
                value={notes}
                onChange={(e) => setNotes(e.target.value)}
                placeholder="Additional context or recovery details…"
                className={inputClass}
              />
            </div>
          )}

          {/* Bottom save bar */}
          <div className="flex items-center justify-end gap-2.5 pb-6">
            <button
              type="button"
              onClick={onCancel}
              className="px-4 py-2 text-sm font-medium rounded-lg border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-300 hover:bg-white dark:hover:bg-slate-800 transition-colors"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="inline-flex items-center gap-1.5 px-5 py-2 text-sm font-semibold rounded-lg bg-blue-600 hover:bg-blue-700 text-white transition-colors"
            >
              <span>{isEditing ? 'Save changes' : 'Create item'}</span>
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}

// Re-export X just in case needed for keyboard closes
export { X };
