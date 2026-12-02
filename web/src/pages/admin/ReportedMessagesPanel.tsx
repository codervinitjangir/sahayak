import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { MessageSquareWarning } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Modal } from '../../components/ui/Modal';
import { ApiError, apiClient } from '../../services/api';

// ADR-058 amendment. An owner or partner reported a chat message. Staff read
// the whole thread and close the report as dismissed or action taken (audited).

export interface ChatLine { id: string; sender: 'owner' | 'partner'; body: string; created_at: string }
export interface ReportedMessage {
  id: string;
  job_id: string;
  sender: 'owner' | 'partner';
  body: string;
  created_at: string;
  reason?: string | null;
  reported_at: string;
  reviewed_at?: string | null;
  outcome?: 'dismissed' | 'action_taken' | null;
  thread: ChatLine[];
}

export const REPORT_REASON_LABEL: Record<string, string> = {
  abusive: 'Abusive or rude',
  harassment: 'Harassment',
  asked_off_app_payment: 'Asked to pay outside the app',
  spam: 'Spam',
  other: 'Something else',
};

export const reportsService = {
  async list(open: boolean): Promise<{ items: ReportedMessage[]; total: number }> {
    const res = await apiClient<{ items: ReportedMessage[]; total: number }>(`/admin/message-reports?open=${open}`, { method: 'GET' });
    return res.data;
  },
  async review(id: string, outcome: 'dismissed' | 'action_taken', note: string): Promise<ReportedMessage> {
    const res = await apiClient<ReportedMessage>(`/admin/message-reports/${id}/review`, {
      method: 'POST',
      body: JSON.stringify({ outcome, note }),
    });
    return res.data;
  },
};

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
const time = (iso: string) => new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });

export const ReportedMessagesPanel: React.FC = () => {
  const qc = useQueryClient();
  const [open, setOpen] = useState(true);
  const [reviewing, setReviewing] = useState<ReportedMessage | null>(null);
  const list = useQuery({ queryKey: ['admin', 'message-reports', open], queryFn: () => reportsService.list(open) });
  const review = useMutation({
    mutationFn: ({ id, outcome, note }: { id: string; outcome: 'dismissed' | 'action_taken'; note: string }) =>
      reportsService.review(id, outcome, note),
    onSuccess: () => {
      setReviewing(null);
      void qc.invalidateQueries({ queryKey: ['admin', 'message-reports'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'alerts'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
    },
  });

  return (
    <section aria-label="Reported chat messages" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-[#1B1712]">Reported chat messages</h2>
        <div role="tablist" aria-label="Filter reports" className="inline-flex gap-1 rounded-[12px] border border-[#F0EADB] bg-white p-1">
          {[{ v: true, l: 'Open' }, { v: false, l: 'All' }].map((o) => (
            <button key={o.l} role="tab" aria-selected={open === o.v} onClick={() => setOpen(o.v)}
              className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors ${open === o.v ? 'bg-[#111111] text-white' : 'text-[#5B5346] hover:text-[#1B1712] hover:bg-[#FAF7F0]'}`}>
              {o.l}
            </button>
          ))}
        </div>
      </div>
      {list.isError ? (
        <ErrorState message={errText(list.error)} onRetry={() => list.refetch()} />
      ) : list.isLoading ? (
        <p className="text-sm text-slate-500">Loading reports…</p>
      ) : (list.data?.items.length ?? 0) === 0 ? (
        <EmptyState icon={MessageSquareWarning} title={open ? 'No open reports' : 'No reports yet'}
          description="Owners and partners report a message by long-pressing it in the chat." />
      ) : (
        <ul className="divide-y divide-[#F0EADB] rounded-[14px] border border-[#F0EADB] bg-white">
          {list.data!.items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="text-xs font-bold uppercase tracking-wider text-[#B45309]">
                  {REPORT_REASON_LABEL[r.reason ?? 'other'] ?? r.reason} · from the {r.sender === 'owner' ? 'partner about the owner' : 'owner about the partner'}
                </div>
                <p className="mt-1 text-sm text-[#1B1712] break-words">“{r.body}”</p>
                <div className="text-xs text-slate-500">
                  Job {r.job_id.slice(0, 8)} · reported {time(r.reported_at)}
                  {r.outcome ? ` · ${r.outcome === 'dismissed' ? 'Dismissed' : 'Action taken'}` : ''}
                </div>
              </div>
              {!r.reviewed_at && (
                <Button size="sm" onClick={() => { review.reset(); setReviewing(r); }} aria-label={`Review report on job ${r.job_id.slice(0, 8)}`}>
                  Review
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}
      {reviewing && (
        <ReviewDialog report={reviewing} busy={review.isPending} error={review.isError ? errText(review.error) : null}
          onClose={() => setReviewing(null)}
          onConfirm={(outcome, note) => review.mutate({ id: reviewing.id, outcome, note })} />
      )}
    </section>
  );
};

const ReviewDialog: React.FC<{
  report: ReportedMessage;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (outcome: 'dismissed' | 'action_taken', note: string) => void;
}> = ({ report, busy, error, onClose, onConfirm }) => {
  const [note, setNote] = useState('');
  const ok = note.trim().length >= 3;
  return (
    <Modal isOpen onClose={onClose} title="Review reported message" description="The whole chat is shown so you can judge it in context." maxWidth="md">
      <ol className="max-h-72 space-y-2 overflow-y-auto rounded-[10px] border border-[#F0EADB] p-3" aria-label="Chat thread">
        {report.thread.map((m) => (
          <li key={m.id} className={`rounded-[10px] px-3 py-2 text-sm ${m.id === report.id ? 'bg-amber-50 ring-2 ring-[#B45309]' : 'bg-slate-50'}`}>
            <span className="font-semibold">{m.sender === 'owner' ? 'Owner' : 'Partner'}</span>
            <span className="text-xs text-slate-500"> · {time(m.created_at)}</span>
            {m.id === report.id && <span className="ml-1 text-xs font-bold text-[#B45309]">Reported</span>}
            <div className="break-words">{m.body}</div>
          </li>
        ))}
      </ol>
      <label htmlFor="report-note" className="mt-3 block text-xs font-bold uppercase tracking-wider text-slate-500">What you did (audited)</label>
      <textarea id="report-note" value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={500}
        className="mt-1 w-full rounded-[10px] border border-[#F0EADB] p-2 text-sm" />
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex flex-wrap justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Back</Button>
        <Button variant="secondary" disabled={!ok || busy} onClick={() => onConfirm('dismissed', note.trim())}>Dismiss</Button>
        <Button disabled={!ok || busy} isLoading={busy} onClick={() => onConfirm('action_taken', note.trim())}>Action taken</Button>
      </div>
    </Modal>
  );
};
