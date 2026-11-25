import React, { useEffect, useRef, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Flag, MapPin, MessageCircle, Navigation, Send } from 'lucide-react';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';
import { ApiError } from '../services/api';
import {
  MESSAGE_MAX, OWNER_SHARE_INTERVAL_MS, REPORT_REASONS, directionsUrl, freshness, isActiveStatus,
  jobContactService, type JobMessage, type ReportReason,
} from '../services/jobContact.service';

// Web parity with the app (ADR-057, ADR-058): chat with the other side, the
// owner's live spot shared from the browser, and the partner's view of it.

const errText = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Try again.');
const time = (iso: string) => new Date(iso).toLocaleTimeString('en-IN', { hour: 'numeric', minute: '2-digit' });

export const JobChat: React.FC<{ jobId: string; status: string; otherSide: 'partner' | 'owner' }> = ({ jobId, status, otherSide }) => {
  const qc = useQueryClient();
  const [draft, setDraft] = useState('');
  const [reporting, setReporting] = useState<JobMessage | null>(null);
  const [reported, setReported] = useState<Set<string>>(new Set());
  const endRef = useRef<HTMLLIElement | null>(null);
  const active = isActiveStatus(status);
  const key = ['jobs', jobId, 'messages'];
  const thread = useQuery({
    queryKey: key,
    queryFn: () => jobContactService.listMessages(jobId),
    refetchInterval: active ? 5000 : false,
  });
  const send = useMutation({
    mutationFn: (body: string) => jobContactService.sendMessage(jobId, body),
    onSuccess: () => { setDraft(''); void qc.invalidateQueries({ queryKey: key }); },
  });
  const report = useMutation({
    mutationFn: ({ id, reason }: { id: string; reason: ReportReason }) => jobContactService.reportMessage(jobId, id, reason),
    onSuccess: (_d, v) => { setReported((s) => new Set(s).add(v.id)); setReporting(null); },
  });
  const items = thread.data?.items ?? [];
  useEffect(() => { endRef.current?.scrollIntoView?.({ block: 'nearest' }); }, [items.length]);

  if (thread.isError && (thread.error as ApiError)?.status === 404) return null;
  const body = draft.trim();

  return (
    <section aria-label={`Chat with the ${otherSide}`} className="rounded-card border border-slate-200 bg-white p-4 space-y-3">
      <h3 className="flex items-center gap-2 text-sm font-bold text-ink">
        <MessageCircle className="w-4 h-4" aria-hidden="true" /> Chat with the {otherSide}
      </h3>
      {thread.isLoading ? (
        <p className="text-sm text-slate-500">Loading messages…</p>
      ) : thread.isError ? (
        <p role="alert" className="text-sm text-red-700">{errText(thread.error)}</p>
      ) : items.length === 0 ? (
        <p className="text-sm text-slate-500">No messages yet. Use chat for directions or to say you are close. Your phone number stays private.</p>
      ) : (
        <ol className="max-h-72 space-y-2 overflow-y-auto" aria-live="polite">
          {items.map((m) => (
            <li key={m.id} className={`flex ${m.mine ? 'justify-end' : 'justify-start'}`}>
              <div className={`max-w-[80%] rounded-[12px] px-3 py-2 text-sm ${m.mine ? 'bg-[#111111] text-white' : 'bg-slate-100 text-ink'}`}>
                <div className="break-words whitespace-pre-wrap">{m.body}</div>
                <div className={`mt-1 flex items-center gap-2 text-xs ${m.mine ? 'text-white/70' : 'text-slate-500'}`}>
                  <span>{m.mine ? 'You' : otherSide === 'partner' ? 'Partner' : 'Owner'} · {time(m.created_at)}</span>
                  {!m.mine && (reported.has(m.id) ? (
                    <span className="font-semibold">· Reported</span>
                  ) : (
                    <button type="button" onClick={() => { report.reset(); setReporting(m); }}
                      className="inline-flex min-h-[32px] items-center gap-1 font-semibold underline" aria-label="Report this message">
                      <Flag className="w-3 h-3" aria-hidden="true" /> Report
                    </button>
                  ))}
                </div>
              </div>
            </li>
          ))}
          <li ref={endRef} aria-hidden="true" />
        </ol>
      )}
      {thread.data?.can_send ? (
        <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (body) send.mutate(body); }}>
          <label htmlFor={`chat-${jobId}`} className="sr-only">Message</label>
          <input id={`chat-${jobId}`} value={draft} onChange={(e) => setDraft(e.target.value)} maxLength={MESSAGE_MAX}
            placeholder="Type a message" className="min-h-[44px] flex-1 rounded-control border border-slate-300 px-3 text-sm" />
          <Button type="submit" disabled={!body || send.isPending} isLoading={send.isPending} aria-label="Send message">
            <Send className="w-4 h-4" aria-hidden="true" />
          </Button>
        </form>
      ) : !thread.isLoading && !thread.isError ? (
        <p className="text-xs text-slate-500">Chat is read-only once the job has ended.</p>
      ) : null}
      {send.isError && <p role="alert" className="text-sm text-red-700">{errText(send.error)}</p>}
      {reporting && (
        <Modal isOpen onClose={() => setReporting(null)} title="Report this message" description="Sahayak staff read the chat and act on it. The other side is not told who reported." maxWidth="sm">
          <p className="rounded-[10px] bg-slate-50 p-3 text-sm break-words">“{reporting.body}”</p>
          <div className="mt-3 grid gap-2">
            {REPORT_REASONS.map((r) => (
              <Button key={r.reason} variant="outline" disabled={report.isPending}
                onClick={() => report.mutate({ id: reporting.id, reason: r.reason })}>
                {r.label}
              </Button>
            ))}
          </div>
          {report.isError && <p role="alert" className="mt-2 text-sm text-red-700">{errText(report.error)}</p>}
        </Modal>
      )}
    </section>
  );
};

/** Owner: share the browser's position with the assigned partner every 15 s, on request. */
export const ShareMyLocation: React.FC<{ jobId: string; status: string }> = ({ jobId, status }) => {
  const [on, setOn] = useState(false);
  const [state, setState] = useState<'idle' | 'sharing' | 'denied' | 'error'>('idle');
  const active = isActiveStatus(status);
  useEffect(() => {
    if (!on || !active || !('geolocation' in navigator)) return;
    let last = 0;
    const id = navigator.geolocation.watchPosition(
      (p) => {
        const now = Date.now();
        if (now - last < OWNER_SHARE_INTERVAL_MS) return;
        last = now;
        jobContactService.shareOwnerLocation(jobId, p.coords.latitude, p.coords.longitude, p.coords.accuracy)
          .then(() => setState('sharing')).catch(() => setState('error'));
      },
      (err) => setState(err.code === err.PERMISSION_DENIED ? 'denied' : 'error'),
      { enableHighAccuracy: true, maximumAge: 10000 },
    );
    return () => navigator.geolocation.clearWatch(id);
  }, [on, active, jobId]);
  if (!active || !('geolocation' in navigator)) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-control border border-slate-200 bg-white p-3 text-sm">
      <MapPin className="w-4 h-4 text-ink" aria-hidden="true" />
      <span className="flex-1 min-w-[12rem]" aria-live="polite">
        {state === 'denied' ? 'Location is blocked for this site. Allow it in your browser to share your spot.'
          : state === 'error' ? 'Could not share your location. We will keep trying.'
          : on && state === 'sharing' ? 'Your partner can see where you are, while this page is open.'
          : on ? 'Finding your location…'
          : 'Moved from the pickup pin? Let your partner see where you are.'}
      </span>
      <Button size="sm" variant={on ? 'outline' : 'primary'} onClick={() => { setOn((v) => !v); setState('idle'); }}>
        {on ? 'Stop sharing' : 'Share my live location'}
      </Button>
    </div>
  );
};

/** Partner: the owner's live spot, if they are sharing it. */
export const OwnerLiveSpot: React.FC<{ jobId: string; status: string }> = ({ jobId, status }) => {
  const active = isActiveStatus(status);
  const loc = useQuery({
    queryKey: ['jobs', jobId, 'owner-location'],
    queryFn: () => jobContactService.getOwnerLocation(jobId),
    enabled: active,
    refetchInterval: active ? OWNER_SHARE_INTERVAL_MS : false,
  });
  const d = loc.data;
  if (!active || !d?.sharing || d.lat == null || d.lng == null) return null;
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-control border border-slate-200 bg-white p-3 text-sm" aria-label="Owner's live location">
      <span className="relative flex h-3 w-3" aria-hidden="true">
        <span className="animate-ping absolute inline-flex h-full w-full rounded-full bg-slate-400 opacity-75" />
        <span className="relative inline-flex rounded-full h-3 w-3 bg-[#111111]" />
      </span>
      <span className="flex-1 min-w-[12rem]">
        The owner is sharing their live spot{freshness(d.updated_at) ? ` · ${freshness(d.updated_at)}` : ''}
        {typeof d.accuracy_m === 'number' ? ` · about ${Math.round(d.accuracy_m)} m` : ''}
      </span>
      <a href={directionsUrl(d.lat, d.lng)} target="_blank" rel="noopener noreferrer"
        className="inline-flex min-h-[44px] items-center gap-1 rounded-full bg-[#111111] px-4 font-semibold text-white">
        <Navigation className="w-4 h-4" aria-hidden="true" /> Directions
      </a>
    </div>
  );
};
