'use client';

import { useState, useTransition } from 'react';
import { Dismiss20Regular } from '@fluentui/react-icons';
import { Button } from '@/components/ui/button';
import { SoftOneCompanyCombobox } from '@/components/admin/softone-company-combobox';
import { CompanyPicker, type CompanySelection } from '@/components/companies/company-picker';
import { Modal } from '@/components/ui/modal';

type Status = 'planning' | 'active' | 'on_hold' | 'completed' | 'archived';

const STATUS_OPTIONS: { value: Status; label: string }[] = [
  { value: 'planning', label: 'Σχεδιασμός' },
  { value: 'active', label: 'Ενεργό' },
  { value: 'on_hold', label: 'Σε αναμονή' },
  { value: 'completed', label: 'Ολοκληρωμένο' },
  { value: 'archived', label: 'Αρχειοθετημένο' },
];

const PRESET_COLORS = ['#0078D4', '#6264A7', '#107C41', '#C43E1C', '#7719AA', '#FF8C00', '#008272', '#B4009E'];

export type UserOption = { id: string; name: string; email: string };

type SoftOneSyncStatus = 'unsynced' | 'syncing' | 'synced' | 'conflict' | 'error';

export type ProjectFormInitial = {
  name: string;
  description: string | null;
  technologyStack?: string | null;
  color: string;
  status: Status;
  dueDate: Date | null;
  ownerId: string;
  memberIds: string[];
  // SoftOne / identity metadata — only present in edit mode.
  id?: string;
  projectCode?: string | null;
  softoneId?: number | null;
  softoneCompany?: number | null;
  softoneSyncStatus?: SoftOneSyncStatus;
  softoneSyncedAt?: Date | null;
  softoneSyncError?: string | null;
  // Ο πελάτης του έργου. Καθορίζει το PRJC.TRDR και ποιος βλέπει το έργο στο
  // portal πελατών. Δεν είχε UI πριν — το customerUserId μόνο διαβαζόταν.
  primaryCompany?: CompanySelection | null;
  isInternal?: boolean;
};

export type ProjectFormResult = { ok: boolean; error?: string };

type Props = {
  users: UserOption[];
  initial?: ProjectFormInitial;
  onSubmit: (fd: FormData) => Promise<ProjectFormResult | void> | void;
  onCancel: () => void;
  submitLabel: string;
};

function toDateInputValue(d: Date | null): string {
  if (!d) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
}

export function ProjectForm({ users, initial, onSubmit, onCancel, submitLabel }: Props) {
  const [color, setColor] = useState(initial?.color ?? PRESET_COLORS[0]);
  const [memberIds, setMemberIds] = useState<string[]>(initial?.memberIds ?? []);
  const [ownerId, setOwnerId] = useState<string>(initial?.ownerId ?? users[0]?.id ?? '');
  const [isInternal, setIsInternal] = useState(initial?.isInternal ?? false);
  const [pickedCompany, setPickedCompany] = useState<CompanySelection | null>(
    initial?.primaryCompany ?? null,
  );
  const [error, setError] = useState<string | null>(null);
  const [pending, startTransition] = useTransition();

  function toggleMember(id: string) {
    setMemberIds((prev) => (prev.includes(id) ? prev.filter((x) => x !== id) : [...prev, id]));
  }

  function handleSubmit(formData: FormData) {
    setError(null);
    startTransition(async () => {
      const res = await onSubmit(formData);
      if (res && !res.ok && res.error) setError(res.error);
    });
  }

  return (
    <form action={handleSubmit} className="space-y-5">
      <div>
        <label className="block text-xs font-medium text-fluent-neutral-70 mb-1">Όνομα έργου</label>
        <input
          name="name"
          defaultValue={initial?.name ?? ''}
          required
          minLength={2}
          autoFocus
          className="w-full h-10 px-3 rounded-md border border-fluent-neutral-20 text-sm focus:border-fluent-blue-500 focus:outline-none"
        />
      </div>

      <div>
        <label className="block text-xs font-medium text-fluent-neutral-70 mb-1" htmlFor="project-description">Σύντομη περιγραφή έργου</label>
        <textarea
          id="project-description"
          name="description"
          aria-describedby="project-description-help"
          defaultValue={initial?.description ?? ''}
          rows={3}
          className="w-full px-3 py-2 rounded-md border border-fluent-neutral-20 text-sm focus:border-fluent-blue-500 focus:outline-none"
        />
        <p id="project-description-help" className="mt-1 text-xs text-fluent-neutral-70">
          Σε 2–3 προτάσεις, γράψτε τι κάνει το έργο, ποιον εξυπηρετεί και τι καλύπτει. Το AI χρησιμοποιεί την περιγραφή στις προτάσεις για tickets και tasks.
        </p>
      </div>

      <div>
        <label className="block text-xs font-medium text-fluent-neutral-70 mb-1">Τεχνολογικό stack</label>
        <textarea
          name="technologyStack"
          defaultValue={initial?.technologyStack ?? ''}
          rows={3}
          maxLength={8000}
          placeholder="π.χ. WooCommerce/WordPress, PHP, Soft1 Web Services, SMTP plugin…"
          className="w-full px-3 py-2 rounded-md border border-fluent-neutral-20 text-sm focus:border-fluent-blue-500 focus:outline-none"
        />
        <p className="mt-1 text-[11px] text-fluent-neutral-60">
          Χρησιμοποιείται ως τεκμηριωμένο context στις AI προτάσεις tickets. Καταχωρήστε μόνο τεχνολογίες και integrations που υπάρχουν πραγματικά στο έργο.
        </p>
      </div>

      <div className="grid grid-cols-2 gap-3">
        <div>
          <label className="block text-xs font-medium text-fluent-neutral-70 mb-1">Κατάσταση</label>
          <select
            name="status"
            defaultValue={initial?.status ?? 'planning'}
            className="w-full h-10 px-3 rounded-md border border-fluent-neutral-20 text-sm focus:border-fluent-blue-500 focus:outline-none bg-white"
          >
            {STATUS_OPTIONS.map((s) => (
              <option key={s.value} value={s.value}>{s.label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="block text-xs font-medium text-fluent-neutral-70 mb-1">Ημερομηνία λήξης</label>
          <input
            type="date"
            name="dueDate"
            defaultValue={toDateInputValue(initial?.dueDate ?? null)}
            className="w-full h-10 px-3 rounded-md border border-fluent-neutral-20 text-sm focus:border-fluent-blue-500 focus:outline-none"
          />
        </div>
      </div>

      <div>
        <label className="block text-xs font-medium text-fluent-neutral-70 mb-1.5">Χρώμα</label>
        <div className="flex items-center gap-2 flex-wrap">
          {PRESET_COLORS.map((c) => (
            <button
              key={c}
              type="button"
              onClick={() => setColor(c)}
              className={`h-8 w-8 rounded-full ring-2 transition-all ${color === c ? 'ring-fluent-neutral-90 scale-110' : 'ring-white'}`}
              style={{ background: c }}
              aria-label={c}
            />
          ))}
          <input
            type="color"
            value={color}
            onChange={(e) => setColor(e.target.value)}
            className="h-8 w-10 rounded-md border border-fluent-neutral-20 cursor-pointer"
            aria-label="Επιλογή χρώματος"
          />
        </div>
        <input type="hidden" name="color" value={color} />
      </div>

      <div>
        <label className="block text-xs font-medium text-fluent-neutral-70 mb-1">Ιδιοκτήτης</label>
        <select
          name="ownerId"
          value={ownerId}
          onChange={(e) => setOwnerId(e.target.value)}
          className="w-full h-10 px-3 rounded-md border border-fluent-neutral-20 text-sm focus:border-fluent-blue-500 focus:outline-none bg-white"
        >
          {users.map((u) => (
            <option key={u.id} value={u.id}>{u.name || u.email}</option>
          ))}
        </select>
      </div>

      <div className="rounded-lg border border-fluent-neutral-20 p-3 space-y-2.5">
        <label className="flex items-start gap-2.5 cursor-pointer">
          <input
            type="checkbox"
            name="isInternal"
            checked={isInternal}
            onChange={(e) => setIsInternal(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            <span className="block text-sm font-medium text-fluent-neutral-90">Εσωτερικό έργο</span>
            <span className="block text-[11px] text-fluent-neutral-60">
              Δική μας δουλειά, χωρίς πελάτη. Δεν εμφανίζεται σε κανένα portal.
            </span>
          </span>
        </label>

        {!isInternal && (
          <div>
            <label className="block text-xs font-medium text-fluent-neutral-70 mb-1">
              Πελάτης (εταιρία)
            </label>
            <CompanyPicker
              name="primaryCompanyId"
              initial={initial?.primaryCompany ?? null}
              onSelect={setPickedCompany}
            />
            <p className="mt-1 text-[10px] text-fluent-neutral-60">
              Καθορίζει το <code className="font-mono">PRJC.TRDR</code> στο SoftOne και ποιος βλέπει
              το έργο στο portal πελατών. Διαχείριση στο{' '}
              <code className="font-mono">/admin/companies</code>.
            </p>
            {!pickedCompany && (
              <p className="mt-1 text-[10px] text-fluent-accent-orange">
                Χωρίς πελάτη το έργο δεν φαίνεται σε κανένα portal. Αν είναι δική μας δουλειά,
                τσέκαρε «Εσωτερικό έργο».
              </p>
            )}
          </div>
        )}
      </div>

      <div>
        <label className="block text-xs font-medium text-fluent-neutral-70 mb-1.5">Μέλη</label>
        <div className="flex flex-wrap gap-1.5 max-h-40 overflow-y-auto p-2 rounded-md border border-fluent-neutral-20">
          {users.map((u) => {
            const active = memberIds.includes(u.id);
            const isOwner = u.id === ownerId;
            return (
              <button
                type="button"
                key={u.id}
                onClick={() => { if (!isOwner) toggleMember(u.id); }}
                className={`text-xs px-2.5 py-1 rounded-full border transition-all inline-flex items-center gap-1 ${
                  isOwner
                    ? 'bg-fluent-blue-50 text-fluent-blue-700 border-fluent-blue-200 cursor-default'
                    : active
                    ? 'bg-fluent-blue-600 text-white border-transparent'
                    : 'border-fluent-neutral-20 text-fluent-neutral-80 hover:bg-fluent-neutral-4'
                }`}
                title={isOwner ? 'Ιδιοκτήτης (αυτόματα μέλος)' : undefined}
              >
                {active && !isOwner && <Dismiss20Regular className="h-3 w-3" />}
                {u.name || u.email}
                {isOwner && <span className="text-[9px] uppercase">owner</span>}
              </button>
            );
          })}
        </div>
        {memberIds.map((id) => (
          <input key={id} type="hidden" name="memberIds" value={id} />
        ))}
      </div>

      {/* ─── SoftOne linkage (edit mode only) ─── */}
      <div className="rounded-lg border border-fluent-neutral-20 bg-fluent-neutral-2/50 p-3 space-y-3">
        <div className="text-xs font-medium text-fluent-neutral-70">SoftOne</div>

        {initial?.id && (
          <div className="grid grid-cols-1 md:grid-cols-2 gap-2 text-xs">
            <div className="rounded bg-white border border-fluent-neutral-10 px-2.5 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-fluent-neutral-60">Project id</div>
              <div className="font-mono text-fluent-neutral-90 break-all">{initial.id}</div>
            </div>
            <div className="rounded bg-white border border-fluent-neutral-10 px-2.5 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-fluent-neutral-60">Project code</div>
              <div className="font-mono text-fluent-neutral-90">{initial.projectCode ?? '— (will be generated on first sync)'}</div>
            </div>
            <div className="rounded bg-white border border-fluent-neutral-10 px-2.5 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-fluent-neutral-60">SoftOne PRJC id</div>
              <div className="font-mono text-fluent-neutral-90">{initial.softoneId ?? '— (not synced yet)'}</div>
            </div>
            <div className="rounded bg-white border border-fluent-neutral-10 px-2.5 py-1.5">
              <div className="text-[10px] uppercase tracking-wide text-fluent-neutral-60">Sync status</div>
              <SyncBadge
                status={initial.softoneSyncStatus ?? 'unsynced'}
                syncedAt={initial.softoneSyncedAt ?? null}
                error={initial.softoneSyncError ?? null}
              />
            </div>
          </div>
        )}

        <div>
          <label className="block text-xs font-medium text-fluent-neutral-70 mb-1">
            Εταιρεία SoftOne (target για το PRJC insert)
          </label>
          <SoftOneCompanyCombobox
            source="company"
            fieldNamePrefix="softoneCompany"
            initial={
              initial?.softoneCompany
                ? { id: initial.softoneCompany, name: '', afm: null, code: '' }
                : null
            }
          />
          <p className="mt-1 text-[10px] text-fluent-neutral-60">
            Όταν συγχρονιστεί στο SoftOne, το PRJC θα δημιουργηθεί κάτω από αυτή τη εταιρεία.
          </p>
        </div>
      </div>

      {error && <div className="bg-red-50 border border-red-200 text-red-700 px-3 py-2 rounded-md text-sm">{error}</div>}

      <div className="flex justify-end gap-2 pt-2">
        <Button type="button" variant="secondary" size="md" onClick={onCancel} disabled={pending}>Ακύρωση</Button>
        <Button type="submit" variant="primary" size="md" disabled={pending}>
          {pending ? 'Αποθήκευση…' : submitLabel}
        </Button>
      </div>
    </form>
  );
}

function SyncBadge({
  status,
  syncedAt,
  error,
}: {
  status: SoftOneSyncStatus;
  syncedAt: Date | null;
  error: string | null;
}) {
  const styles: Record<SoftOneSyncStatus, string> = {
    unsynced: 'bg-gray-100 text-gray-700',
    syncing: 'bg-blue-100 text-blue-700',
    synced: 'bg-green-100 text-green-700',
    conflict: 'bg-amber-100 text-amber-800',
    error: 'bg-red-100 text-red-700',
  };
  const labels: Record<SoftOneSyncStatus, string> = {
    unsynced: 'Δεν έχει συγχρονιστεί',
    syncing: 'Συγχρονίζεται…',
    synced: syncedAt ? `Synced ${new Date(syncedAt).toLocaleDateString('el-GR')}` : 'Synced',
    conflict: 'Conflict',
    error: 'Σφάλμα',
  };
  return (
    <div>
      <span className={`inline-block rounded px-2 py-0.5 text-[11px] ${styles[status]}`}>
        {labels[status]}
      </span>
      {status === 'error' && error && (
        <div className="mt-1 text-[10px] text-red-600 break-words">{error.slice(0, 200)}</div>
      )}
    </div>
  );
}

export function ProjectModal({
  title,
  onClose,
  children,
}: {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}) {
  return (
    <Modal title={title} onClose={onClose}>
      {children}
    </Modal>
  );
}
