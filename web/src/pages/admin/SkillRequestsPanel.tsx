import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles } from 'lucide-react';
import { Button } from '../../components/ui/Button';
import { EmptyState } from '../../components/ui/EmptyState';
import { ErrorState } from '../../components/ui/ErrorState';
import { Modal } from '../../components/ui/Modal';
import { ApiError } from '../../services/api';
import { adminService } from '../../services/admin.service';
import {
  AdminServiceRequest,
  CODE_RE,
  codeFromName,
  ServiceRequestDecision,
  ServiceRequestStatus,
  serviceRequestsService,
} from '../../services/serviceRequests.service';

// ADR-059. A partner asked for a skill the catalogue lacks. Approving creates a
// service (or maps to an existing one) and links the partner; only then do
// owners see it. Rejecting sends the reason to the partner.

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
const CATEGORIES = [
  { code: 'mechanical', label: 'Mechanical' },
  { code: 'towing', label: 'Towing' },
  { code: 'washing', label: 'Car wash' },
];
const STATUS_LABEL: Record<ServiceRequestStatus, string> = { pending: 'Waiting', approved: 'Approved', rejected: 'Rejected' };
const inputCls = 'mt-1 w-full min-h-[44px] rounded-[10px] border border-[#F0EADB] px-3 text-sm';
const labelCls = 'mt-3 block text-xs font-bold uppercase tracking-wider text-slate-500';

export const SkillRequestsPanel: React.FC = () => {
  const qc = useQueryClient();
  const [status, setStatus] = useState<ServiceRequestStatus>('pending');
  const [deciding, setDeciding] = useState<AdminServiceRequest | null>(null);
  const list = useQuery({ queryKey: ['admin', 'service-requests', status], queryFn: () => serviceRequestsService.list(status) });
  const decide = useMutation({
    mutationFn: ({ id, body }: { id: string; body: ServiceRequestDecision }) => serviceRequestsService.decide(id, body),
    onSuccess: () => {
      setDeciding(null);
      void qc.invalidateQueries({ queryKey: ['admin', 'service-requests'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'catalogue'] });
      void qc.invalidateQueries({ queryKey: ['admin', 'audit'] });
      void qc.invalidateQueries({ queryKey: ['services'] });
    },
  });

  return (
    <section aria-label="Partner skill requests" className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-base font-bold text-[#1B1712]">Skill requests from partners</h2>
        <div role="tablist" aria-label="Filter skill requests" className="inline-flex gap-1 rounded-[12px] border border-[#F0EADB] bg-white p-1">
          {(['pending', 'approved', 'rejected'] as ServiceRequestStatus[]).map((s) => (
            <button
              key={s}
              role="tab"
              aria-selected={status === s}
              onClick={() => setStatus(s)}
              className={`rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-colors ${status === s ? 'bg-[#111111] text-white' : 'text-[#5B5346] hover:text-[#1B1712] hover:bg-[#FAF7F0]'}`}
            >
              {STATUS_LABEL[s]}
            </button>
          ))}
        </div>
      </div>

      {list.isError ? (
        <ErrorState message={errText(list.error)} onRetry={() => list.refetch()} />
      ) : list.isLoading ? (
        <p className="text-sm text-slate-500">Loading requests…</p>
      ) : (list.data?.items.length ?? 0) === 0 ? (
        <EmptyState icon={Sparkles} title={status === 'pending' ? 'Nothing to review' : `No ${STATUS_LABEL[status].toLowerCase()} requests`}
          description="Partners ask for skills from Services in the partner app." />
      ) : (
        <ul className="divide-y divide-[#F0EADB] rounded-[14px] border border-[#F0EADB] bg-white">
          {list.data!.items.map((r) => (
            <li key={r.id} className="flex flex-wrap items-start justify-between gap-3 px-4 py-3">
              <div className="min-w-0">
                <div className="font-semibold text-[#1B1712]">{r.name}</div>
                <div className="text-xs text-slate-500">
                  {r.partner_name} · {r.partner_phone} · {new Date(r.created_at).toLocaleDateString('en-IN')}
                </div>
                {r.note && <p className="mt-1 text-sm text-[#5B5346]">{r.note}</p>}
                {r.status !== 'pending' && (
                  <p className="mt-1 text-xs text-[#5B5346]">
                    {r.status === 'approved' ? `Approved as ${r.service_code}` : 'Rejected'}
                    {r.decision_note ? `: ${r.decision_note}` : ''}
                  </p>
                )}
              </div>
              {r.status === 'pending' && (
                <Button size="sm" onClick={() => { decide.reset(); setDeciding(r); }} aria-label={`Review ${r.name}`}>
                  Review
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {deciding && (
        <DecisionDialog
          request={deciding}
          busy={decide.isPending}
          error={decide.isError ? errText(decide.error) : null}
          onClose={() => setDeciding(null)}
          onConfirm={(body) => decide.mutate({ id: deciding.id, body })}
        />
      )}
    </section>
  );
};

type Mode = 'new' | 'existing' | 'reject';

const DecisionDialog: React.FC<{
  request: AdminServiceRequest;
  busy: boolean;
  error: string | null;
  onClose: () => void;
  onConfirm: (body: ServiceRequestDecision) => void;
}> = ({ request, busy, error, onClose, onConfirm }) => {
  const [mode, setMode] = useState<Mode>('new');
  const [name, setName] = useState(request.name);
  const [code, setCode] = useState(codeFromName(request.name));
  const [category, setCategory] = useState('mechanical');
  const [price, setPrice] = useState('');
  const [bookingOnly, setBookingOnly] = useState(false);
  const [existing, setExisting] = useState('');
  const [reason, setReason] = useState('');
  const catalogue = useQuery({ queryKey: ['admin', 'catalogue'], queryFn: () => adminService.listCatalogue(), enabled: mode === 'existing' });

  const priceOk = /^\d+(\.\d{1,2})?$/.test(price) && Number(price) > 0 && Number(price) <= 50000;
  const reasonOk = reason.trim().length >= 3;
  const ok =
    reasonOk &&
    (mode === 'reject' ||
      (mode === 'existing' && !!existing) ||
      (mode === 'new' && name.trim().length >= 3 && CODE_RE.test(code) && priceOk));

  const submit = () => {
    const r = reason.trim();
    if (mode === 'reject') onConfirm({ approve: false, reason: r });
    else if (mode === 'existing') onConfirm({ approve: true, reason: r, existing_code: existing });
    else onConfirm({ approve: true, reason: r, code, name: name.trim(), category_code: category, base_price: price, booking_only: bookingOnly });
  };

  return (
    <Modal isOpen onClose={onClose} title={`Review "${request.name}"`}
      description={`From ${request.partner_name}. Owners see a new service as soon as you approve it.`} maxWidth="md">
      <div role="radiogroup" aria-label="Decision" className="flex flex-wrap gap-2">
        {([['new', 'Approve as a new service'], ['existing', 'Approve onto an existing one'], ['reject', 'Reject']] as [Mode, string][]).map(([m, label]) => (
          <label key={m} className={`flex min-h-[44px] cursor-pointer items-center gap-2 rounded-full border px-3 text-sm font-semibold ${mode === m ? 'border-[#1B1712] bg-[#1B1712] text-white' : 'border-[#F0EADB]'}`}>
            <input type="radio" name="mode" className="sr-only" checked={mode === m} onChange={() => setMode(m)} />
            {label}
          </label>
        ))}
      </div>

      {mode === 'new' && (
        <>
          <label htmlFor="sr-name" className={labelCls}>Name owners will see</label>
          <input id="sr-name" value={name} maxLength={60} onChange={(e) => { setName(e.target.value); setCode(codeFromName(e.target.value)); }} className={inputCls} />
          <label htmlFor="sr-code" className={labelCls}>Code (fixed once created)</label>
          <input id="sr-code" value={code} maxLength={40} onChange={(e) => setCode(e.target.value.trim())} className={`${inputCls} font-mono`} />
          {!CODE_RE.test(code) && <p className="mt-1 text-xs text-red-700">Lowercase letters, digits and underscores, 3 to 40, starting with a letter.</p>}
          <label htmlFor="sr-cat" className={labelCls}>Category</label>
          <select id="sr-cat" value={category} onChange={(e) => setCategory(e.target.value)} className={inputCls}>
            {CATEGORIES.map((c) => <option key={c.code} value={c.code}>{c.label}</option>)}
          </select>
          <label htmlFor="sr-price" className={labelCls}>Base price (₹)</label>
          <input id="sr-price" inputMode="decimal" value={price} onChange={(e) => setPrice(e.target.value.trim())} className={`${inputCls} tnum`} />
          {price !== '' && !priceOk && <p className="mt-1 text-xs text-red-700">Enter an amount from 1 to 50000.</p>}
          <label className="mt-3 flex min-h-[44px] items-center gap-2 text-sm">
            <input type="checkbox" checked={bookingOnly} onChange={(e) => setBookingOnly(e.target.checked)} className="h-5 w-5" />
            Booking only (not an emergency, like car wash)
          </label>
        </>
      )}

      {mode === 'existing' && (
        <>
          <label htmlFor="sr-existing" className={labelCls}>Existing service</label>
          <select id="sr-existing" value={existing} onChange={(e) => setExisting(e.target.value)} className={inputCls}>
            <option value="">Choose…</option>
            {(catalogue.data ?? []).map((s) => <option key={s.code} value={s.code}>{s.name} ({s.code})</option>)}
          </select>
        </>
      )}

      <label htmlFor="sr-reason" className={labelCls}>
        {mode === 'reject' ? 'Reason (sent to the partner, and audited)' : 'Reason (audited)'}
      </label>
      <textarea id="sr-reason" value={reason} onChange={(e) => setReason(e.target.value)} rows={3} maxLength={500}
        className="mt-1 w-full rounded-[10px] border border-[#F0EADB] p-2 text-sm" />
      {error && <p role="alert" className="mt-2 text-sm text-red-700">{error}</p>}
      <div className="mt-4 flex justify-end gap-2">
        <Button variant="outline" onClick={onClose}>Back</Button>
        <Button disabled={!ok || busy} isLoading={busy} onClick={submit} variant={mode === 'reject' ? 'danger' : undefined}>
          {mode === 'reject' ? 'Reject' : 'Approve'}
        </Button>
      </div>
    </Modal>
  );
};
