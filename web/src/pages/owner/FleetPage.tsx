import React, { useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { ArrowLeft, Download, History, KeyRound, Phone, ShieldCheck, Tag, Wrench } from 'lucide-react';
import { AddVehicleModal } from '../../components/AddVehicleModal';
import { ManagerProof, ProofBadge } from '../../components/Proof';
import { StatusBadge } from '../../components/StatusBadge';
import { ServiceDueBadge } from '../../components/VehicleHistory';
import { HandoverButtons, ManagerHandovers, useHandovers } from '../../components/Handover';
import { Button } from '../../components/ui/Button';
import { useMyFleet } from '../../features/fleet/hooks';
import { useVehicles } from '../../features/vehicles/hooks';
import { ApiError } from '../../services/api';
import { fleetService, jobsCsv, minutesText, type DayStat, type FleetJob, type MyFleet, type TimeStat } from '../../services/fleet.service';
import { amountOf, inr, safeguardsService } from '../../services/safeguards.service';
import type { JobStatus } from '../../types/jobs';

// Sahayak Fleet (ADR-062). One page: join or start, a rider's view, or the manager's desk.

const messageOf = (e: unknown) => (e instanceof ApiError ? e.message : 'Something went wrong. Check your connection and try again.');
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const mins = (a: string | null, b: string | null) => (a && b ? (new Date(b).getTime() - new Date(a).getTime()) / 60000 : null);
const isOver = (s: string) => ['completed', 'cancelled', 'no_match_found'].includes(s);
const inputCls = 'w-full min-h-[48px] rounded-control border border-line bg-white px-3 text-base';

/** Run an action, show its error, and refresh what it changed. */
function useAction() {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
      return true;
    } catch (e) {
      setError(messageOf(e));
      return false;
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['fleet'] });
    }
  };
  return { busy, error, run, setError };
}

/** Link to one member vehicle's history (none when the rider has no fleet vehicle). */
const HistoryLink: React.FC<{ vehicleId?: string | null; plate?: string | null }> = ({ vehicleId, plate }) =>
  vehicleId ? (
    <Link to={`/owner/fleet/vehicles/${vehicleId}`} aria-label={`History of ${plate ?? 'this vehicle'}`}
      className="inline-flex items-center gap-1.5 min-h-[48px] px-3 rounded-control text-sm font-semibold hover:bg-[#FDFBF7]">
      <History className="h-4 w-4" aria-hidden /> History
    </Link>
  ) : null;

const ErrorLine: React.FC<{ text: string | null }> = ({ text }) => (text ? <p role="alert" className="text-sm font-semibold text-red-700">{text}</p> : null);

const VehiclePick: React.FC<{ value: string; onChange: (id: string) => void }> = ({ value, onChange }) => {
  const { data: vehicles = [] } = useVehicles();
  const [adding, setAdding] = useState(false);
  return (
    <div className="space-y-2">
      <label htmlFor="fleet-vehicle" className="block text-sm font-semibold">Which vehicle belongs to the fleet?</label>
      <select id="fleet-vehicle" className={inputCls} value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="">Choose a vehicle</option>
        {vehicles.map((v) => <option key={v.id} value={v.id}>{v.vehicle_number} · {v.make} {v.model}</option>)}
      </select>
      <button type="button" className="min-h-[44px] text-sm font-semibold underline" onClick={() => setAdding(true)}>Add a vehicle</button>
      <AddVehicleModal isOpen={adding} onClose={() => setAdding(false)} onSuccess={(v) => onChange(v.id)} />
    </div>
  );
};

const HOW = [
  { Icon: KeyRound, title: 'Riders join with your code', text: 'Each rider types your fleet code and picks the scooter they ride.' },
  { Icon: Wrench, title: 'A breakdown comes to you', text: 'The nearest mechanic goes to the rider. You approve any price above the estimate.' },
  { Icon: ShieldCheck, title: 'Every repair is timed and proven', text: 'Before and after photos with a live code, and a report of how fast each fix was.' },
] as const;

export const HowItWorks: React.FC = () => (
  <section aria-label="How it works" className="rounded-card border border-line bg-white p-5 sm:p-6">
    <h2 className="text-lg mb-4">How it works</h2>
    <ol className="grid gap-5 sm:grid-cols-3">
      {HOW.map(({ Icon, title, text }, i) => (
        <li key={title} className="flex gap-3 sm:flex-col">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700" aria-hidden>
            <Icon className="h-5 w-5" />
          </span>
          <div>
            <p className="font-semibold"><span className="text-ink-muted tnum">{i + 1}. </span>{title}</p>
            <p className="text-sm text-ink-soft">{text}</p>
          </div>
        </li>
      ))}
    </ol>
  </section>
);

const JoinOrStart: React.FC = () => {
  const { busy, error, run, setError } = useAction();
  const [code, setCode] = useState('');
  const [vehicle, setVehicle] = useState('');
  const [name, setName] = useState('');
  return (
    <div className="space-y-10">
    <HowItWorks />
    <div className="grid gap-10 md:grid-cols-2">
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        if (!code.trim() || !vehicle) return setError('Enter the code and choose your vehicle.');
        void run('join', () => fleetService.join(code, vehicle));
      }}>
        <h2 className="text-xl">I ride for a fleet</h2>
        <div className="space-y-2">
          <label htmlFor="fleet-code" className="block text-sm font-semibold">Code from your manager</label>
          <input id="fleet-code" className={`${inputCls} uppercase tracking-widest`} value={code} maxLength={16} autoComplete="off" onChange={(e) => setCode(e.target.value)} />
        </div>
        <VehiclePick value={vehicle} onChange={setVehicle} />
        <p className="text-sm text-ink-soft">
          Your manager will see breakdowns of <strong>this vehicle only</strong>: your name, phone, the address you type, the price and the photos. Your other vehicles stay private.
        </p>
        <Button type="submit" isLoading={busy === 'join'} disabled={busy !== null}>Join fleet</Button>
      </form>
      <form className="space-y-4" onSubmit={(e) => {
        e.preventDefault();
        if (name.trim().length < 2) return setError('Enter the fleet name.');
        void run('start', () => fleetService.create(name));
      }}>
        <h2 className="text-xl">I manage a fleet</h2>
        <div className="space-y-2">
          <label htmlFor="fleet-name" className="block text-sm font-semibold">Fleet name</label>
          <input id="fleet-name" className={inputCls} value={name} maxLength={80} onChange={(e) => setName(e.target.value)} />
        </div>
        <p className="text-sm text-ink-soft">You get a code for your riders. Every breakdown is timed, the price comes to you, and photos prove the repair.</p>
        <Button type="submit" variant="outline" isLoading={busy === 'start'} disabled={busy !== null}>Start a fleet</Button>
      </form>
      <div className="md:col-span-2"><ErrorLine text={error} /></div>
    </div>
    </div>
  );
};

const RiderView: React.FC<{ me: MyFleet }> = ({ me }) => {
  const { busy, error, run } = useAction();
  const { data: vehicles = [], isLoading } = useVehicles();
  const mine = vehicles.find((v) => v.id === me.vehicle_id);
  return (
    <div className="max-w-xl space-y-6">
      <p className="text-ink-soft">You ride for <strong className="text-ink">{me.fleet!.name}</strong>. Ask for help as usual. Your manager sees breakdowns of the vehicle below and approves the price.</p>
      <VehiclePick value={me.vehicle_id ?? ''} onChange={(id) => void run('vehicle', () => fleetService.setVehicle(id || null))} />
      {!mine && !isLoading && <p className="text-sm font-semibold text-[#92400E]">No fleet vehicle chosen. Breakdowns are yours to pay until you choose one.</p>}
      <Button variant="outline" isLoading={busy === 'leave'} disabled={busy !== null}
        onClick={() => window.confirm('Leave this fleet?') && void run('leave', () => fleetService.leave())}>Leave fleet</Button>
      <ErrorLine text={error} />
    </div>
  );
};

const JobRow: React.FC<{ job: FleetJob; onOpen: () => void }> = ({ job, onOpen }) => (
  <li>
    <button type="button" onClick={onOpen} className="w-full text-left py-4 flex flex-wrap items-center gap-x-4 gap-y-2 hover:bg-[#FDFBF7]">
      <span className="font-semibold tnum min-w-[8rem]">{job.vehicle_number ?? 'No plate'}</span>
      <span className="text-ink-soft flex-1 min-w-[10rem]">{job.service_name} · {job.rider_name ?? 'Rider'}</span>
      {job.price_waiting && <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900"><Tag className="h-3.5 w-3.5" aria-hidden /> Price waiting</span>}
      <ProofBadge state={job.proof} />
      <StatusBadge status={job.status as JobStatus} size="sm" />
      <span className="text-sm text-ink-muted tnum">{when(job.requested_at)}</span>
    </button>
  </li>
);

const JobList: React.FC<{ state: 'live' | 'past'; onOpen: (id: string) => void }> = ({ state, onOpen }) => {
  const [offset, setOffset] = useState(0);
  const q = useQuery({ queryKey: ['fleet', 'jobs', state, offset], queryFn: () => fleetService.jobs(state, offset), refetchInterval: state === 'live' ? 8000 : false });
  const items = q.data?.items ?? [];
  const download = () => {
    const url = URL.createObjectURL(new Blob(['﻿' + jobsCsv(items)], { type: 'text/csv;charset=utf-8' }));
    const a = document.createElement('a');
    a.href = url;
    a.download = 'fleet-breakdowns.csv';
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };
  if (q.isLoading) return <p role="status" className="text-ink-soft">Loading…</p>;
  if (q.isError) return <ErrorLine text={messageOf(q.error)} />;
  if (items.length === 0 && offset === 0) {
    return (
      <div className="space-y-6 py-6">
        <p className="text-ink-soft">{state === 'live' ? 'No scooter is stopped right now.' : 'No finished breakdowns yet.'}</p>
        {state === 'live' && <HowItWorks />}
      </div>
    );
  }
  return (
    <div>
      <ul className="divide-y divide-line border-y border-line">{items.map((j) => <JobRow key={j.id} job={j} onOpen={() => onOpen(j.id)} />)}</ul>
      <div className="mt-4 flex flex-wrap gap-2">
        {offset > 0 && <Button variant="ghost" onClick={() => setOffset(Math.max(0, offset - 50))}>Newer</Button>}
        {q.data?.has_more && <Button variant="ghost" onClick={() => setOffset(offset + 50)}>Older</Button>}
        {state === 'past' && items.length > 0 && <Button variant="ghost" onClick={download}><Download className="h-4 w-4" aria-hidden /> Download this page (CSV)</Button>}
      </div>
    </div>
  );
};

const JobDetail: React.FC<{ jobId: string; onBack: () => void }> = ({ jobId, onBack }) => {
  const { busy, error, run } = useAction();
  const q = useQuery({ queryKey: ['fleet', 'job', jobId], queryFn: () => fleetService.job(jobId), refetchInterval: 6000 });
  const d = q.data;
  const pending = d?.revisions.find((r) => r.status === 'pending');
  // Fleet jobs carry the plate, not the vehicle id: find it in the members list.
  const members = useQuery({ queryKey: ['fleet', 'members'], queryFn: () => fleetService.members() });
  const memberVehicle = members.data?.find((m) => m.vehicle_number && m.vehicle_number === d?.job.vehicle_number)?.vehicle_id ?? null;
  const facts: [string, React.ReactNode][] = d ? [
    ['Rider', <>{d.job.rider_name ?? '—'}{d.job.rider_phone && <a className="ml-2 inline-flex items-center gap-1 min-h-[48px] underline" href={`tel:${d.job.rider_phone}`}><Phone className="h-4 w-4" aria-hidden />{d.job.rider_phone}</a>}</>],
    ['Where', d.job.address || 'Address not typed'],
    ['Problem', d.job.issue || d.job.service_name],
    ['Mechanic', d.job.partner_name || 'Not yet'],
    ['Estimate', inr(amountOf(d.job.price_estimate))],
    ['Most that can be charged now', inr(amountOf(d.price_allowed_max))],
    ['Final price', inr(amountOf(d.job.price_final))],
    ['Reported', when(d.job.requested_at)],
    ['Accepted after', minutesText(mins(d.job.requested_at, d.job.accepted_at))],
    ['Work started after', minutesText(mins(d.job.requested_at, d.job.started_at))],
    ['Fixed after', minutesText(mins(d.job.requested_at, d.job.completed_at))],
  ] : [];
  return (
    <div className="space-y-6">
      <button type="button" onClick={onBack} className="inline-flex items-center gap-1.5 min-h-[44px] text-sm font-semibold"><ArrowLeft className="h-4 w-4" aria-hidden /> All breakdowns</button>
      {q.isLoading && <p role="status" className="text-ink-soft">Loading…</p>}
      {q.isError && <ErrorLine text={messageOf(q.error)} />}
      {d && (
        <>
          <div className="flex flex-wrap items-center gap-3">
            <h2 className="text-2xl tnum">{d.job.vehicle_number ?? 'No plate'}</h2>
            <StatusBadge status={d.job.status as JobStatus} size="sm" />
            <HistoryLink vehicleId={memberVehicle} plate={d.job.vehicle_number} />
          </div>
          {pending && !isOver(d.job.status) && (
            <div role="alert" className="rounded-card border border-[#FDE68A] bg-[#FFFBEB] px-4 py-3 space-y-2">
              <p className="font-semibold">The mechanic asks for {inr(amountOf(pending.proposed_amount))} (estimate {inr(amountOf(d.job.price_estimate))})</p>
              <p className="italic text-ink-soft">“{pending.reason}”</p>
              <div className="flex gap-2">
                <Button variant="outline" isLoading={busy === 'no'} disabled={busy !== null} onClick={() => void run('no', () => safeguardsService.decidePrice(jobId, pending.id, false))}>Reject</Button>
                <Button isLoading={busy === 'yes'} disabled={busy !== null} onClick={() => void run('yes', () => safeguardsService.decidePrice(jobId, pending.id, true))}>Approve</Button>
              </div>
            </div>
          )}
          <ErrorLine text={error} />
          <dl className="grid gap-x-8 gap-y-3 sm:grid-cols-2">
            {facts.map(([k, v]) => <div key={k}><dt className="text-sm text-ink-muted">{k}</dt><dd className="font-semibold">{v}</dd></div>)}
          </dl>
          <ManagerProof proof={d.proof} live={!isOver(d.job.status)} onChanged={() => void q.refetch()} />
          <section aria-label="Timeline">
            <h3 className="text-lg mb-2">Timeline</h3>
            <ol className="space-y-1 text-sm">{d.timeline.map((t, i) => <li key={i} className="flex gap-4"><time className="tnum text-ink-muted w-40">{when(t.at)}</time><span>{t.status.replace(/_/g, ' ')}</span></li>)}</ol>
          </section>
        </>
      )}
    </div>
  );
};

const Stat: React.FC<{ label: string; value: React.ReactNode; hint?: string }> = ({ label, value, hint }) => (
  <div><dt className="text-sm text-ink-muted">{label}</dt><dd className="text-2xl font-semibold tnum">{value}</dd>{hint && <dd className="text-sm text-ink-muted">{hint}</dd>}</div>
);
const timeHint = (t: TimeStat) => (t.count ? `middle of ${t.count}, slowest ${minutesText(t.slowest_min)}` : 'no breakdowns to measure yet');

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString('en-IN', { day: 'numeric', month: 'short' });

/** "Fixed in" per day: one bar per India day the server reports, the counts beside each. */
export const FixedInChart: React.FC<{ days: DayStat[] | undefined }> = ({ days }) => {
  const rows = (days ?? []).slice(-31);
  const top = Math.max(0, ...rows.map((d) => d.fixed_median_min ?? 0));
  return (
    <section aria-label="Fixed in, per day" className="space-y-3">
      <h3 className="text-lg">Fixed in, per day</h3>
      {rows.length === 0 ? (
        <p className="text-ink-soft">—</p>
      ) : (
        <>
          <ul className="space-y-1.5" data-testid="fixed-in-chart">
            {rows.map((d) => {
              const w = d.fixed_median_min != null && top > 0 ? Math.max(2, (d.fixed_median_min / top) * 100) : 0;
              return (
                <li key={d.day} className="grid grid-cols-[4.5rem_1fr_auto] items-center gap-3 text-sm">
                  <time dateTime={d.day} className="tnum text-ink-muted">{dayLabel(d.day)}</time>
                  <span className="relative h-5 rounded-sm bg-[#F1EEE8]" aria-hidden>
                    {w > 0 && <span className="absolute inset-y-0 left-0 rounded-sm bg-brand-700" style={{ width: `${w}%` }} />}
                  </span>
                  <span className="tnum whitespace-nowrap">
                    <strong>{minutesText(d.fixed_median_min)}</strong>
                    <span className="text-ink-muted"> · {d.fixed}/{d.breakdowns} fixed</span>
                  </span>
                </li>
              );
            })}
          </ul>
          <p className="text-sm text-ink-muted">Bar: middle time from report to fixed that day. Days with no breakdown are left out.</p>
        </>
      )}
    </section>
  );
};

const Report: React.FC = () => {
  const [days, setDays] = useState(30);
  const q = useQuery({ queryKey: ['fleet', 'report', days], queryFn: () => fleetService.report(days) });
  const r = q.data;
  return (
    <div className="space-y-8">
      <div className="flex gap-2" role="group" aria-label="Period">
        {[7, 30, 90].map((d) => <Button key={d} size="sm" variant={d === days ? 'primary' : 'ghost'} aria-pressed={d === days} onClick={() => setDays(d)}>{d} days</Button>)}
      </div>
      {q.isLoading && <p role="status" className="text-ink-soft">Loading…</p>}
      {q.isError && <ErrorLine text={messageOf(q.error)} />}
      {r && (
        <>
          <dl className="grid gap-6 grid-cols-2 lg:grid-cols-4">
            <Stat label="Breakdowns reported" value={r.breakdowns} hint={`${r.completed} fixed, ${r.live} live, ${r.cancelled} cancelled, ${r.no_mechanic} no mechanic`} />
            <Stat label="Mechanic accepted in" value={minutesText(r.to_accept.median_min)} hint={timeHint(r.to_accept)} />
            <Stat label="Work started in" value={minutesText(r.to_start.median_min)} hint={timeHint(r.to_start)} />
            <Stat label="Fixed in" value={minutesText(r.to_fixed.median_min)} hint={timeHint(r.to_fixed)} />
            <Stat label="Total cost" value={inr(amountOf(r.total_cost))} hint={r.average_cost != null ? `${inr(amountOf(r.average_cost))} on average` : undefined} />
            <Stat label="Proven repairs" value={r.proven} />
            <Stat label="Not proven" value={r.not_proven} />
            <Stat label="Photos refused" value={r.photos_refused} />
          </dl>
          <FixedInChart days={r.daily} />
          <section aria-label="Scooters that stop again">
            <h3 className="text-lg mb-2">Scooters that stop again</h3>
            {r.repeat_vehicles.length === 0 ? <p className="text-ink-soft">No scooter stopped twice in this time.</p> : (
              <table className="w-full max-w-lg text-left">
                <thead><tr className="text-sm text-ink-muted"><th className="py-2 font-medium">Scooter</th><th className="py-2 font-medium">Breakdowns</th><th className="py-2 font-medium">Cost</th></tr></thead>
                <tbody className="divide-y divide-line border-y border-line">
                  {r.repeat_vehicles.map((v) => <tr key={v.vehicle_number}><td className="py-2 font-semibold tnum">{v.vehicle_number}</td><td className="tnum">{v.breakdowns}</td><td className="tnum">{inr(amountOf(v.cost))}</td></tr>)}
                </tbody>
              </table>
            )}
          </section>
          {r.truncated && <p className="text-sm font-semibold text-[#92400E]">Only the newest 2,000 breakdowns are counted. Choose a shorter time.</p>}
          <p className="text-sm text-ink-muted">{r.note}</p>
        </>
      )}
    </div>
  );
};

const People: React.FC<{ me: MyFleet }> = ({ me }) => {
  const { busy, error, run } = useAction();
  const q = useQuery({ queryKey: ['fleet', 'members'], queryFn: () => fleetService.members() });
  const handovers = useHandovers();
  const [handoverError, setHandoverError] = useState<string | null>(null);
  const openFor = (memberId: string) => handovers.data?.items.find((h) => h.state === 'open' && h.member_id === memberId);
  const fleet = me.fleet!;
  return (
    <div className="space-y-8">
      <section aria-label="Join code" className="space-y-2">
        <h3 className="text-lg">Code for your riders</h3>
        <p className="text-3xl font-bold tracking-[0.2em] tnum" data-testid="join-code">{fleet.join_code}</p>
        <p className="text-sm text-ink-soft">Riders open Sahayak, Account, Fleet, and type this code. Make a new one if it gets out.</p>
        <Button variant="outline" size="sm" isLoading={busy === 'code'} disabled={busy !== null}
          onClick={() => window.confirm('Make a new code? The old one stops working.') && void run('code', () => fleetService.newCode())}>New code</Button>
      </section>
      {me.proof_enabled && (
        <section aria-label="Proof setting">
          <label className="flex items-center gap-3 min-h-[44px]">
            <input type="checkbox" className="h-5 w-5" checked={fleet.proof_required} disabled={busy !== null}
              onChange={(e) => void run('proof', () => fleetService.setProofRequired(e.target.checked))} />
            <span><strong>Photo proof is required.</strong> <span className="text-ink-soft">Changes apply to new breakdowns.</span></span>
          </label>
        </section>
      )}
      <section aria-label="People" className="space-y-2">
        <h3 className="text-lg">People</h3>
        {q.isError && <ErrorLine text={messageOf(q.error)} />}
        <ul className="divide-y divide-line border-y border-line">
          {(q.data ?? []).map((m) => (
            <li key={m.id} className="py-3 flex flex-col gap-2 sm:flex-row sm:items-center sm:gap-4">
              <div className="flex-1 min-w-0 space-y-0.5">
                <p className="flex flex-wrap items-center gap-x-2 gap-y-1">
                  <strong className="break-words">{m.name}</strong>{m.is_me && <span className="text-ink-muted">(you)</span>}
                  <ServiceDueBadge due={m.service_due} />
                </p>
                <p className="text-sm text-ink-soft">
                  {m.role === 'manager' ? 'Manager' : 'Rider'}{m.vehicle_number ? ` · ${m.vehicle_number}` : m.role === 'rider' ? ' · no vehicle chosen' : ''}
                  {' · '}<span className="tnum">{m.phone}</span>
                </p>
              </div>
              {(m.vehicle_id || !m.is_me) && (
                <div className="flex flex-wrap items-center gap-1 -ml-3 sm:ml-0 sm:justify-end">
                  <HistoryLink vehicleId={m.vehicle_id} plate={m.vehicle_number} />
                  {handovers.data && <HandoverButtons member={m} open={openFor(m.id)} onError={setHandoverError} />}
                  {!m.is_me && (
                    <>
                      <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => void run('role', () => fleetService.setRole(m.id, m.role === 'manager' ? 'rider' : 'manager'))}>{m.role === 'manager' ? 'Make rider' : 'Make manager'}</Button>
                      <Button size="sm" variant="ghost" disabled={busy !== null} onClick={() => window.confirm(`Remove ${m.name} from the fleet?`) && void run('remove', () => fleetService.removeMember(m.id))}>Remove</Button>
                    </>
                  )}
                </div>
              )}
            </li>
          ))}
        </ul>
        <ErrorLine text={handoverError} />
      </section>
      <ManagerHandovers />
      <VehiclePick value={me.vehicle_id ?? ''} onChange={(id) => void run('vehicle', () => fleetService.setVehicle(id || null))} />
      <Button variant="outline" isLoading={busy === 'leave'} disabled={busy !== null} onClick={() => window.confirm('Leave this fleet?') && void run('leave', () => fleetService.leave())}>Leave fleet</Button>
      <ErrorLine text={error} />
    </div>
  );
};

const TABS = [['live', 'Live'], ['past', 'History'], ['report', 'Report'], ['people', 'People']] as const;

const ManagerDesk: React.FC<{ me: MyFleet }> = ({ me }) => {
  const [tab, setTab] = useState<(typeof TABS)[number][0]>('live');
  const [open, setOpen] = useState<string | null>(null);
  if (open) return <JobDetail jobId={open} onBack={() => setOpen(null)} />;
  return (
    <div className="space-y-6">
      <div role="tablist" aria-label="Fleet" className="flex gap-1 overflow-x-auto border-b border-line">
        {TABS.map(([key, label]) => (
          <button key={key} type="button" role="tab" aria-selected={tab === key} onClick={() => setTab(key)}
            className={`min-h-[44px] px-4 font-semibold ${tab === key ? 'text-ink shadow-[inset_0_-2px_0_#111111]' : 'text-ink-muted'}`}>{label}</button>
        ))}
      </div>
      <div role="tabpanel">
        {(tab === 'live' || tab === 'past') && <JobList key={tab} state={tab} onOpen={setOpen} />}
        {tab === 'report' && <Report />}
        {tab === 'people' && <People me={me} />}
      </div>
    </div>
  );
};

export const FleetPage: React.FC = () => {
  const q = useMyFleet();
  const me = q.data;
  return (
    <div className="w-full max-w-5xl px-4 sm:px-8 py-6">
      <header className="pb-6 mb-6 border-b border-line">
        <h1 className="text-2xl sm:text-3xl tracking-tight">{me?.fleet?.name ?? 'Fleet'}</h1>
        <p className="mt-2 text-ink-soft">Every stopped scooter: timed, approved{me?.proof_enabled ? ', proven' : ''}.</p>
      </header>
      {q.isLoading && <p role="status" className="text-ink-soft">Loading…</p>}
      {q.isError && <ErrorLine text={messageOf(q.error)} />}
      {me && !me.enabled && <p className="text-ink-soft">Sahayak Fleet is not available yet.</p>}
      {me?.enabled && !me.fleet && <JoinOrStart />}
      {me?.fleet && me.role === 'rider' && <RiderView me={me} />}
      {me?.fleet && me.role === 'manager' && <ManagerDesk me={me} />}
    </div>
  );
};
