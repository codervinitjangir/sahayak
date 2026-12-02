import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, Camera, CheckCircle2, QrCode, ShieldAlert, ShieldCheck, XCircle } from 'lucide-react';
import { Button } from './ui/Button';
import { ApiError } from '../services/api';
import { fleetService, shrinkPhoto, type JobProof, type ProofAttempt, type ProofCode, type ProofState } from '../services/fleet.service';
import { safeguardsService } from '../services/safeguards.service';

// Sahayak Proof (ADR-063): one photo, two phones, no fake repair.

const STAGE = { before: 'Before', after: 'After' } as const;

export function useProof(jobId: string | undefined, active = true) {
  return useQuery({
    queryKey: ['proof', jobId],
    queryFn: () => fleetService.proof(jobId!),
    enabled: Boolean(jobId),
    refetchInterval: active ? 5000 : false,
    retry: false,
  });
}

export const ProofBadge: React.FC<{ state: ProofState }> = ({ state }) => {
  const map = {
    proven: { text: 'Proven', cls: 'bg-emerald-50 text-emerald-800 border-emerald-300', Icon: ShieldCheck },
    not_proven: { text: 'Not proven', cls: 'bg-red-50 text-red-800 border-red-300', Icon: ShieldAlert },
    needs_review: { text: 'Check photo', cls: 'bg-amber-50 text-amber-900 border-amber-300', Icon: AlertTriangle },
    waiting: { text: 'Waiting for photos', cls: 'bg-slate-50 text-slate-700 border-slate-300', Icon: Camera },
  } as const;
  if (state === 'not_required') return null;
  const { text, cls, Icon } = map[state];
  return (
    <span className={`inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-bold ${cls}`}>
      <Icon className="h-3.5 w-3.5" aria-hidden /> {text}
    </span>
  );
};

/** The two steps, each with its tick. */
export const ProofSteps: React.FC<{ proof: JobProof }> = ({ proof }) => (
  <ul className="flex gap-4 text-sm font-semibold" aria-label="Proof steps">
    {(['before', 'after'] as const).map((s) => {
      const done = proof.next_stage === null ? !proof.override_at && proof.state !== 'not_proven' : s === 'before' && proof.next_stage === 'after';
      return (
        <li key={s} className={`flex items-center gap-1.5 ${done ? 'text-emerald-800' : 'text-ink-muted'}`}>
          {done ? <CheckCircle2 className="h-4 w-4" aria-hidden /> : <Camera className="h-4 w-4" aria-hidden />}
          {STAGE[s]} photo{done ? ' done' : ''}
        </li>
      );
    })}
  </ul>
);

/** Rider: the live code the mechanic must photograph. Renders nothing on an ordinary job. */
export const RiderProof: React.FC<{ jobId: string }> = ({ jobId }) => {
  const q = useProof(jobId);
  const proof = q.data;
  const open = Boolean(proof?.required && proof.can_send_now);
  const stage = proof?.next_stage;
  const [code, setCode] = useState<ProofCode | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    setCode(null);
    setError(false);
    if (!open) return;
    let alive = true;
    let timer: ReturnType<typeof setTimeout>;
    const next = async () => {
      let wait = 5;
      try {
        const c = await fleetService.proofCode(jobId);
        if (!alive) return;
        setCode(c);
        setError(false);
        wait = c.refresh_in;
      } catch {
        if (!alive) return;
        // An old code must not stay on screen: the mechanic's photo would be refused.
        setCode(null);
        setError(true);
      }
      timer = setTimeout(() => void next(), wait * 1000);
    };
    void next();
    return () => {
      alive = false;
      clearTimeout(timer);
    };
  }, [jobId, open, stage]);

  if (!proof?.required) return null;
  if (proof.state === 'proven') {
    return <p className="flex items-center gap-2 font-semibold text-emerald-800"><ShieldCheck className="h-5 w-5" aria-hidden /> Both photos are done. You can put your phone away.</p>;
  }
  if (proof.override_at) return <p className="text-sm text-ink-soft">Your manager is continuing without photos.</p>;
  return (
    <section aria-label="Proof code" className="rounded-card border-2 border-brand-700 bg-white px-4 py-3 space-y-3">
      <p className="flex items-center gap-2 font-semibold text-ink"><QrCode className="h-5 w-5" aria-hidden /> Show this to the mechanic</p>
      <ProofSteps proof={proof} />
      {!open && (
        <p className="text-sm text-ink-soft">
          {stage === 'after' ? 'Give your start code first. The code for the after photo appears when work starts.'
            : stage === 'before' ? 'Your code appears here when the mechanic is on the way.'
              : 'Your manager is checking a photo.'}
        </p>
      )}
      {open && code && (
        <div className="text-center">
          <img src={code.qr} alt={`Live code for the ${code.stage} photo`} className="mx-auto w-full max-w-[320px] bg-white" style={{ imageRendering: 'pixelated' }} />
          <p className="mt-2 font-semibold text-ink">Hold your phone beside the scooter for the {STAGE[code.stage].toLowerCase()} photo.</p>
          <p className="text-sm text-ink-soft" lang="hi">फ़ोन को स्कूटर के पास रखें। मैकेनिक को फ़ोटो लेने दें।</p>
          <p className="text-sm text-ink-soft">It changes every 30 seconds. Never send a screenshot of it. Turn the brightness up.</p>
        </div>
      )}
      {open && !code && !error && <p className="text-sm text-ink-soft" role="status">Getting your code…</p>}
      {open && error && (
        <p role="alert" className="text-sm font-semibold text-red-700">
          No connection, so there is no code right now. Trying again. If it does not come back, call your manager: they can continue without photos.
        </p>
      )}
    </section>
  );
};

/** Mechanic: take the photo that the next step needs. Renders nothing on an ordinary job. */
export const PartnerProof: React.FC<{ jobId: string }> = ({ jobId }) => {
  const qc = useQueryClient();
  const q = useProof(jobId);
  const proof = q.data;
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [last, setLast] = useState<{ ok: boolean; text: string } | null>(null);

  if (!proof?.required) return null;
  const stage = proof.next_stage;

  const send = async (file: File | undefined) => {
    if (!file || !stage) return;
    setBusy(true);
    setLast(null);
    try {
      const res = await fleetService.sendPhoto(jobId, stage, await shrinkPhoto(file));
      const warned = res.attempt.warnings.length > 0;
      setLast({ ok: res.accepted, text: warned ? 'Photo received. The fleet manager will look at it.' : res.attempt.message });
      qc.setQueryData(['proof', jobId], res.proof);
    } catch (e) {
      setLast({ ok: false, text: e instanceof ApiError ? e.message : 'Could not send. Check your connection and take a new photo.' });
    } finally {
      setBusy(false);
      if (input.current) input.current.value = '';
      void qc.invalidateQueries({ queryKey: ['proof', jobId] });
    }
  };

  return (
    <div className="space-y-3">
      <p className="flex items-center gap-2 font-semibold text-ink"><Camera className="h-5 w-5" aria-hidden /> Fleet job{proof.fleet_name ? `: ${proof.fleet_name}` : ''}</p>
      {!proof.override_at && <ProofSteps proof={proof} />}
      {proof.override_at ? (
        <p className="text-sm text-ink-soft">The fleet manager is continuing without photos.</p>
      ) : proof.state === 'proven' ? (
        <p className="text-sm font-semibold text-emerald-800">Both photos are accepted. You can complete the job.</p>
      ) : !stage ? (
        <p className="text-sm text-[#92400E]">The fleet manager is checking a photo. You can complete the job after that.</p>
      ) : !proof.can_send_now ? (
        <p className="text-sm text-ink-soft">
          {stage === 'before' ? 'Tap "on the way" first. Then take the before photo at the scooter.' : 'Enter the start code first. Then take the after photo when the work is done.'}
        </p>
      ) : (
        <>
          <p className="text-sm text-ink-soft">
            {STAGE[stage]} photo: the scooter <strong>and</strong> the code on the rider's phone, in one picture. Send it at once.
          </p>
          <p className="text-sm text-ink-soft" lang="hi">एक ही फ़ोटो में स्कूटर और राइडर के फ़ोन का कोड दिखना चाहिए।</p>
          <input ref={input} type="file" accept="image/*" capture="environment" className="sr-only" aria-label={`${STAGE[stage]} photo`}
            onChange={(e) => void send(e.target.files?.[0])} />
          <Button className="w-full" isLoading={busy} disabled={busy} onClick={() => input.current?.click()}>
            Take {STAGE[stage].toLowerCase()} photo
          </Button>
        </>
      )}
      {last && (
        <p role={last.ok ? 'status' : 'alert'} className={`flex items-start gap-2 text-sm font-semibold ${last.ok ? 'text-emerald-800' : 'text-red-700'}`}>
          {last.ok ? <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden /> : <XCircle className="mt-0.5 h-4 w-4 shrink-0" aria-hidden />}
          {last.text}
        </p>
      )}
    </div>
  );
};

const AttemptRow: React.FC<{ jobId: string; a: ProofAttempt; onChanged: () => void }> = ({ jobId, a, onChanged }) => {
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const accepted = a.result === 'ACCEPTED';

  // A large preview in the row, so the manager can judge the photo without a new tab.
  useEffect(() => {
    if (!a.photo_id) return;
    let alive = true;
    safeguardsService.photoUrl(jobId, a.photo_id).then((u) => alive && setPreview(u)).catch(() => undefined);
    return () => { alive = false; };
  }, [jobId, a.photo_id]);

  const see = async () => {
    // Opened inside the click, so the browser does not block it as a pop-up.
    const tab = window.open('', '_blank');
    setError(null);
    try {
      const url = await safeguardsService.photoUrl(jobId, a.photo_id!);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else window.location.assign(url);
    } catch {
      tab?.close();
      setError('Could not open the photo. Photos are deleted 90 days after the job.');
    }
  };
  const answer = async (ok: boolean) => {
    setBusy(ok ? 'ok' : 'no');
    setError(null);
    try {
      await fleetService.review(jobId, a.id, ok);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save. Try again.');
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  return (
    <li className="py-3 space-y-2">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
        <span className="font-semibold">{STAGE[a.stage]}</span>
        <span className={`text-sm font-semibold ${accepted && a.review !== 'rejected' ? 'text-emerald-800' : 'text-red-700'}`}>
          {a.review === 'rejected' ? 'Rejected by manager' : accepted ? 'Accepted' : 'Refused'}
        </span>
        <time className="text-sm text-ink-muted tnum" dateTime={a.created_at}>{new Date(a.created_at).toLocaleTimeString('en-IN')}</time>
        {a.photo_id && <button type="button" onClick={() => void see()} className="min-h-[44px] text-sm font-semibold underline">See photo</button>}
      </div>
      {preview && (
        <button type="button" onClick={() => void see()} className="block overflow-hidden rounded-card border border-line"
          aria-label={`Open the ${STAGE[a.stage].toLowerCase()} photo full size`}>
          <img src={preview} alt={`${STAGE[a.stage]} proof photo`} loading="lazy"
            className="h-56 w-full max-w-sm object-cover sm:h-64" onError={() => setPreview(null)} />
        </button>
      )}
      {!accepted && <p className="text-sm text-ink-soft">{a.message}</p>}
      {a.warnings.map((w) => <p key={w} className="flex items-center gap-1.5 text-sm text-[#92400E]"><AlertTriangle className="h-4 w-4" aria-hidden /> {w}</p>)}
      {a.review === 'pending' && (
        <div className="flex gap-2">
          <Button size="sm" variant="outline" isLoading={busy === 'no'} disabled={busy !== null} onClick={() => void answer(false)}>Reject, take again</Button>
          <Button size="sm" isLoading={busy === 'ok'} disabled={busy !== null} onClick={() => void answer(true)}>Photo is fine</Button>
        </div>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    </li>
  );
};

/** Manager: every try, the warnings, and continuing without proof. */
export const ManagerProof: React.FC<{ proof: JobProof; live: boolean; onChanged: () => void }> = ({ proof, live, onChanged }) => {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!proof.required && proof.attempts.length === 0) return null;

  const skip = async () => {
    if (reason.trim().length < 5) return setError('Write why, in a few words.');
    setBusy(true);
    setError(null);
    try {
      await fleetService.override(proof.job_id, reason.trim());
      setAsking(false);
    } catch (e) {
      setError(e instanceof ApiError ? e.message : 'Could not save. Try again.');
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  return (
    <section aria-label="Proof" className="space-y-2">
      <div className="flex items-center gap-3">
        <h3 className="text-lg">Proof</h3>
        <ProofBadge state={proof.state} />
      </div>
      {proof.override_at && <p className="text-sm text-red-800">Continued without proof: “{proof.override_reason}”</p>}
      {proof.attempts.length === 0
        ? <p className="text-sm text-ink-soft">No photos yet.</p>
        : <ul className="divide-y divide-line">{proof.attempts.map((a) => <AttemptRow key={a.id} jobId={proof.job_id} a={a} onChanged={onChanged} />)}</ul>}
      {live && proof.required && !proof.override_at && proof.state !== 'proven' && (
        asking ? (
          <div className="space-y-2 rounded-card border border-line p-4">
            <label htmlFor="skip-reason" className="block text-sm font-semibold">Why continue without proof?</label>
            <input id="skip-reason" value={reason} maxLength={300} onChange={(e) => setReason(e.target.value)} placeholder="e.g. rider's phone is broken"
              className="w-full min-h-[48px] rounded-control border border-line px-3" />
            <p className="text-sm text-ink-soft">The record will say NOT PROVEN. This cannot be undone.</p>
            <div className="flex gap-2">
              <Button variant="ghost" onClick={() => setAsking(false)}>Back</Button>
              <Button variant="danger" isLoading={busy} onClick={() => void skip()}>Continue without proof</Button>
            </div>
          </div>
        ) : <button type="button" className="min-h-[44px] text-sm font-semibold underline" onClick={() => setAsking(true)}>Photos not possible? Continue without proof</button>
      )}
      {error && <p role="alert" className="text-sm font-semibold text-red-700">{error}</p>}
    </section>
  );
};

/** Staff (support): a read-only look at a fleet job's proof. Renders nothing on an ordinary job. */
export const StaffProof: React.FC<{ jobId: string }> = ({ jobId }) => {
  const q = useProof(jobId, false);
  const proof = q.data;
  const [error, setError] = useState<string | null>(null);
  if (!proof || (!proof.required && proof.attempts.length === 0)) return null;
  const open = async (photoId: string) => {
    const tab = window.open('', '_blank');
    setError(null);
    try {
      const url = await safeguardsService.photoUrl(jobId, photoId);
      if (tab) {
        tab.opener = null;
        tab.location.href = url;
      } else window.location.assign(url);
    } catch {
      tab?.close();
      setError('Could not open the photo. Photos are deleted 90 days after the job.');
    }
  };
  return (
    <section aria-label="Fleet proof" className="space-y-1.5">
      <div className="flex flex-wrap items-center gap-2">
        <h3 className="text-xs font-bold uppercase tracking-wide text-slate-500">Fleet proof{proof.fleet_name ? ` · ${proof.fleet_name}` : ''}</h3>
        <ProofBadge state={proof.state} />
      </div>
      {proof.override_at && <p className="text-red-800">Continued without proof: “{proof.override_reason}”</p>}
      {proof.attempts.length === 0 ? <p className="text-slate-500">No proof photos yet.</p> : (
        <ul className="space-y-1">
          {proof.attempts.map((a) => (
            <li key={a.id} className="flex flex-wrap items-center gap-x-3">
              <span className="font-semibold">{STAGE[a.stage]}</span>
              <span>{a.review === 'rejected' ? 'Rejected by manager' : a.result === 'ACCEPTED' ? 'Accepted' : `Refused: ${a.message}`}</span>
              {a.warnings.length > 0 && <span className="text-[#92400E]">{a.warnings.join(', ')}</span>}
              {a.photo_id && <button type="button" className="min-h-[44px] font-semibold underline" onClick={() => void open(a.photo_id!)}>See photo</button>}
            </li>
          ))}
        </ul>
      )}
      {error && <p role="alert" className="font-semibold text-red-700">{error}</p>}
    </section>
  );
};
