'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { AnimatePresence } from 'framer-motion';
import {
  Add20Regular,
  ArrowSync20Regular,
  Copy20Regular,
  Delete20Regular,
  Edit20Regular,
  Eye20Regular,
  Key20Regular,
  LockClosed20Regular,
  People20Regular,
  Shield20Regular,
} from '@fluentui/react-icons';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import { Badge } from '@/components/ui/badge';
import type {
  VaultAuditEntry,
  VaultCategory,
  VaultEnvironment,
  VaultSecretInput,
  VaultSecretMetadata,
} from '@/lib/vault-types';
import type { VaultRequestView } from '@/lib/vault-request-types';
import { ProjectVaultRequests } from './project-vault-requests';
import {
  createVaultSecret,
  deleteVaultSecret,
  requestVaultOtp,
  revealPersonalVaultSecret,
  revealVaultSecret,
  updateVaultSecret,
  updateVaultSecretShares,
} from './vault-actions';

export type VaultEligibleUser = {
  id: string;
  name: string;
  email: string;
};

type Props = {
  projectId: string;
  secrets: VaultSecretMetadata[];
  auditEntries: VaultAuditEntry[];
  requests: VaultRequestView[];
  portalView?: boolean;
  currentUserId: string;
  currentUserEmail: string;
  eligibleUsers: VaultEligibleUser[];
  initialRequestId?: string | null;
};

const CATEGORY_LABELS: Record<VaultCategory, string> = {
  api_key: 'API key',
  connection_string: 'Connection string',
  credential: 'Στοιχεία σύνδεσης',
  other: 'Άλλο',
};

const ENVIRONMENT_LABELS: Record<VaultEnvironment, string> = {
  development: 'Ανάπτυξη',
  staging: 'Δοκιμές',
  production: 'Παραγωγή',
  other: 'Άλλο',
};

const AUDIT_LABELS: Record<VaultAuditEntry['action'], string> = {
  created: 'Δημιουργία',
  updated: 'Ενημέρωση',
  deleted: 'Διαγραφή',
  otp_requested: 'Αποστολή OTP',
  revealed: 'Αποκάλυψη',
  reveal_failed: 'Αποτυχημένο OTP',
  access_granted: 'Κοινοποίηση',
  access_revoked: 'Ανάκληση κοινοποίησης',
};

const inputClass =
  'w-full min-h-11 rounded-md border border-fluent-neutral-20 bg-white px-3 py-2 text-[length:var(--fs-14)] max-md:text-base text-fluent-neutral-90 outline-none transition-colors focus:border-fluent-blue-500 focus:ring-2 focus:ring-fluent-blue-100';

export function ProjectVaultTab({
  projectId,
  secrets,
  auditEntries,
  requests,
  portalView,
  currentUserId,
  currentUserEmail,
  eligibleUsers,
  initialRequestId,
}: Props) {
  const [section, setSection] = useState<'secrets' | 'requests' | 'activity'>(initialRequestId ? 'requests' : 'secrets');
  const [search, setSearch] = useState('');
  const [access, setAccess] = useState('all');
  const [editor, setEditor] = useState<{ secret?: VaultSecretMetadata } | null>(null);
  const [revealing, setRevealing] = useState<VaultSecretMetadata | null>(null);
  const closeReveal = useCallback(() => setRevealing(null), []);
  const [sharing, setSharing] = useState<VaultSecretMetadata | null>(null);
  const [pending, setPending] = useState(false);
  const [message, setMessage] = useState<string | null>(null);

  const query = search.trim().toLocaleLowerCase('el');
  const visibleSecrets = secrets.filter((secret) =>
    (access === 'all' || (access === 'own') === secret.ownedByMe)
    && [secret.label, CATEGORY_LABELS[secret.category], ENVIRONMENT_LABELS[secret.environment]]
      .some((value) => value.toLocaleLowerCase('el').includes(query)),
  );
  const ownedCount = secrets.filter((secret) => secret.ownedByMe).length;
  const sharedCount = secrets.length - ownedCount;

  async function handleDelete(secret: VaultSecretMetadata) {
    if (pending) return;
    if (!window.confirm(`Οριστική διαγραφή του «${secret.label}»;`)) return;
    setMessage(null);
    setPending(true);
    try {
      const result = await deleteVaultSecret(projectId, secret.id);
      setMessage(result.ok ? 'Το μυστικό διαγράφηκε.' : result.error ?? 'Η διαγραφή απέτυχε.');
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Η διαγραφή απέτυχε.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div className="space-y-5">
      <header className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-[length:var(--fs-24)] font-semibold text-fluent-neutral-90">Vault έργου</h2>
          <p className="mt-1 text-[length:var(--fs-14)] text-fluent-neutral-70">Κωδικοί, API keys και στοιχεία σύνδεσης για το έργο.</p>
        </div>
        <Button className="min-h-11 bg-teal-800 hover:bg-teal-900" variant="primary" icon={<Add20Regular />} onClick={() => setEditor({})}>
          Προσθήκη στοιχείου
        </Button>
      </header>

      <div className="flex items-start gap-3 rounded-xl border border-teal-200 bg-teal-50 px-4 py-3 text-[length:var(--fs-14)] text-teal-950">
        <Shield20Regular className="mt-0.5 size-5 shrink-0" aria-hidden="true" />
        <p><strong>Ιδιωτικό μέχρι να το κοινοποιήσεις.</strong> Τα στοιχεία που σου κοινοποιούν ανοίγουν με κωδικό μίας χρήσης.</p>
      </div>

      {message && (
        <p role="status" className="rounded-lg border border-fluent-neutral-20 bg-white px-4 py-3 text-[length:var(--fs-14)] text-fluent-neutral-90">
          {message}
        </p>
      )}

      <div className="min-w-0 overflow-hidden rounded-xl border border-fluent-neutral-20 bg-white">
        <nav className="flex flex-wrap gap-x-3 border-b border-fluent-neutral-20 px-4" aria-label="Ενότητες Vault">
          {([
            ['secrets', 'Στοιχεία πρόσβασης'],
            ['requests', 'Αιτήματα'],
            ['activity', 'Ιστορικό'],
          ] as const).map(([id, label]) => (
            <button key={id} type="button" aria-current={section === id ? 'page' : undefined}
              onClick={() => setSection(id)}
              className={`min-h-11 border-b-2 px-1 text-[length:var(--fs-14)] outline-offset-2 ${section === id ? 'border-teal-800 font-semibold text-teal-900' : 'border-transparent text-fluent-neutral-70 hover:text-fluent-neutral-90'}`}>
              {label}
            </button>
          ))}
        </nav>

        {section === 'requests' && (
          <div className="p-4">
            <ProjectVaultRequests projectId={projectId} requests={requests} eligibleUsers={eligibleUsers}
              currentUserId={currentUserId} initialRequestId={initialRequestId} portalView={portalView}
              onRevealSecret={(secretId) => {
                const secret = secrets.find((item) => item.id === secretId);
                if (secret) setRevealing(secret);
                else setMessage('Το στοιχείο πρόσβασης δεν είναι πλέον διαθέσιμο.');
              }}
            />
          </div>
        )}

        {section === 'activity' && (
          <section className="p-4">
            <h3 className="font-semibold text-fluent-neutral-90">Πρόσφατη δραστηριότητα</h3>
            {auditEntries.length === 0 && <p className="mt-2 text-[length:var(--fs-14)] text-fluent-neutral-70">Δεν υπάρχει καταγεγραμμένη δραστηριότητα.</p>}
            <ul className="divide-y divide-fluent-neutral-10">
              {auditEntries.map((entry) => (
                <li key={entry.id} className="flex flex-wrap items-center justify-between gap-2 py-3 text-[length:var(--fs-14)]">
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <span className="font-medium text-fluent-neutral-90">{AUDIT_LABELS[entry.action]}</span>
                    {entry.secretLabel && <span className="text-fluent-neutral-70"> · {entry.secretLabel}</span>}
                    <p className="text-[length:var(--fs-12)] text-fluent-neutral-70">{entry.actorName}</p>
                  </div>
                  <time dateTime={entry.createdAt.toISOString()} className="text-[length:var(--fs-12)] text-fluent-neutral-70">
                    {entry.createdAt.toLocaleString('el-GR', { timeZone: 'Europe/Athens', day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit' })}
                  </time>
                </li>
              ))}
            </ul>
          </section>
        )}

        {section === 'secrets' && (secrets.length === 0 ? (
          <div className="p-8 text-center">
            <Key20Regular className="mx-auto mb-2 size-7 text-teal-800" aria-hidden="true" />
            <h3 className="font-semibold text-fluent-neutral-90">Δεν έχεις ακόμη στοιχεία πρόσβασης</h3>
            <p className="mt-1 text-[length:var(--fs-14)] text-fluent-neutral-70">Πρόσθεσε ένα στοιχείο ή ζήτησέ το από κάποιον συμμετέχοντα.</p>
            <Button className="mt-3 min-h-11" onClick={() => setSection('requests')}>Άνοιγμα αιτημάτων</Button>
          </div>
        ) : (
          <>
            <div className="flex flex-wrap gap-2 p-4">
              <input type="search" aria-label="Αναζήτηση στοιχείου" placeholder="Αναζήτηση στοιχείου"
                className={`${inputClass} sm:max-w-80`} value={search} onChange={(event) => setSearch(event.target.value)} />
              <select aria-label="Φίλτρο πρόσβασης" className={`${inputClass} sm:w-auto`}
                value={access} onChange={(event) => setAccess(event.target.value)}>
                <option value="all">Όλα τα στοιχεία</option>
                <option value="own">Δικά μου</option>
                <option value="shared">Κοινοποιημένα σε εμένα</option>
              </select>
            </div>

            <div aria-hidden="true" className="hidden grid-cols-[minmax(0,1.2fr)_minmax(0,0.65fr)_minmax(0,0.95fr)_minmax(0,1.55fr)] gap-4 border-y border-fluent-neutral-20 bg-fluent-neutral-4 px-4 py-2 text-[length:var(--fs-14)] font-medium text-fluent-neutral-70 lg:grid">
              <span>Στοιχείο</span><span>Περιβάλλον</span><span>Πρόσβαση</span><span>Ενέργειες</span>
            </div>

            <ul className="divide-y divide-fluent-neutral-10">
              {visibleSecrets.map((secret) => (
                <li key={secret.id} className="grid grid-cols-2 items-center gap-x-4 gap-y-3 px-4 py-3 text-[length:var(--fs-14)] lg:grid-cols-[minmax(0,1.2fr)_minmax(0,0.65fr)_minmax(0,0.95fr)_minmax(0,1.55fr)]">
                  <div className="col-span-2 flex min-w-0 items-center gap-3 lg:col-span-1">
                    <span className="grid size-10 shrink-0 place-items-center rounded-lg bg-fluent-neutral-4 text-teal-800"><Key20Regular aria-hidden="true" /></span>
                    <div className="min-w-0 [overflow-wrap:anywhere]">
                      <h3 className="font-semibold text-fluent-neutral-90">{secret.label}</h3>
                      <p className="text-[length:var(--fs-12)] text-fluent-neutral-70">{CATEGORY_LABELS[secret.category]}</p>
                    </div>
                  </div>
                  <div><Badge variant={secret.environment === 'production' ? 'orange' : 'neutral'}>{ENVIRONMENT_LABELS[secret.environment]}</Badge></div>
                  <div className="min-w-0 [overflow-wrap:anywhere]">
                    <p className="font-medium text-fluent-neutral-90">{secret.ownedByMe ? 'Δικό μου' : 'Μου κοινοποιήθηκε'}</p>
                    <p className="text-[length:var(--fs-12)] text-fluent-neutral-70">{secret.ownedByMe
                      ? (secret.sharedUserIds.length ? `Άτομα με πρόσβαση: ${secret.sharedUserIds.length}` : 'Ορατό μόνο σε εμένα')
                      : `Από ${secret.createdByName}`}</p>
                  </div>
                  <div className="col-span-2 flex flex-wrap items-center gap-1 lg:col-span-1">
                    <Button className="min-h-11" size="sm" onClick={() => setRevealing(secret)} icon={<Eye20Regular />}>
                      {secret.ownedByMe ? 'Προβολή' : 'Προβολή με OTP'}
                    </Button>
                    {secret.ownedByMe && (
                      <>
                        <Button className="min-h-11 text-teal-900" size="sm" variant="ghost" onClick={() => setSharing(secret)}>Κοινοποίηση</Button>
                        <Button className="min-h-11 min-w-11 px-2" size="sm" variant="ghost" onClick={() => setEditor({ secret })} aria-label={`Επεξεργασία ${secret.label}`} title="Επεξεργασία"><Edit20Regular /></Button>
                        <Button className="min-h-11 min-w-11 px-2" size="sm" variant="ghost" disabled={pending} onClick={() => handleDelete(secret)} aria-label={`Διαγραφή ${secret.label}`} title="Διαγραφή"><Delete20Regular /></Button>
                      </>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {visibleSecrets.length === 0 && <p className="px-4 pb-4 text-[length:var(--fs-14)] text-fluent-neutral-70">Δεν βρέθηκε στοιχείο για αυτά τα φίλτρα.</p>}
            <div className="flex flex-wrap items-center justify-between gap-2 border-t border-fluent-neutral-20 px-4 py-3 text-[length:var(--fs-12)] text-fluent-neutral-70">
              <span role="status">{visibleSecrets.length} από {secrets.length} στοιχεία</span>
              <figure className="flex flex-wrap items-center gap-2" aria-label="Κατανομή πρόσβασης">
                <div className="flex h-2 w-14 overflow-hidden rounded-full bg-fluent-neutral-30" aria-hidden="true">
                  <span className="bg-teal-800" style={{ width: `${100 * ownedCount / secrets.length}%` }} />
                </div>
                <figcaption>{ownedCount} δικά μου · {sharedCount} κοινοποιημένα σε εμένα</figcaption>
              </figure>
            </div>
          </>
        ))}
      </div>

      <AnimatePresence>
        {editor && (
          <SecretEditorModal
            projectId={projectId}
            secret={editor.secret}
            onClose={() => setEditor(null)}
            onSaved={() => {
              setEditor(null);
              setMessage(editor.secret ? 'Το μυστικό ενημερώθηκε.' : 'Το μυστικό προστέθηκε στο Vault.');
            }}
          />
        )}
        {revealing && (
          <RevealModal
            projectId={projectId}
            secret={revealing}
            email={currentUserEmail}
            onClose={closeReveal}
          />
        )}
        {sharing && (
          <ShareModal
            projectId={projectId}
            secret={sharing}
            users={eligibleUsers}
            initialUserIds={sharing.sharedUserIds}
            onClose={() => setSharing(null)}
            onSaved={() => setSharing(null)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}

function SecretEditorModal({
  projectId,
  secret,
  onClose,
  onSaved,
}: {
  projectId: string;
  secret?: VaultSecretMetadata;
  onClose: () => void;
  onSaved: () => void;
}) {
  const [label, setLabel] = useState(secret?.label ?? '');
  const [category, setCategory] = useState<VaultCategory>(secret?.category ?? 'api_key');
  const [environment, setEnvironment] = useState<VaultEnvironment>(secret?.environment ?? 'production');
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (pending) return;
    setError(null);
    const input: VaultSecretInput = { label, category, environment, value };
    setPending(true);
    try {
      const result = secret
        ? await updateVaultSecret(projectId, secret.id, input)
        : await createVaultSecret(projectId, input);
      if (result.ok) onSaved();
      else setError(result.error ?? 'Η αποθήκευση απέτυχε.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Η αποθήκευση απέτυχε.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      title={secret ? `Επεξεργασία: ${secret.label}` : 'Νέο προσωπικό μυστικό'}
      description="Η τιμή κρυπτογραφείται στον server. Το μυστικό ξεκινά ιδιωτικό και εμφανίζεται μόνο μετά από ενέργειά σου."
      onClose={onClose}
    >
      <form onSubmit={submit} className="space-y-4">
        <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">
          Τίτλος
          <input autoFocus required maxLength={120} className={`${inputClass} mt-1.5`} value={label} onChange={(e) => setLabel(e.target.value)} placeholder="π.χ. OpenAI production key" />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">
            Τύπος
            <select className={`${inputClass} mt-1.5`} value={category} onChange={(e) => setCategory(e.target.value as VaultCategory)}>
              {Object.entries(CATEGORY_LABELS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </label>
          <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">
            Περιβάλλον
            <select className={`${inputClass} mt-1.5`} value={environment} onChange={(e) => setEnvironment(e.target.value as VaultEnvironment)}>
              {Object.entries(ENVIRONMENT_LABELS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </label>
        </div>
        <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">
          {secret ? 'Νέα τιμή (προαιρετικό)' : 'Μυστική τιμή'}
          <textarea
            required={!secret}
            rows={5}
            maxLength={32768}
            autoComplete="off"
            spellCheck={false}
            className={`${inputClass} mt-1.5 resize-y font-mono text-[length:var(--fs-12)]`}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={secret ? 'Άφησέ το κενό για να διατηρηθεί η τρέχουσα τιμή' : 'Επικόλλησε το κλειδί ή το connection string'}
          />
        </label>
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[length:var(--fs-14)] text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-black/5 pt-4">
          <Button type="button" onClick={onClose}>Ακύρωση</Button>
          <Button type="submit" variant="primary" disabled={pending}>{pending ? 'Κρυπτογράφηση…' : 'Αποθήκευση'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function RevealModal({
  projectId,
  secret,
  email,
  onClose,
}: {
  projectId: string;
  secret: VaultSecretMetadata;
  email: string;
  onClose: () => void;
}) {
  const [stage, setStage] = useState<'loading' | 'confirm' | 'code' | 'revealed'>(
    secret.ownedByMe ? 'loading' : 'confirm',
  );
  const [challengeId, setChallengeId] = useState<string | null>(null);
  const [code, setCode] = useState('');
  const [value, setValue] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [resendAt, setResendAt] = useState(0);
  const [now, setNow] = useState(Date.now());
  const [pending, setPending] = useState(false);
  const personalRevealStarted = useRef(false);

  useEffect(() => {
    if (!secret.ownedByMe || personalRevealStarted.current) return;
    personalRevealStarted.current = true;
    revealPersonal();
  }, []);

  useEffect(() => {
    if (!resendAt) return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [resendAt]);

  useEffect(() => {
    if (!value) return;
    const timer = window.setTimeout(onClose, 60_000);
    return () => window.clearTimeout(timer);
  }, [value, onClose]);

  async function revealPersonal() {
    setError(null);
    setStage('loading');
    setPending(true);
    try {
      const result = await revealPersonalVaultSecret(projectId, secret.id);
      if (result.ok && result.value !== undefined) {
        setValue(result.value);
        setStage('revealed');
      } else {
        setError(result.error ?? 'Η αποκάλυψη απέτυχε.');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Η αποκάλυψη απέτυχε.');
    } finally {
      setPending(false);
    }
  }

  async function requestCode() {
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      const result = await requestVaultOtp(projectId, secret.id);
      if (!result.ok) {
        setError(result.error ?? 'Η αποστολή απέτυχε.');
        if (result.retryAfterSeconds) setResendAt(Date.now() + result.retryAfterSeconds * 1000);
        return;
      }
      setChallengeId(result.challengeId ?? null);
      setCode('');
      setStage('code');
      setResendAt(Date.now() + 60_000);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Η αποστολή απέτυχε.');
    } finally {
      setPending(false);
    }
  }

  async function verify(event: React.FormEvent) {
    event.preventDefault();
    if (!challengeId || pending) return;
    setError(null);
    setPending(true);
    try {
      const result = await revealVaultSecret(projectId, secret.id, challengeId, code);
      if (result.ok && result.value !== undefined) {
        setValue(result.value);
        setCode('');
        setStage('revealed');
      } else {
        setError(result.error ?? 'Η επαλήθευση απέτυχε.');
      }
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Η επαλήθευση απέτυχε.');
    } finally {
      setPending(false);
    }
  }

  async function copyValue() {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      setError('Η αντιγραφή δεν επιτρέπεται από τον browser. Επίλεξε και αντίγραψε την τιμή χειροκίνητα.');
    }
  }

  const resendSeconds = Math.max(0, Math.ceil((resendAt - now) / 1000));

  return (
    <Modal
      title={stage === 'revealed' ? secret.label : secret.ownedByMe ? 'Αποκάλυψη μυστικού' : 'Αποκάλυψη με OTP'}
      description={stage === 'revealed'
        ? 'Το παράθυρο θα κλείσει αυτόματα σε 60 δευτερόλεπτα.'
        : secret.ownedByMe
          ? 'Άμεση αποκρυπτογράφηση του προσωπικού σου μυστικού.'
          : `Θα χρησιμοποιηθεί το email ${email}.`}
      onClose={onClose}
      size="sm"
    >
      {stage === 'loading' && (
        <div className="space-y-4 text-center">
          <LockClosed20Regular className="mx-auto h-7 w-7 text-fluent-blue-600" />
          {!error && <p className="text-[length:var(--fs-14)] text-fluent-neutral-70">Αποκρυπτογράφηση…</p>}
          {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[length:var(--fs-14)] text-red-700">{error}</p>}
          {error && <Button className="w-full" variant="primary" disabled={pending} onClick={revealPersonal}>Δοκίμασε ξανά</Button>}
        </div>
      )}

      {stage === 'confirm' && (
        <div className="space-y-4">
          <div className="rounded-lg bg-fluent-neutral-4 p-4 text-[length:var(--fs-14)] text-fluent-neutral-80">
            <LockClosed20Regular className="mb-2 h-6 w-6 text-fluent-blue-600" />
            <p>Για το <strong>{secret.label}</strong> θα σταλεί κωδικός 6 ψηφίων. Ισχύει για 5 λεπτά και χρησιμοποιείται μία φορά.</p>
          </div>
          {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[length:var(--fs-14)] text-red-700">{error}</p>}
          <Button className="w-full" variant="primary" disabled={pending} onClick={requestCode}>
            {pending ? 'Αποστολή…' : 'Αποστολή OTP'}
          </Button>
        </div>
      )}

      {stage === 'code' && (
        <form onSubmit={verify} className="space-y-4">
          <label className="block text-center text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">
            Κωδικός 6 ψηφίων
            <input
              autoFocus
              required
              inputMode="numeric"
              autoComplete="one-time-code"
              pattern="[0-9]{6}"
              maxLength={6}
              value={code}
              onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
              className="mt-2 h-14 w-full rounded-md border border-fluent-neutral-20 text-center font-mono text-[length:var(--fs-24)] tracking-[0.5em] outline-none focus:border-fluent-blue-500 focus:ring-2 focus:ring-fluent-blue-100"
            />
          </label>
          {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[length:var(--fs-14)] text-red-700">{error}</p>}
          <Button type="submit" className="w-full" variant="primary" disabled={pending || code.length !== 6}>
            {pending ? 'Επαλήθευση…' : 'Επαλήθευση και αποκάλυψη'}
          </Button>
          <Button type="button" className="w-full" variant="ghost" disabled={pending || resendSeconds > 0} onClick={requestCode} icon={<ArrowSync20Regular />}>
            {resendSeconds > 0 ? `Νέο OTP σε ${resendSeconds}s` : 'Αποστολή νέου OTP'}
          </Button>
        </form>
      )}

      {stage === 'revealed' && value !== null && (
        <div className="space-y-3">
          <textarea readOnly rows={6} value={value} className="w-full resize-y rounded-md border border-fluent-neutral-20 bg-fluent-neutral-4 p-3 font-mono text-[length:var(--fs-12)] text-fluent-neutral-90 outline-none" />
          {error && <p role="alert" className="text-[length:var(--fs-14)] text-red-700">{error}</p>}
          <Button className="w-full" variant="primary" onClick={copyValue} icon={<Copy20Regular />}>
            {copied ? 'Αντιγράφηκε' : 'Αντιγραφή τιμής'}
          </Button>
          <Button className="w-full" variant="ghost" onClick={onClose} icon={<LockClosed20Regular />}>Κλείδωμα τώρα</Button>
        </div>
      )}
    </Modal>
  );
}

function ShareModal({
  projectId,
  secret,
  users,
  initialUserIds,
  onClose,
  onSaved,
}: {
  projectId: string;
  secret: VaultSecretMetadata;
  users: VaultEligibleUser[];
  initialUserIds: string[];
  onClose: () => void;
  onSaved: () => void;
}) {
  const [selected, setSelected] = useState<Set<string>>(new Set(initialUserIds));
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState(false);

  function toggle(userId: string) {
    setSelected((current) => {
      const next = new Set(current);
      if (next.has(userId)) next.delete(userId);
      else next.add(userId);
      return next;
    });
  }

  async function save() {
    if (pending) return;
    setError(null);
    setPending(true);
    try {
      const result = await updateVaultSecretShares(projectId, secret.id, [...selected]);
      if (result.ok) onSaved();
      else setError(result.error ?? 'Η αποθήκευση απέτυχε.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Η αποθήκευση απέτυχε.');
    } finally {
      setPending(false);
    }
  }

  return (
    <Modal
      title={`Κοινοποίηση: ${secret.label}`}
      description="Επίλεξε συμμετέχοντες του έργου που θα μπορούν να αποκαλύπτουν αυτό το μυστικό με OTP."
      onClose={onClose}
      size="sm"
    >
      <div className="space-y-4">
        <div className="rounded-md bg-fluent-neutral-4 px-3 py-2 text-[length:var(--fs-12)] text-fluent-neutral-70">
          Η κοινοποίηση αφορά μόνο αυτό το μυστικό. Μπορείς να την ανακαλέσεις ανά πάσα στιγμή.
        </div>
        <div className="space-y-1">
          {users.length === 0 ? (
            <p className="px-3 py-6 text-center text-[length:var(--fs-14)] text-fluent-neutral-60">
              Δεν υπάρχουν άλλοι συμμετέχοντες στο έργο.
            </p>
          ) : users.map((user) => (
            <label key={user.id} className="flex min-h-12 cursor-pointer items-center gap-3 rounded-md px-3 py-2 transition-colors hover:bg-fluent-neutral-4">
              <input
                type="checkbox"
                checked={selected.has(user.id)}
                onChange={() => toggle(user.id)}
                className="h-4 w-4 accent-fluent-blue-500"
              />
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[length:var(--fs-14)] font-medium text-fluent-neutral-90">{user.name}</span>
                <span className="block truncate text-[length:var(--fs-12)] text-fluent-neutral-60">{user.email}</span>
              </span>
            </label>
          ))}
        </div>
        {error && <p role="alert" className="rounded-md bg-red-50 px-3 py-2 text-[length:var(--fs-14)] text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 border-t border-black/5 pt-4">
          <Button onClick={onClose}>Ακύρωση</Button>
          <Button variant="primary" disabled={pending} onClick={save}>{pending ? 'Αποθήκευση…' : 'Αποθήκευση κοινοποίησης'}</Button>
        </div>
      </div>
    </Modal>
  );
}
