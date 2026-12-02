import React, { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, ArrowUpFromLine, Camera } from 'lucide-react';
import { Button } from './ui/Button';
import { ApiError } from '../services/api';
import { fleetService, shrinkPhoto, type FleetMember, type HandoverDirection, type HandoverItem } from '../services/fleet.service';
import { vehicleHistoryService } from '../services/vehicleHistory.service';

// Rental hand-over (U2, ADR-067, HANDOFF §33): the manager's photo must contain the rider's
// live code, at hand-out and at return. The server decides whether a photo counts.

const WORDS: Record<string, string> = {
  HANDOVER_ALREADY_OPEN: 'A hand-over is already open for this rider. Finish or cancel it first.',
  HANDOVER_NO_VEHICLE: 'This rider has not chosen a fleet vehicle yet.',
  HANDOVER_NOT_OPEN: 'This hand-over is already closed.',
  HANDOVER_NOT_FOUND: 'This hand-over was not found.',
  PROOF_TOO_MANY_TRIES: 'Too many tries. Cancel this hand-over and start again.',
  PROOF_PHOTO_TOO_LARGE: 'That photo is too large. Take it again.',
};
export const handoverError = (e: unknown) =>
  e instanceof ApiError ? WORDS[e.code] ?? e.message : 'Could not send. Check your connection and try again.';

const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString('en-IN', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' }) : '—');
const DIR = { out: 'Hand out', in: 'Take back' } as const;

/** Every hand-over of the fleet; open ones are polled so a sent photo shows up at once. */
export function useHandovers() {
  return useQuery({ queryKey: ['fleet', 'handovers'], queryFn: () => fleetService.handovers(false), refetchInterval: 5000, retry: false });
}

/** "Hand out" and "Take back" for one rider. Hidden when hand-overs are off or the rider has no fleet vehicle. */
export const HandoverButtons: React.FC<{ member: FleetMember; open?: HandoverItem; onError: (t: string | null) => void }> = ({ member, open, onError }) => {
  const qc = useQueryClient();
  const [busy, setBusy] = useState<HandoverDirection | null>(null);
  if (member.role !== 'rider' || !member.vehicle_id || open) return null;
  const start = async (direction: HandoverDirection) => {
    setBusy(direction);
    onError(null);
    try {
      await fleetService.startHandover(member.id, direction);
    } catch (e) {
      onError(handoverError(e));
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ['fleet', 'handovers'] });
    }
  };
  return (
    <>
      <Button size="sm" variant="ghost" isLoading={busy === 'out'} disabled={busy !== null} onClick={() => void start('out')}
        aria-label={`Hand out ${member.vehicle_number ?? 'the vehicle'} to ${member.name}`}>
        <ArrowUpFromLine className="h-4 w-4" aria-hidden /> Hand out
      </Button>
      <Button size="sm" variant="ghost" isLoading={busy === 'in'} disabled={busy !== null} onClick={() => void start('in')}
        aria-label={`Take back ${member.vehicle_number ?? 'the vehicle'} from ${member.name}`}>
        <ArrowDownToLine className="h-4 w-4" aria-hidden /> Take back
      </Button>
    </>
  );
};

/** One open hand-over: the camera photo with the rider's code in it, an optional reading, cancel. */
const OpenHandover: React.FC<{ h: HandoverItem }> = ({ h }) => {
  const qc = useQueryClient();
  const input = useRef<HTMLInputElement>(null);
  const [odometer, setOdometer] = useState('');
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState<'photo' | 'cancel' | null>(null);
  const [last, setLast] = useState<{ ok: boolean; text: string; warnings: string[] } | null>(null);
  const refresh = () => void qc.invalidateQueries({ queryKey: ['fleet'] });

  const send = async (file: File) => {
    if (odometer.trim() && !/^\d+$/.test(odometer.trim())) return setLast({ ok: false, text: 'Odometer: whole kilometres, numbers only.', warnings: [] });
    setBusy('photo');
    setLast(null);
    try {
      const res = await fleetService.sendHandoverPhoto(h.id, await shrinkPhoto(file), odometer.trim() ? Number(odometer.trim()) : null, note.trim() || null);
      setLast({ ok: res.accepted, text: res.message, warnings: res.warnings });
    } catch (e) {
      setLast({ ok: false, text: handoverError(e), warnings: [] });
    } finally {
      setBusy(null);
      if (input.current) input.current.value = '';
      refresh();
    }
  };
  const cancel = async () => {
    if (!window.confirm(`Cancel this ${h.direction === 'out' ? 'hand-out' : 'return'}?`)) return;
    setBusy('cancel');
    try {
      await fleetService.cancelHandover(h.id);
    } catch (e) {
      setLast({ ok: false, text: handoverError(e), warnings: [] });
    } finally {
      setBusy(null);
      refresh();
    }
  };

  return (
    <li className="rounded-card border border-line bg-white p-4 space-y-3" data-testid="open-handover">
      <p className="font-semibold">
        {DIR[h.direction]}: <span className="tnum">{h.vehicle_number}</span> · {h.rider_name}
      </p>
      <p className="text-sm text-ink-soft">
        Ask {h.rider_name} to open Sahayak: their phone shows a live code. Take one photo of the scooter <strong>and</strong> that code together.
      </p>
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1">
          <label htmlFor={`ho-km-${h.id}`} className="block text-sm font-semibold">Odometer (km, optional)</label>
          <input id={`ho-km-${h.id}`} inputMode="numeric" value={odometer} onChange={(e) => setOdometer(e.target.value)}
            className="w-full min-h-[48px] rounded-control border border-line bg-white px-3 text-base tnum" />
        </div>
        <div className="space-y-1">
          <label htmlFor={`ho-note-${h.id}`} className="block text-sm font-semibold">Note (optional)</label>
          <input id={`ho-note-${h.id}`} value={note} maxLength={200} onChange={(e) => setNote(e.target.value)} placeholder="e.g. scratch on left mirror"
            className="w-full min-h-[48px] rounded-control border border-line bg-white px-3 text-base" />
        </div>
      </div>
      {/* Camera only: capture opens the camera on a phone; no gallery photo can prove the moment. */}
      <input ref={input} type="file" accept="image/*" capture="environment" className="sr-only" aria-label={`${DIR[h.direction]} photo`}
        onChange={(e) => { const f = e.target.files?.[0]; if (f) void send(f); }} />
      <div className="flex flex-wrap gap-2">
        <Button isLoading={busy === 'photo'} disabled={busy !== null} onClick={() => input.current?.click()}>
          <Camera className="h-4 w-4" aria-hidden /> Take photo
        </Button>
        <Button variant="ghost" isLoading={busy === 'cancel'} disabled={busy !== null} onClick={() => void cancel()}>Cancel</Button>
      </div>
      {h.tries > 0 && !last && <p className="text-sm text-ink-muted tnum">{h.tries} {h.tries === 1 ? 'try' : 'tries'} so far</p>}
      {last && (
        <div role="alert" className={`text-sm font-semibold ${last.ok ? 'text-emerald-800' : 'text-red-700'}`}>
          <p>{last.text}</p>
          {last.warnings.map((w) => <p key={w} className="font-normal text-[#92400E]">{w}</p>)}
        </div>
      )}
    </li>
  );
};

/** A hand-over photo, fetched with its 60-second link. */
const HandoverPhoto: React.FC<{ h: HandoverItem; label: string }> = ({ h, label }) => {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    if (!h.has_photo) return setUrl(null);
    let alive = true;
    vehicleHistoryService.photoUrl({ label, handoverId: h.id }).then((u) => alive && setUrl(u)).catch(() => alive && setUrl(null));
    return () => { alive = false; };
  }, [h.id, h.has_photo, label]);
  return (
    <figure className="space-y-1 min-w-0">
      {url ? (
        <a href={url} target="_blank" rel="noreferrer" aria-label={`Open the ${label.toLowerCase()} photo full size`}>
          <img src={url} alt={`${label} photo`} className="w-full h-40 sm:h-56 object-cover rounded-card border border-line bg-white" />
        </a>
      ) : url === null ? (
        <div className="flex h-40 sm:h-56 items-center justify-center rounded-card border border-line bg-white p-3 text-center text-sm text-ink-soft">No photo kept</div>
      ) : (
        <div role="status" aria-label="Loading photo" className="h-40 sm:h-56 rounded-card bg-[#F1EEE8] animate-pulse" />
      )}
      <figcaption className="text-sm text-ink-soft">
        <strong className="text-ink">{label}</strong> · <span className="tnum">{when(h.done_at)}</span>
        {h.odometer_km != null && <> · <span className="tnum">{h.odometer_km.toLocaleString('en-IN')} km</span></>}
        {h.note && <> · {h.note}</>}
      </figcaption>
    </figure>
  );
};

/** After "Take back": the out and in photos side by side, newest return per vehicle. */
export function returnPairs(items: HandoverItem[], max = 3): { out: HandoverItem; in: HandoverItem }[] {
  const done = items.filter((h) => h.state === 'done').sort((a, b) => (b.done_at ?? '').localeCompare(a.done_at ?? ''));
  const seen = new Set<string>();
  const pairs: { out: HandoverItem; in: HandoverItem }[] = [];
  for (const back of done) {
    if (back.direction !== 'in' || seen.has(back.vehicle_number)) continue;
    const out = done.find((h) => h.direction === 'out' && h.vehicle_number === back.vehicle_number && (h.done_at ?? '') <= (back.done_at ?? ''));
    if (!out) continue;
    seen.add(back.vehicle_number);
    pairs.push({ out, in: back });
    if (pairs.length >= max) break;
  }
  return pairs;
}

/** The manager's hand-over desk: open ones first, then the latest returns compared. */
export const ManagerHandovers: React.FC = () => {
  const q = useHandovers();
  if (q.isError || !q.data) return null; // off (FLEET_DISABLED) or not loaded: nothing to show
  const open = q.data.items.filter((h) => h.state === 'open');
  const pairs = returnPairs(q.data.items);
  if (open.length === 0 && pairs.length === 0) return null;
  return (
    <section aria-label="Hand-overs" className="space-y-4">
      <h3 className="text-lg">Hand-overs</h3>
      {open.length > 0 && <ul className="space-y-3">{open.map((h) => <OpenHandover key={h.id} h={h} />)}</ul>}
      {pairs.map((p) => (
        <div key={p.in.id} className="rounded-card border border-line bg-white p-4 space-y-3" data-testid="handover-pair">
          <p className="font-semibold"><span className="tnum">{p.in.vehicle_number}</span> · {p.in.rider_name}: out and back</p>
          <div className="grid grid-cols-2 gap-3">
            <HandoverPhoto h={p.out} label="Handed out" />
            <HandoverPhoto h={p.in} label="Returned" />
          </div>
        </div>
      ))}
    </section>
  );
};
