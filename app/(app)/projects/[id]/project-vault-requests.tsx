'use client';

import Link from 'next/link';
import { useEffect, useState, useTransition } from 'react';
import {
  Add20Regular,
  ArrowSync20Regular,
  CheckmarkCircle20Regular,
  Eye20Regular,
  Key20Regular,
  Open20Regular,
} from '@fluentui/react-icons';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Modal } from '@/components/ui/modal';
import type { VaultCategory, VaultEnvironment } from '@/lib/vault-types';
import type { VaultRequestStatus } from '@/lib/vault-request-policy';
import type { VaultRequestView } from '@/lib/vault-request-types';
import type { VaultEligibleUser } from './project-vault-tab';
import {
  confirmVaultRequest,
  createVaultRequest,
  rejectVaultRequest,
  submitVaultRequest,
} from './vault-request-actions';

const CATEGORY_LABELS: Record<VaultCategory, string> = {
  api_key: 'API key',
  connection_string: 'Connection string',
  credential: 'Στοιχεία σύνδεσης',
  other: 'Άλλο',
};

const ENVIRONMENT_LABELS: Record<VaultEnvironment, string> = {
  development: 'Development',
  staging: 'Staging',
  production: 'Production',
  other: 'Άλλο',
};

const STATUS_LABELS: Record<VaultRequestStatus, string> = {
  pending: 'Αναμένει υποβολή',
  awaiting_requester_confirmation: 'Προς έλεγχο',
  changes_requested: 'Ζητήθηκε διόρθωση',
  confirmed: 'Επιβεβαιωμένο',
};

const STATUS_VARIANTS: Record<VaultRequestStatus, 'blue' | 'green' | 'orange' | 'red'> = {
  pending: 'orange',
  awaiting_requester_confirmation: 'blue',
  changes_requested: 'red',
  confirmed: 'green',
};

const inputClass =
  'w-full min-h-10 rounded-md border border-fluent-neutral-20 bg-white px-3 py-2 text-[length:var(--fs-14)] max-md:text-base text-fluent-neutral-90 outline-none transition-colors focus:border-fluent-blue-500 focus:ring-2 focus:ring-fluent-blue-100';

type ActionState =
  | { kind: 'submit'; request: VaultRequestView }
  | { kind: 'reject'; request: VaultRequestView }
  | { kind: 'confirm'; request: VaultRequestView }
  | null;

export function ProjectVaultRequests({
  projectId,
  requests,
  eligibleUsers,
  currentUserId,
  initialRequestId,
  portalView,
  onRevealSecret,
}: {
  projectId: string;
  requests: VaultRequestView[];
  eligibleUsers: VaultEligibleUser[];
  currentUserId: string;
  initialRequestId?: string | null;
  portalView?: boolean;
  onRevealSecret: (secretId: string) => void;
}) {
  const [creating, setCreating] = useState(false);
  const [action, setAction] = useState<ActionState>(null);
  const [message, setMessage] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  useEffect(() => {
    if (!initialRequestId) return;
    document.querySelector(`[data-vault-request="${CSS.escape(initialRequestId)}"]`)
      ?.scrollIntoView({ behavior: window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 'instant' : 'smooth', block: 'center' });
  }, [initialRequestId, requests.length]);

  function run(
    operation: () => Promise<{ ok: boolean; error?: string }>,
    success: string,
    close: () => void,
  ) {
    setMessage(null);
    startTransition(async () => {
      try {
        const result = await operation();
        if (result.ok) {
          setMessage(success);
          close();
        } else {
          setMessage(result.error ?? 'Η ενέργεια απέτυχε.');
        }
      } catch (error) {
        setMessage(error instanceof Error ? error.message : 'Η ενέργεια απέτυχε.');
      }
    });
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h3 className="text-[length:var(--fs-14)] font-semibold text-fluent-neutral-90">Αιτήματα προς την ομάδα</h3>
          <p className="mt-0.5 max-w-2xl text-[length:var(--fs-12)] leading-5 text-fluent-neutral-60">
            Ζήτα ένα κλειδί ή connection string με περιγραφή. Δημιουργείται συνδεδεμένο task και ολοκληρώνεται μόνο όταν το μυστικό υποβληθεί και επιβεβαιωθεί και από τις δύο πλευρές.
          </p>
        </div>
        <Button
          variant="primary"
          icon={<Add20Regular />}
          disabled={eligibleUsers.length === 0 || pending}
          onClick={() => setCreating(true)}
        >
          Νέο αίτημα
        </Button>
      </div>

      {eligibleUsers.length === 0 && (
        <p className="rounded-lg border border-fluent-neutral-20 bg-white px-4 py-3 text-[length:var(--fs-14)] text-fluent-neutral-60">
          Δεν υπάρχει άλλος συμμετέχων στο έργο για αποστολή αιτήματος.
        </p>
      )}
      {message && (
        <div role="status" className="rounded-md border border-black/5 bg-white px-4 py-3 text-[length:var(--fs-14)] text-fluent-neutral-80">
          {message}
        </div>
      )}

      {requests.length === 0 ? (
        <div className="rounded-xl border border-dashed border-fluent-neutral-20 bg-white px-6 py-12 text-center">
          <ArrowSync20Regular className="mx-auto mb-3 h-9 w-9 text-fluent-neutral-40" />
          <h4 className="text-[length:var(--fs-14)] font-semibold text-fluent-neutral-90">Δεν υπάρχουν αιτήματα</h4>
          <p className="mx-auto mt-1 max-w-md text-[length:var(--fs-12)] text-fluent-neutral-60">
            Τα αιτήματα που δημιουργείς ή σου στέλνουν εμφανίζονται εδώ. Δεν είναι ορατά στους υπόλοιπους συμμετέχοντες.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {requests.map((request) => {
            const isRequester = request.requesterId === currentUserId;
            const canSubmit = !isRequester && (request.status === 'pending' || request.status === 'changes_requested');
            const canReview = isRequester && request.status === 'awaiting_requester_confirmation' && request.secretId;
            return (
              <article
                key={request.id}
                data-vault-request={request.id}
                className={`rounded-xl border bg-white p-4 shadow-fluent-2 ${initialRequestId === request.id ? 'border-fluent-blue-400 ring-2 ring-fluent-blue-100' : 'border-black/5'}`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <Key20Regular className="h-4 w-4 text-fluent-blue-600" />
                      <h4 className="font-semibold text-fluent-neutral-90">{request.label}</h4>
                      <Badge variant={STATUS_VARIANTS[request.status]}>{STATUS_LABELS[request.status]}</Badge>
                      <Badge variant="neutral">{isRequester ? 'Εξερχόμενο' : 'Προς συμπλήρωση'}</Badge>
                    </div>
                    <p className="mt-1 text-[length:var(--fs-12)] text-fluent-neutral-60">
                      {CATEGORY_LABELS[request.category]} · {ENVIRONMENT_LABELS[request.environment]}
                    </p>
                  </div>
                  {!portalView && <Link
                    href={`/board?task=${request.taskId}`}
                    className="inline-flex items-center gap-1 text-[length:var(--fs-12)] font-medium text-fluent-blue-700 hover:underline"
                  >
                    Συνδεδεμένο task <Open20Regular className="h-3.5 w-3.5" />
                  </Link>}
                </div>

                <div className="mt-3 grid gap-3 rounded-lg bg-fluent-neutral-4 p-3 text-[length:var(--fs-12)] text-fluent-neutral-70 sm:grid-cols-2">
                  <p><span className="font-semibold text-fluent-neutral-80">Αιτών:</span> {request.requesterName}</p>
                  <p><span className="font-semibold text-fluent-neutral-80">Αποδέκτης:</span> {request.providerName}</p>
                </div>
                <p className="mt-3 whitespace-pre-wrap text-[length:var(--fs-14)] leading-6 text-fluent-neutral-80">{request.description}</p>

                {request.messages.length > 0 && (
                  <div className="mt-3 space-y-2 border-l-2 border-fluent-blue-100 pl-3">
                    {request.messages.map((entry) => (
                      <div key={entry.id} className="text-[length:var(--fs-12)] leading-5">
                        <span className="font-semibold text-fluent-neutral-80">{entry.authorName}</span>
                        <span className="ml-2 text-fluent-neutral-50">{formatDate(entry.createdAt)}</span>
                        <p className="whitespace-pre-wrap text-fluent-neutral-70">{entry.body}</p>
                      </div>
                    ))}
                  </div>
                )}

                {request.status === 'confirmed' && (
                  <div className="mt-3 rounded-lg bg-green-50 px-3 py-2 text-[length:var(--fs-12)] text-fluent-accent-green">
                    Υποβλήθηκε {request.providerConfirmedAt ? formatDate(request.providerConfirmedAt) : ''} · Επιβεβαιώθηκε {request.requesterConfirmedAt ? formatDate(request.requesterConfirmedAt) : ''}
                  </div>
                )}

                {(canSubmit || canReview) && (
                  <div className="mt-4 flex flex-wrap justify-end gap-2 border-t border-black/5 pt-3">
                    {canSubmit && (
                      <Button variant="primary" disabled={pending} onClick={() => setAction({ kind: 'submit', request })} icon={<Key20Regular />}>
                        {request.status === 'changes_requested' ? 'Νέα υποβολή' : 'Συμπλήρωση μυστικού'}
                      </Button>
                    )}
                    {canReview && (
                      <>
                        <Button variant="secondary" disabled={pending} onClick={() => onRevealSecret(request.secretId!)} icon={<Eye20Regular />}>
                          Έλεγχος με OTP
                        </Button>
                        <Button variant="secondary" disabled={pending} onClick={() => setAction({ kind: 'reject', request })} icon={<ArrowSync20Regular />}>
                          Απάντηση & νέα αίτηση
                        </Button>
                        <Button variant="primary" disabled={pending} onClick={() => setAction({ kind: 'confirm', request })} icon={<CheckmarkCircle20Regular />}>
                          Επιβεβαίωση λειτουργίας
                        </Button>
                      </>
                    )}
                  </div>
                )}
              </article>
            );
          })}
        </div>
      )}

      {creating && (
        <CreateRequestModal
          projectId={projectId}
          users={eligibleUsers}
          pending={pending}
          onClose={() => setCreating(false)}
          onSubmit={(input) => run(
            () => createVaultRequest(projectId, input),
            'Το αίτημα και το συνδεδεμένο task δημιουργήθηκαν.',
            () => setCreating(false),
          )}
        />
      )}
      {action?.kind === 'submit' && (
        <SubmitRequestModal
          request={action.request}
          pending={pending}
          onClose={() => setAction(null)}
          onSubmit={(input) => run(
            () => submitVaultRequest(projectId, action.request.id, input),
            'Η τιμή κρυπτογραφήθηκε και στάλθηκε για έλεγχο.',
            () => setAction(null),
          )}
        />
      )}
      {action?.kind === 'reject' && (
        <RejectRequestModal
          request={action.request}
          pending={pending}
          onClose={() => setAction(null)}
          onSubmit={(body) => run(
            () => rejectVaultRequest(projectId, action.request.id, body),
            'Η απάντηση στάλθηκε και το αίτημα επέστρεψε στον αποδέκτη.',
            () => setAction(null),
          )}
        />
      )}
      {action?.kind === 'confirm' && (
        <Modal
          title="Επιβεβαίωση λειτουργίας"
          description={action.request.label}
          onClose={pending ? () => {} : () => setAction(null)}
          size="sm"
        >
          <div className="space-y-4">
            <p className="text-[length:var(--fs-14)] leading-6 text-fluent-neutral-70">
              Επιβεβαίωσε μόνο αφού ανοίξεις το μυστικό με OTP και ελέγξεις ότι λειτουργεί. Με την επιβεβαίωση καταγράφεται η δική σου έγκριση και το συνδεδεμένο task ολοκληρώνεται.
            </p>
            <div className="flex justify-end gap-2">
              <Button disabled={pending} onClick={() => setAction(null)}>Πίσω</Button>
              <Button
                variant="primary"
                disabled={pending}
                onClick={() => run(
                  () => confirmVaultRequest(projectId, action.request.id),
                  'Η διμερής επιβεβαίωση ολοκληρώθηκε και το task έκλεισε.',
                  () => setAction(null),
                )}
              >
                {pending ? 'Επιβεβαίωση…' : 'Το δοκίμασα και λειτουργεί'}
              </Button>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}

function CreateRequestModal({
  projectId,
  users,
  pending,
  onClose,
  onSubmit,
}: {
  projectId: string;
  users: VaultEligibleUser[];
  pending: boolean;
  onClose: () => void;
  onSubmit: (input: { providerId: string; label: string; category: VaultCategory; environment: VaultEnvironment; description: string }) => void;
}) {
  const [providerId, setProviderId] = useState(users[0]?.id ?? '');
  const [label, setLabel] = useState('');
  const [category, setCategory] = useState<VaultCategory>('api_key');
  const [environment, setEnvironment] = useState<VaultEnvironment>('production');
  const [description, setDescription] = useState('');

  return (
    <Modal title="Νέο αίτημα Vault" description="Θα δημιουργηθεί task με αιτών εσένα και υπεύθυνο υλοποίησης τον αποδέκτη." onClose={pending ? () => {} : onClose}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); onSubmit({ providerId, label, category, environment, description }); }}>
        <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">
          Αποδέκτης
          <select autoFocus required className={`${inputClass} mt-1.5`} value={providerId} onChange={(event) => setProviderId(event.target.value)}>
            {users.map((user) => <option key={user.id} value={user.id}>{user.name} · {user.email}</option>)}
          </select>
        </label>
        <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">
          Τίτλος μυστικού
          <input required maxLength={120} className={`${inputClass} mt-1.5`} value={label} onChange={(event) => setLabel(event.target.value)} placeholder="π.χ. ERP production API key" />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">Τύπος
            <select className={`${inputClass} mt-1.5`} value={category} onChange={(event) => setCategory(event.target.value as VaultCategory)}>
              {Object.entries(CATEGORY_LABELS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </label>
          <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">Περιβάλλον
            <select className={`${inputClass} mt-1.5`} value={environment} onChange={(event) => setEnvironment(event.target.value as VaultEnvironment)}>
              {Object.entries(ENVIRONMENT_LABELS).map(([key, text]) => <option key={key} value={key}>{text}</option>)}
            </select>
          </label>
        </div>
        <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">Περιγραφή και οδηγίες
          <textarea required rows={4} maxLength={4000} className={`${inputClass} mt-1.5 resize-y`} value={description} onChange={(event) => setDescription(event.target.value)} placeholder="Τι χρειάζεσαι, πού θα χρησιμοποιηθεί και πώς θα ελεγχθεί;" />
        </label>
        <p className="text-[length:var(--fs-12)] text-fluent-neutral-60">Μην γράψεις εδώ το μυστικό. Η τιμή συμπληρώνεται μόνο στο ασφαλές πεδίο υποβολής.</p>
        <div className="flex justify-end gap-2 border-t border-black/5 pt-4">
          <Button type="button" disabled={pending} onClick={onClose}>Ακύρωση</Button>
          <Button type="submit" variant="primary" disabled={pending || !providerId}>{pending ? 'Δημιουργία…' : 'Δημιουργία αιτήματος & task'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function SubmitRequestModal({
  request,
  pending,
  onClose,
  onSubmit,
}: {
  request: VaultRequestView;
  pending: boolean;
  onClose: () => void;
  onSubmit: (input: { value: string; note?: string }) => void;
}) {
  const [value, setValue] = useState('');
  const [note, setNote] = useState('');
  return (
    <Modal title={request.status === 'changes_requested' ? 'Νέα υποβολή μυστικού' : 'Υποβολή μυστικού'} description={request.label} onClose={pending ? () => {} : onClose}>
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); onSubmit({ value, note }); }}>
        <p className="rounded-lg bg-fluent-blue-50 px-3 py-2 text-[length:var(--fs-12)] leading-5 text-fluent-neutral-70">
          Η τιμή κρυπτογραφείται με AES‑256‑GCM. Ανήκει στο δικό σου Vault και κοινοποιείται αυτόματα μόνο στον αιτούντα. Με την υποβολή επιβεβαιώνεις ότι τη συμπλήρωσες.
        </p>
        <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">Μυστική τιμή
          <textarea autoFocus required rows={5} maxLength={32768} autoComplete="off" spellCheck={false} className={`${inputClass} mt-1.5 resize-y font-mono text-[length:var(--fs-12)]`} value={value} onChange={(event) => setValue(event.target.value)} placeholder="Επικόλλησε το κλειδί ή το connection string" />
        </label>
        <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">Σημείωση προς τον αιτούντα (προαιρετικό)
          <textarea rows={3} maxLength={4000} className={`${inputClass} mt-1.5 resize-y`} value={note} onChange={(event) => setNote(event.target.value)} placeholder="π.χ. ισχύει για το production περιβάλλον" />
        </label>
        <div className="flex justify-end gap-2 border-t border-black/5 pt-4">
          <Button type="button" disabled={pending} onClick={onClose}>Ακύρωση</Button>
          <Button type="submit" variant="primary" disabled={pending}>{pending ? 'Κρυπτογράφηση…' : 'Κρυπτογράφηση & υποβολή'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function RejectRequestModal({
  request,
  pending,
  onClose,
  onSubmit,
}: {
  request: VaultRequestView;
  pending: boolean;
  onClose: () => void;
  onSubmit: (message: string) => void;
}) {
  const [body, setBody] = useState('');
  return (
    <Modal title="Απάντηση και νέα αίτηση" description={request.label} onClose={pending ? () => {} : onClose} size="sm">
      <form className="space-y-4" onSubmit={(event) => { event.preventDefault(); onSubmit(body); }}>
        <p className="text-[length:var(--fs-14)] leading-6 text-fluent-neutral-70">Περιέγραψε γιατί δεν λειτουργεί ή τι πρέπει να αλλάξει. Το αίτημα επιστρέφει στον αποδέκτη και απαιτείται νέα υποβολή και νέα διμερής επιβεβαίωση.</p>
        <label className="block text-[length:var(--fs-14)] font-medium text-fluent-neutral-80">Απάντηση
          <textarea autoFocus required minLength={2} rows={4} maxLength={4000} className={`${inputClass} mt-1.5 resize-y`} value={body} onChange={(event) => setBody(event.target.value)} placeholder="π.χ. Το κλειδί επιστρέφει 401. Στείλε νέο με δικαιώματα ανάγνωσης." />
        </label>
        <div className="flex justify-end gap-2 border-t border-black/5 pt-4">
          <Button type="button" disabled={pending} onClick={onClose}>Ακύρωση</Button>
          <Button type="submit" variant="primary" disabled={pending}>{pending ? 'Αποστολή…' : 'Αποστολή & νέα αίτηση'}</Button>
        </div>
      </form>
    </Modal>
  );
}

function formatDate(value: Date) {
  return value.toLocaleString('el-GR', { day: '2-digit', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });
}
