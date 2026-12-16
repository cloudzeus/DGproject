'use client';
import { useMemo, useState } from 'react';
import Link from 'next/link';
import { KpiTile } from '@/components/reports/kpi-tile';
import { ChartCard } from '@/components/reports/chart-card';
import { HBarList } from '@/components/reports/static-charts';
import type { HoursReport } from '@/lib/reports/hours';

const DATE_FMT = new Intl.DateTimeFormat('el-GR', { day: '2-digit', month: '2-digit', year: 'numeric' });

export function HoursTab({ data }: { data: HoursReport }) {
  const [projectId, setProjectId] = useState<string>('all');

  const entries = useMemo(
    () => (projectId === 'all' ? data.entries : data.entries.filter((e) => e.projectId === projectId)),
    [data.entries, projectId],
  );
  const shownHours = Math.round(entries.reduce((sum, e) => sum + e.hours, 0) * 10) / 10;

  return (
    <div className="space-y-5">
      <div className="grid grid-cols-2 md:grid-cols-4 gap-4">
        <KpiTile label="Χρεώσιμες ώρες" value={data.totalHours} unit="h" subtitle="στην περίοδο" />
        <KpiTile label="Καταχωρίσεις" value={data.entries.length} subtitle="εργασίες με ώρες" />
        <KpiTile label="Έργα" value={data.byProject.length} subtitle="με ώρες στην περίοδο" />
        <KpiTile label="Από tickets" value={data.ticketHours} unit="h" subtitle={`${data.totalHours === 0 ? 0 : Math.round((data.ticketHours / data.totalHours) * 100)}% των ωρών`} />
      </div>

      <ChartCard
        title="Ώρες ανά έργο"
        subtitle="Χρεώσιμες ώρες εργασιών που ολοκληρώθηκαν στην περίοδο"
        empty={data.byProject.length === 0}
        table={{
          headers: ['Έργο', 'Ώρες', 'Καταχωρίσεις'],
          rows: data.byProject.map((p) => [p.projectName, p.hours, p.entries]),
        }}
      >
        <HBarList items={data.byProject.map((p) => ({ label: p.projectName, value: p.hours, color: p.projectColor }))} maxItems={10} />
      </ChartCard>

      <div className="bg-white rounded-xl border border-black/5 shadow-fluent-2">
        <div className="flex items-center justify-between gap-3 flex-wrap px-4 py-3 border-b border-black/5">
          <div>
            <h3 className="text-sm font-semibold text-fluent-neutral-90">Αναλυτικές καταχωρίσεις</h3>
            <p className="text-[11px] text-fluent-neutral-50 mt-0.5">
              {entries.length} εγγραφές · <span className="font-semibold text-fluent-neutral-80 tabular-nums">{shownHours}h</span>
            </p>
          </div>
          <label className="text-xs text-fluent-neutral-70">
            Έργο{' '}
            <select
              value={projectId}
              onChange={(event) => setProjectId(event.target.value)}
              className="ml-1 h-9 rounded-md border border-fluent-neutral-20 bg-white px-2 text-sm focus:border-fluent-blue-500 focus:outline-none focus:ring-2 focus:ring-fluent-blue-100"
            >
              <option value="all">Όλα τα έργα</option>
              {data.byProject.map((p) => (
                <option key={p.projectId} value={p.projectId}>{p.projectName} — {p.hours}h</option>
              ))}
            </select>
          </label>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-sm min-w-[860px]">
            <thead>
              <tr className="text-left text-[11px] font-semibold uppercase tracking-wider text-fluent-neutral-60 border-b border-black/5 bg-fluent-neutral-4/40">
                <th className="px-4 py-2.5 whitespace-nowrap">Ολοκληρώθηκε</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Έργο</th>
                <th className="px-4 py-2.5">Εργασία</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Ticket</th>
                <th className="px-4 py-2.5 whitespace-nowrap">Ολοκλήρωσε</th>
                <th className="px-4 py-2.5 whitespace-nowrap text-right">Ώρες</th>
              </tr>
            </thead>
            <tbody>
              {entries.map((e) => (
                <tr key={e.taskId} className="border-b border-black/[0.03] last:border-0 hover:bg-fluent-blue-50/30">
                  <td className="px-4 py-3 tabular-nums whitespace-nowrap text-fluent-neutral-70">{DATE_FMT.format(new Date(e.completedAt))}</td>
                  <td className="px-4 py-3">
                    <Link href={`/projects/${e.projectId}`} className="inline-flex items-center gap-2 group max-w-[220px]">
                      <span className="h-2.5 w-2.5 rounded-full shrink-0" style={{ background: e.projectColor }} />
                      <span className="truncate group-hover:text-fluent-blue-600">{e.projectName}</span>
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-fluent-neutral-90">{e.title}</td>
                  <td className="px-4 py-3 whitespace-nowrap">
                    {e.ticketCode
                      ? <span className="text-[11px] font-mono text-fluent-neutral-70">{e.ticketCode}</span>
                      : <span className="text-fluent-neutral-40">—</span>}
                  </td>
                  <td className="px-4 py-3 whitespace-nowrap text-fluent-neutral-70">{e.completedBy}</td>
                  <td className="px-4 py-3 tabular-nums font-semibold text-right whitespace-nowrap">{e.hours}h</td>
                </tr>
              ))}
              {entries.length === 0 && (
                <tr>
                  <td colSpan={6} className="px-4 py-16 text-center text-sm text-fluent-neutral-50">
                    Καμία χρεώσιμη ώρα στην περίοδο. Οι ώρες καταχωρούνται στον διάλογο ολοκλήρωσης της εργασίας.
                  </td>
                </tr>
              )}
            </tbody>
            {entries.length > 0 && (
              <tfoot>
                <tr className="bg-fluent-neutral-4/40 font-semibold">
                  <td colSpan={5} className="px-4 py-2.5 text-right text-xs uppercase tracking-wider text-fluent-neutral-60">Σύνολο</td>
                  <td className="px-4 py-2.5 tabular-nums text-right whitespace-nowrap">{shownHours}h</td>
                </tr>
              </tfoot>
            )}
          </table>
        </div>
      </div>
    </div>
  );
}
