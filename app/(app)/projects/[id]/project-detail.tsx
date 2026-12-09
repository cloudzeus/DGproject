'use client';

import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { useEffect, useRef, useState } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import {
  ArrowLeft20Regular, Share20Regular, MoreHorizontal20Regular,
  Board20Regular, List20Regular, Calendar20Regular, DataBarVertical20Regular,
  ArrowDownload20Regular, Open20Regular, CheckmarkCircle20Filled,
  DocumentMultiple20Regular, Mail20Regular,
  ChatBubblesQuestion20Regular,
  CalendarLtr20Regular,
  Money20Regular,
  History20Regular,
  DocumentSearch20Regular,
  LockClosed20Regular,
} from '@fluentui/react-icons';
import { ReportModal } from './report-modal';
import { AvatarStack } from '@/components/ui/avatar';
import { Badge } from '@/components/ui/badge';
import { formatDate, statusLabel } from '@/lib/utils';
import { ListView, BoardView, TimelineView, ReportsView, computeStats, type TaskRow } from './task-views';
import type { TaskAssigneeOption } from './task-form';
import type { ProjectMemberOption } from './task-questions-panel';
import { ProjectAttachments, type ProjectAttachmentInfo } from './project-attachments';
import { ProjectFiles, type ProjectFileItem } from './project-files';
import { ProjectQuestionsTab } from './project-questions-tab';
import { CustomerQuestionsSection, type CustomerQuestionRow } from './customer-questions-section';
import { ProjectMeetingsTab, type ProjectMeeting } from './project-meetings-tab';
import { EmailTagBadge } from './email-tag-badge';
import {
  ProjectCostingTab,
  type CatalogPickerItem,
  type CostLine,
} from './project-costing-tab';
import { ProjectEmailsTab, type ProjectEmail } from './project-emails-tab';
import { ProjectHistoryTab, type HistoryEntry } from './project-history-tab';
import { ProposalTab, type ProposalAnalysisView } from './proposal-tab';
import { ProjectVaultTab, type VaultEligibleUser } from './project-vault-tab';
import type { VaultAuditEntry, VaultSecretMetadata } from '@/lib/vault-types';
import type { VaultRequestView } from '@/lib/vault-request-types';
import { ProjectContractTab, type ProjectContractView, type ContractCheckView } from './project-contract-tab';

type AvatarUser = { name: string; avatarUrl?: string };

type ProjectDetailProps = {
  project: {
    id: string;
    name: string;
    description: string | null;
    color: string;
    status: 'active' | 'planning' | 'on_hold' | 'completed' | 'archived';
    dueDate: Date | null;
    projectCode: string | null;
    customerEmail: string | null;
    /** Έχει το έργο πελάτη-εταιρία; Ελέγχει τον διακόπτη ορατότητας εργασιών. */
    hasCustomer: boolean;
    members: AvatarUser[];
    tasks: TaskRow[];
  };
  projectMembers: TaskAssigneeOption[];
  questionMembers: ProjectMemberOption[];
  customerQuestions: CustomerQuestionRow[];
  projectCustomers: { id: string; name: string | null; email: string }[];
  currentUserId: string;
  isPrivileged: boolean;
  isCustomer?: boolean;
  canEdit: boolean;
  projectAttachments: ProjectAttachmentInfo[];
  aggregatedFiles: ProjectFileItem[];
  meetings: ProjectMeeting[];
  regressionCount: number;
  costLines: CostLine[];
  proposalAnalysis: ProposalAnalysisView | null;
  proposalTeam: { id: string; name: string; email: string }[];
  contract: ProjectContractView | null;
  contractTasks: Array<{ id: string; title: string; status: string; check: ContractCheckView | null }>;
  canUploadContract: boolean;
  catalogProducts: CatalogPickerItem[];
  catalogServices: CatalogPickerItem[];
  emails: ProjectEmail[];
  historyEntries: HistoryEntry[];
  vaultSecrets: VaultSecretMetadata[];
  vaultAuditEntries: VaultAuditEntry[];
  vaultRequests: VaultRequestView[];
  currentUserEmail: string;
  vaultShareRecipients: VaultEligibleUser[];
};

type Tab = 'board' | 'list' | 'timeline' | 'files' | 'questions' | 'meetings' | 'costing' | 'proposal' | 'contract' | 'reports' | 'emails' | 'history' | 'vault';

function MenuItem({
  icon,
  onClick,
  children,
}: {
  icon: React.ReactNode;
  onClick: () => void;
  children: React.ReactNode;
}) {
  return (
    <button
      type="button"
      role="menuitem"
      onClick={onClick}
      className="w-full flex items-start gap-2 px-3 py-2 text-left text-fluent-neutral-90 hover:bg-fluent-neutral-6 transition-colors"
    >
      <span className="shrink-0 text-fluent-neutral-70 mt-0.5">{icon}</span>
      <span className="flex-1 min-w-0">{children}</span>
    </button>
  );
}

// Tabs shown to everyone; costing is filtered out below for non-privileged users.
const TABS: { id: Tab; label: string; Icon: typeof Board20Regular; privilegedOnly?: boolean; editorsOnly?: boolean; hideForCustomer?: boolean }[] = [
  { id: 'board', label: 'Board', Icon: Board20Regular },
  { id: 'list', label: 'Λίστα', Icon: List20Regular },
  { id: 'timeline', label: 'Χρονοδιάγραμμα', Icon: Calendar20Regular, hideForCustomer: true },
  { id: 'files', label: 'Αρχεία', Icon: DocumentMultiple20Regular },
  { id: 'questions', label: 'Ερωτήσεις', Icon: ChatBubblesQuestion20Regular },
  { id: 'meetings', label: 'Συναντήσεις', Icon: CalendarLtr20Regular, hideForCustomer: true },
  { id: 'emails', label: 'Email', Icon: Mail20Regular, hideForCustomer: true },
  { id: 'history', label: 'Ιστορικό', Icon: History20Regular, hideForCustomer: true },
  { id: 'costing', label: 'Κοστολόγηση', Icon: Money20Regular, privilegedOnly: true },
  { id: 'proposal', label: 'Πρόταση', Icon: DocumentSearch20Regular, privilegedOnly: true },
  { id: 'contract', label: 'Σύμβαση', Icon: DocumentSearch20Regular, editorsOnly: true, hideForCustomer: true },
  { id: 'vault', label: 'Vault', Icon: LockClosed20Regular },
  { id: 'reports', label: 'Αναφορές', Icon: DataBarVertical20Regular, hideForCustomer: true },
];

export function ProjectDetail({
  project,
  projectMembers,
  questionMembers,
  customerQuestions,
  projectCustomers,
  currentUserId,
  isPrivileged,
  isCustomer = false,
  canEdit,
  projectAttachments,
  aggregatedFiles,
  meetings,
  regressionCount,
  costLines,
  proposalAnalysis,
  proposalTeam,
  contract,
  contractTasks,
  canUploadContract,
  catalogProducts,
  catalogServices,
  emails,
  historyEntries,
  vaultSecrets,
  vaultAuditEntries,
  vaultRequests,
  currentUserEmail,
  vaultShareRecipients,
}: ProjectDetailProps) {
  const router = useRouter();
  const searchParams = useSearchParams();
  const requestedTab = searchParams.get('tab');
  const canShowTab = (candidate: string | null): candidate is Tab => TABS.some(
    (item) => item.id === candidate
      && (!item.privilegedOnly || isPrivileged)
      && (!item.editorsOnly || canUploadContract)
      && !(isCustomer && item.hideForCustomer),
  );
  const [tab, setTab] = useState<Tab>(() => canShowTab(requestedTab) ? requestedTab : 'board');
  const [shareCopied, setShareCopied] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [reportOpen, setReportOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const stats = computeStats(project.tasks);
  const statusVariant = ({ active: 'green', planning: 'blue', on_hold: 'orange', completed: 'neutral', archived: 'neutral' } as const)[project.status];

  useEffect(() => {
    setTab(canShowTab(requestedTab) ? requestedTab : 'board');
  }, [requestedTab, isPrivileged, isCustomer, canUploadContract]);

  function selectTab(next: Tab) {
    setTab(next);
    const params = new URLSearchParams(searchParams.toString());
    params.set('tab', next);
    if (next !== 'vault') params.delete('request');
    router.replace(`/projects/${project.id}?${params.toString()}`, { scroll: false });
  }

  useEffect(() => {
    if (!menuOpen) return;
    function onDocClick(e: MouseEvent) {
      if (!menuRef.current?.contains(e.target as Node)) setMenuOpen(false);
    }
    function onKey(e: KeyboardEvent) {
      if (e.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', onDocClick);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDocClick);
      document.removeEventListener('keydown', onKey);
    };
  }, [menuOpen]);

  async function handleShare() {
    const url = `${window.location.origin}/projects/${project.id}`;
    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({ title: project.name, url });
        return;
      }
    } catch {
      // user cancelled share sheet, fall through to clipboard
    }
    try {
      await navigator.clipboard.writeText(url);
      setShareCopied(true);
      setTimeout(() => setShareCopied(false), 2200);
    } catch {
      window.prompt('Αντιγράψτε τον σύνδεσμο:', url);
    }
  }

  function handleExportExcel() {
    setMenuOpen(false);
    window.location.href = `/api/projects/${project.id}/export`;
  }

  function handleOpenInNewTab() {
    setMenuOpen(false);
    window.open(`/projects/${project.id}`, '_blank');
  }

  return (
    <div>
      <motion.div
        initial={{ opacity: 0 }}
        animate={{ opacity: 1 }}
        transition={{ duration: 0.3 }}
        className="relative"
        style={{ background: `linear-gradient(135deg, ${project.color} 0%, ${project.color}cc 100%)` }}
      >
        <div className="absolute inset-0 bg-mesh opacity-40" />
        <div className="relative max-w-[1600px] mx-auto px-6 lg:px-8 pt-6 pb-8">
          <Link href="/projects" className="inline-flex items-center gap-1.5 text-sm text-white/80 hover:text-white mb-5">
            <ArrowLeft20Regular className="h-4 w-4" /> Πίσω στα έργα
          </Link>
          <div className="flex items-start justify-between gap-4">
            <div className="flex items-start gap-4 min-w-0">
              <div className="h-16 w-16 rounded-xl bg-white shadow-fluent-8 flex items-center justify-center text-2xl font-bold shrink-0" style={{ color: project.color }}>
                {project.name[0]}
              </div>
              <div className="min-w-0">
                <div className="flex items-center gap-2 mb-2">
                  <Badge variant={statusVariant}>{statusLabel(project.status)}</Badge>
                  {project.dueDate && (
                    <span className="text-white/80 text-xs">Λήξη {formatDate(project.dueDate, { month: 'long', day: 'numeric', year: 'numeric' })}</span>
                  )}
                </div>
                <h1 className="font-display text-3xl font-semibold text-white tracking-tight">{project.name}</h1>
                <p className="text-white/80 text-sm mt-1 max-w-2xl">{project.description}</p>
                {project.projectCode && !isCustomer && (
                  <div className="mt-3">
                    <EmailTagBadge
                      projectId={project.id}
                      projectCode={project.projectCode}
                      recipients={questionMembers.map((m) => ({
                        id: m.id,
                        name: m.name,
                        email: m.email,
                        avatarUrl: m.avatarUrl,
                      }))}
                      defaultRecipient={project.customerEmail}
                    />
                  </div>
                )}
              </div>
            </div>
            <div className="flex items-center gap-2 shrink-0 relative" ref={menuRef}>
              <button
                type="button"
                onClick={() => selectTab('vault')}
                className="h-9 px-4 rounded-md bg-white text-fluent-neutral-90 hover:bg-white/90 flex items-center gap-1.5 text-sm font-semibold transition-colors"
                aria-label="Άνοιγμα Vault"
              >
                <LockClosed20Regular className="h-4 w-4" /> Vault
              </button>
              <button
                type="button"
                onClick={handleShare}
                className="h-9 px-4 rounded-md bg-white/20 backdrop-blur text-white hover:bg-white/30 flex items-center gap-1.5 text-sm font-semibold transition-colors"
                aria-label="Κοινοποίηση"
              >
                {shareCopied ? (
                  <>
                    <CheckmarkCircle20Filled className="h-4 w-4" /> Αντιγράφηκε!
                  </>
                ) : (
                  <>
                    <Share20Regular className="h-4 w-4" /> Κοινοποίηση
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setMenuOpen((v) => !v)}
                aria-haspopup="menu"
                aria-expanded={menuOpen}
                className="h-9 w-9 rounded-md bg-white/20 backdrop-blur text-white hover:bg-white/30 flex items-center justify-center"
              >
                <MoreHorizontal20Regular />
              </button>
              <AnimatePresence>
                {menuOpen && (
                  <motion.div
                    role="menu"
                    initial={{ opacity: 0, y: -4, scale: 0.98 }}
                    animate={{ opacity: 1, y: 0, scale: 1 }}
                    exit={{ opacity: 0, y: -4, scale: 0.98 }}
                    transition={{ duration: 0.12 }}
                    className="absolute right-0 top-full mt-2 w-64 rounded-lg bg-white shadow-fluent-16 border border-black/5 py-1 text-sm z-20 overflow-hidden"
                  >
                    {canEdit && (
                      <MenuItem
                        icon={<Mail20Regular />}
                        onClick={() => {
                          setMenuOpen(false);
                          setReportOpen(true);
                        }}
                      >
                        <div>
                          <div className="font-medium">AI αναφορά πελάτη</div>
                          <div className="text-[11px] text-fluent-neutral-60">
                            Πλήρης πορεία, γραφήματα και συνεισφορά ομάδας
                          </div>
                        </div>
                      </MenuItem>
                    )}
                    <MenuItem icon={<ArrowDownload20Regular />} onClick={handleExportExcel}>
                      <div>
                        <div className="font-medium">Λήψη αναφοράς Excel</div>
                        <div className="text-[11px] text-fluent-neutral-60">
                          Πλήρη στοιχεία έργου, εργασιών και μελών
                        </div>
                      </div>
                    </MenuItem>
                    <MenuItem icon={<Share20Regular />} onClick={() => { setMenuOpen(false); handleShare(); }}>
                      Αντιγραφή συνδέσμου
                    </MenuItem>
                    <MenuItem icon={<Open20Regular />} onClick={handleOpenInNewTab}>
                      Άνοιγμα σε νέα καρτέλα
                    </MenuItem>
                  </motion.div>
                )}
              </AnimatePresence>
            </div>
          </div>

          <div className="flex items-center gap-8 mt-6 text-white">
            <div>
              <div className="text-xs uppercase tracking-wider text-white/70">Πρόοδος</div>
              <div className="text-2xl font-semibold font-display">{stats.completionPct}%</div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wider text-white/70">Εργασίες</div>
              <div className="text-2xl font-semibold font-display tabular-nums">{stats.done}/{stats.total}</div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wider text-white/70">Εκτιμ. ώρες</div>
              <div className="text-2xl font-semibold font-display tabular-nums">{stats.totalHours}h</div>
              <div className="text-[11px] text-white/70 mt-0.5">απομένουν {stats.remainingHours}h</div>
            </div>
            <div>
              <div className="text-xs uppercase tracking-wider text-white/70">Ομάδα</div>
              <AvatarStack users={project.members} max={4} size="sm" />
            </div>
          </div>
        </div>
      </motion.div>

      <div className="bg-white border-b border-black/5 px-6 lg:px-8">
        <div className="max-w-[1600px] mx-auto flex gap-1 overflow-x-auto" aria-label="Ενότητες έργου">
          {TABS.filter((t) => (!t.privilegedOnly || isPrivileged) && (!t.editorsOnly || canUploadContract) && !(isCustomer && t.hideForCustomer)).map((t) => {
            const active = tab === t.id;
            const questionsCount =
              project.tasks.reduce((sum, task) => sum + task.questions.length, 0) + customerQuestions.length;
            const count =
              t.id === 'files'
                ? aggregatedFiles.length
                : t.id === 'questions'
                ? questionsCount
                : t.id === 'meetings'
                ? meetings.length
                : t.id === 'costing'
                ? costLines.length
                : t.id === 'proposal'
                ? proposalAnalysis?.items.length ?? null
                : t.id === 'emails'
                ? emails.length
                : t.id === 'history'
                ? historyEntries.length
                : t.id === 'vault'
                ? vaultSecrets.length
                : null;
            return (
              <button
                key={t.id}
                onClick={() => selectTab(t.id)}
                className={`flex shrink-0 items-center gap-2 whitespace-nowrap px-4 h-11 text-sm font-medium transition-colors border-b-2 -mb-px ${active ? 'text-fluent-blue-700 border-fluent-blue-500' : 'text-fluent-neutral-70 border-transparent hover:text-fluent-neutral-90'}`}
              >
                <t.Icon className="h-4 w-4" /> {t.label}
                {count !== null && count > 0 && (
                  <span
                    className={`inline-flex items-center justify-center min-w-[18px] h-[18px] px-1.5 rounded-full text-[10px] tabular-nums font-semibold ${
                      active ? 'bg-fluent-blue-600 text-white' : 'bg-fluent-neutral-8 text-fluent-neutral-70'
                    }`}
                  >
                    {count}
                  </span>
                )}
              </button>
            );
          })}
        </div>
      </div>

      <div className="p-6 lg:p-8 max-w-[1600px] mx-auto">
        {tab === 'board' && <BoardView projectId={project.id} projectCode={project.projectCode} tasks={project.tasks} members={projectMembers} canEdit={canEdit} projectHasCustomer={project.hasCustomer} questionMembers={questionMembers} currentUserId={currentUserId} isPrivileged={isPrivileged} />}
        {tab === 'list' && <ListView projectId={project.id} projectCode={project.projectCode} tasks={project.tasks} members={projectMembers} canEdit={canEdit} projectHasCustomer={project.hasCustomer} questionMembers={questionMembers} currentUserId={currentUserId} isPrivileged={isPrivileged} />}
        {tab === 'timeline' && !isCustomer && <TimelineView projectId={project.id} projectName={project.name} projectColor={project.color} tasks={project.tasks} members={projectMembers} canEdit={canEdit} projectHasCustomer={project.hasCustomer} questionMembers={questionMembers} currentUserId={currentUserId} isPrivileged={isPrivileged} />}
        {tab === 'files' && (
          <div className="space-y-4">
            <ProjectAttachments
              projectId={project.id}
              projectHasCustomer={project.hasCustomer}
              attachments={projectAttachments}
              canEdit={canEdit}
            />
            <ProjectFiles files={aggregatedFiles} />
          </div>
        )}
        {tab === 'questions' && (
          <CustomerQuestionsSection
            projectId={project.id}
            questions={customerQuestions}
            customers={projectCustomers}
            tasks={project.tasks.map((t) => ({ id: t.id, title: t.title }))}
            currentUserId={currentUserId}
            isCustomer={isCustomer}
          />
        )}
        {tab === 'questions' && (
          <ProjectQuestionsTab
            projectId={project.id}
            taskGroups={project.tasks
              .filter((t) => t.questions.length > 0)
              .map((t) => ({
                taskId: t.id,
                taskTitle: t.title,
                taskStatus: t.status,
                questions: t.questions,
              }))}
            members={questionMembers}
            currentUserId={currentUserId}
            isPrivileged={isPrivileged}
          />
        )}
        {tab === 'meetings' && !isCustomer && (
          <ProjectMeetingsTab projectId={project.id} meetings={meetings} />
        )}
        {tab === 'costing' && isPrivileged && (
          <ProjectCostingTab
            projectId={project.id}
            costLines={costLines}
            products={catalogProducts}
            services={catalogServices}
          />
        )}
        {tab === 'proposal' && isPrivileged && (
          <ProposalTab
            projectId={project.id}
            analysis={proposalAnalysis}
            members={projectMembers}
            team={proposalTeam}
          />
        )}
        {tab === 'contract' && canUploadContract && (
          <ProjectContractTab
            projectId={project.id}
            contract={contract}
            tasks={contractTasks}
            canUpload={canUploadContract}
            canCheck={canUploadContract}
          />
        )}
        {tab === 'emails' && !isCustomer && (
          <ProjectEmailsTab
            projectId={project.id}
            projectCode={project.projectCode}
            emails={emails}
            openTasks={project.tasks
              .filter((t) => !['done', 'cancelled'].includes(t.status))
              .map((t) => ({ id: t.id, title: t.title, status: t.status }))}
          />
        )}
        {tab === 'vault' && (
          <ProjectVaultTab
            projectId={project.id}
            secrets={vaultSecrets}
            auditEntries={vaultAuditEntries}
            requests={vaultRequests}
            currentUserId={currentUserId}
            currentUserEmail={currentUserEmail}
            eligibleUsers={vaultShareRecipients}
            initialRequestId={searchParams.get('request')}
          />
        )}
        {tab === 'history' && !isCustomer && <ProjectHistoryTab entries={historyEntries} />}
        {tab === 'reports' && !isCustomer && (
          <ReportsView
            projectId={project.id}
            tasks={project.tasks}
            members={projectMembers}
            regressionCount={regressionCount}
          />
        )}
      </div>

      <AnimatePresence>
        {reportOpen && (
          <ReportModal
            projectId={project.id}
            projectName={project.name}
            onClose={() => setReportOpen(false)}
          />
        )}
      </AnimatePresence>
    </div>
  );
}
