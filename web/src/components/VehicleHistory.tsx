import React, { useEffect, useState } from 'react';
import { useInfiniteQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, ArrowUpFromLine, Gauge, ShieldAlert, ShieldCheck, Wrench } from 'lucide-react';
import { Button } from './ui/Button';
import { Modal } from './ui/Modal';
import { ApiError } from '../services/api';
import type { ProofState } from '../services/fleet.service';
import { inr, amountOf } from '../services/safeguards.service';
import {
  itemPhotos, itemState, itemTime, itemTitle, itemWho, servicePayload, validateService, vehicleHistoryService,
  type HistoryItem, type HistoryScope, type PhotoRef, type ServiceErrors,
} from '../services/vehicleHistory.service';

// Vehicle history (U1) and service due (U3), HANDOFF section 33.
// The server decides every badge and the due flag; this only shows them.

const day = (iso: string) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : '—');
const km = (n: number) => `${n.toLocaleString('en-IN')} km`;

/** Green "Proven", amber "Not proven", nothing otherwise (not required, or a job still running). */
export const HistoryProofBadge: React.FC<{ state: ProofState }> = ({ state }) => {
  if (state === 'proven') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-emerald-300 bg-emerald-50 px-2 py-0.5 text-xs font-bold text-emerald-800">
        <ShieldCheck className="h-3.5 w-3.5" aria-hidden /> Proven
      </span>
    );
  }
  if (state === 'not_proven') {
    return (
      <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900">
        <ShieldAlert className="h-3.5 w-3.5" aria-hidden /> Not proven
      </span>
    );
  }
  return null;
};

/** Shown only when the server says true; null (not enough numbers) and false show nothing. */
export const ServiceDueBadge: React.FC<{ due?: boolean | null }> = ({ due }) =>
  due === true ? (
    <span className="inline-flex items-center gap-1 rounded-full border border-amber-300 bg-amber-50 px-2 py-0.5 text-xs font-bold text-amber-900">
      <Gauge className="h-3.5 w-3.5" aria-hidden /> Service due
    </span>
  ) : null;

const KindIcon: React.FC<{ kind: HistoryItem['kind'] }> = ({ kind }) => {
  const Icon = kind === 'handover_out' ? ArrowUpFromLine : kind === 'handover_in' ? ArrowDownToLine : Wrench;
  return (
    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-700" aria-hidden>
      <Icon className="h-5 w-5" />
    </span>
  );
};

const HistoryRow: React.FC<{ item: HistoryItem; onPhotos: (p: PhotoRef[]) => void }> = ({ item, onPhotos }) => {
  const who = itemWho(item);
  const state = itemState(item);
  const price = item.kind === 'repair' ? amountOf(item.price_final) : null;
  const photos = itemPhotos(item);
  return (
    <li className="py-4 flex gap-3" data-testid="history-row">
      <KindIcon kind={item.kind} />
      <div className="flex-1 min-w-0 space-y-1">
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1">
          <span className="font-semibold">{itemTitle(item)}</span>
          <HistoryProofBadge state={item.proof} />
        </div>
        <p className="text-sm text-ink-soft">
          <time dateTime={itemTime(item)} className="tnum">{day(itemTime(item))}</time>
          {who && <> · {who}</>}
          {item.kind !== 'repair' && item.odometer_km != null && <> · <span className="tnum">{km(item.odometer_km)}</span></>}
          {state && <> · {state}</>}
        </p>
        {photos.length > 0 && (
          <button type="button" onClick={() => onPhotos(photos)} className="min-h-[48px] text-sm font-semibold underline">
            See {photos.length === 1 ? 'photo' : `${photos.length} photos`}
          </button>
        )}
      </div>
      {price != null && <span className="font-semibold tnum whitespace-nowrap">{inr(price)}</span>}
    </li>
  );
};

/** Opens each photo's 60-second link when the dialog opens. */
export const PhotoViewer: React.FC<{ photos: PhotoRef[] | null; onClose: () => void }> = ({ photos, onClose }) => {
  const [urls, setUrls] = useState<(string | null | undefined)[]>([]);
  useEffect(() => {
    if (!photos) return;
    let alive = true;
    setUrls(photos.map(() => undefined));
    photos.forEach((p, i) => {
      vehicleHistoryService.photoUrl(p)
        .then((u) => alive && setUrls((prev) => prev.map((x, j) => (j === i ? u : x))))
        .catch(() => alive && setUrls((prev) => prev.map((x, j) => (j === i ? null : x))));
    });
    return () => { alive = false; };
  }, [photos]);
  return (
    <Modal isOpen={photos !== null} onClose={onClose} title="Photos" maxWidth="xl">
      <div className="grid gap-4 sm:grid-cols-2 max-h-[65vh] overflow-y-auto">
        {(photos ?? []).map((p, i) => (
          <figure key={i} className="space-y-1">
            {urls[i] ? (
              <a href={urls[i]!} target="_blank" rel="noreferrer" aria-label={`Open the ${p.label} photo full size`}>
                <img src={urls[i]!} alt={`${p.label} photo`} className="w-full max-h-[50vh] object-contain rounded-card border border-line bg-white" />
              </a>
            ) : urls[i] === null ? (
              <p className="rounded-card border border-line bg-white p-4 text-sm text-ink-soft">Could not open the photo. Photos are deleted 90 days after the job.</p>
            ) : (
              <div role="status" aria-label="Loading photo" className="h-48 rounded-card bg-[#F1EEE8] animate-pulse" />
            )}
            <figcaption className="text-sm text-ink-soft">{p.label}</figcaption>
          </figure>
        ))}
      </div>
    </Modal>
  );
};

/** Every repair and hand-over of one vehicle, newest first, 20 at a time. */
export const VehicleHistoryList: React.FC<{ scope: HistoryScope; vehicleId: string }> = ({ scope, vehicleId }) => {
  const [photos, setPhotos] = useState<PhotoRef[] | null>(null);
  const q = useInfiniteQuery({
    queryKey: ['vehicle-history', scope, vehicleId],
    queryFn: ({ pageParam }) => vehicleHistoryService.history(scope, vehicleId, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    retry: false,
  });
  const first = q.data?.pages[0];
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const v = first?.vehicle;

  if (q.isLoading) return <p role="status" className="text-ink-soft">Loading…</p>;
  if (q.isError) {
    const notFound = q.error instanceof ApiError && q.error.status === 404;
    return (
      <div role="alert" className="rounded-card border border-line bg-white p-5 space-y-3">
        <p className="font-semibold">{notFound ? 'This vehicle’s history is not available.' : 'We could not load the history.'}</p>
        {!notFound && <Button variant="outline" size="sm" onClick={() => void q.refetch()}>Try again</Button>}
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {v && (
        <section aria-label="Vehicle" className="rounded-card border border-line bg-white p-5 flex flex-wrap items-center gap-x-6 gap-y-2">
          <div className="flex-1 min-w-[12rem]">
            <p className="text-xl font-semibold tnum">{v.vehicle_number}</p>
            <p className="text-ink-soft">{[v.make, v.model].filter(Boolean).join(' ')}</p>
          </div>
          {v.odometer_km != null && <p className="text-sm text-ink-soft tnum">{km(v.odometer_km)}</p>}
          {v.service_interval_km != null && <p className="text-sm text-ink-soft tnum">Service every {km(v.service_interval_km)}</p>}
          {v.next_service_km != null && <p className="text-sm text-ink-soft tnum">Next service at {km(v.next_service_km)}</p>}
          <ServiceDueBadge due={v.service_due} />
        </section>
      )}
      {items.length === 0 ? (
        <p className="text-ink-soft py-6">No repairs or hand-overs yet.</p>
      ) : (
        <ul className="divide-y divide-line border-y border-line">
          {items.map((it, i) => <HistoryRow key={it.job_id ?? it.handover_id ?? i} item={it} onPhotos={setPhotos} />)}
        </ul>
      )}
      {q.hasNextPage && (
        <Button variant="ghost" isLoading={q.isFetchingNextPage} disabled={q.isFetchingNextPage} onClick={() => void q.fetchNextPage()}>Load more</Button>
      )}
      {q.isFetchNextPageError && <p role="alert" className="text-sm font-semibold text-red-700">Could not load more. Try again.</p>}
      <PhotoViewer photos={photos} onClose={() => setPhotos(null)} />
    </div>
  );
};

const fieldCls = 'w-full min-h-[48px] rounded-control border border-line bg-white px-3 text-base tnum';

export interface ServiceVehicle {
  id: string;
  odometer_km?: number | null;
  service_interval_km?: number | null;
  last_service_km?: number | null;
  next_service_km?: number | null;
}

/** Odometer and service interval, both optional, plus "Mark serviced". */
export const ServiceSettingsModal: React.FC<{ vehicle: ServiceVehicle | null; onClose: () => void }> = ({ vehicle, onClose }) => {
  const qc = useQueryClient();
  const [odometer, setOdometer] = useState('');
  const [interval, setIntervalKm] = useState('');
  const [errors, setErrors] = useState<ServiceErrors>({});
  const [serverError, setServerError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'serviced' | null>(null);
  const current = { odometer_km: vehicle?.odometer_km ?? null, service_interval_km: vehicle?.service_interval_km ?? null };

  useEffect(() => {
    setOdometer(vehicle?.odometer_km != null ? String(vehicle.odometer_km) : '');
    setIntervalKm(vehicle?.service_interval_km != null ? String(vehicle.service_interval_km) : '');
    setErrors({});
    setServerError(null);
  }, [vehicle]);

  const send = async (kind: 'save' | 'serviced') => {
    if (!vehicle) return;
    const fields = { odometer, interval };
    const found = validateService(fields, current.odometer_km);
    setErrors(found);
    if (Object.keys(found).length) return;
    const body: { odometer_km?: number; service_interval_km?: number | null; last_service_km?: number } = servicePayload(fields, current);
    if (kind === 'serviced') {
      const reading = odometer.trim() ? Number(odometer.trim()) : current.odometer_km;
      if (reading == null) return setErrors({ odometer: 'Enter the odometer reading first.' });
      body.last_service_km = reading;
    }
    if (Object.keys(body).length === 0) return onClose();
    setBusy(kind);
    setServerError(null);
    try {
      await vehicleHistoryService.updateService(vehicle.id, body);
      void qc.invalidateQueries({ queryKey: ['vehicles'] });
      void qc.invalidateQueries({ queryKey: ['vehicle-history'] });
      void qc.invalidateQueries({ queryKey: ['fleet'] });
      onClose();
    } catch (err) {
      setServerError(err instanceof ApiError && err.code === 'ODOMETER_WENT_DOWN'
        ? 'The reading cannot go below the last one saved.'
        : err instanceof ApiError ? err.message : 'Could not save. Check your connection and try again.');
    } finally {
      setBusy(null);
    }
  };

  return (
    <Modal isOpen={vehicle !== null} onClose={onClose} title="Service reminder" description="Both are optional. Leave the interval empty to switch the reminder off.">
      <form className="space-y-4" onSubmit={(e) => { e.preventDefault(); void send('save'); }} noValidate>
        <div className="space-y-1">
          <label htmlFor="svc-odometer" className="block text-sm font-semibold">Odometer (km)</label>
          <input id="svc-odometer" inputMode="numeric" className={fieldCls} value={odometer} onChange={(e) => setOdometer(e.target.value)}
            aria-invalid={Boolean(errors.odometer)} aria-describedby={errors.odometer ? 'svc-odometer-err' : undefined} />
          {errors.odometer && <p id="svc-odometer-err" className="text-sm font-semibold text-red-700">{errors.odometer}</p>}
        </div>
        <div className="space-y-1">
          <label htmlFor="svc-interval" className="block text-sm font-semibold">Service every … km</label>
          <input id="svc-interval" inputMode="numeric" className={fieldCls} value={interval} placeholder="e.g. 3000" onChange={(e) => setIntervalKm(e.target.value)}
            aria-invalid={Boolean(errors.interval)} aria-describedby={errors.interval ? 'svc-interval-err' : 'svc-interval-hint'} />
          {errors.interval
            ? <p id="svc-interval-err" className="text-sm font-semibold text-red-700">{errors.interval}</p>
            : <p id="svc-interval-hint" className="text-sm text-ink-muted">Between 500 and 20,000 km.</p>}
        </div>
        {(vehicle?.next_service_km != null || vehicle?.last_service_km != null) && (
          <p className="text-sm text-ink-soft tnum">
            {vehicle?.last_service_km != null && <>Last serviced at {km(vehicle.last_service_km)}. </>}
            {vehicle?.next_service_km != null && <>Next service at {km(vehicle.next_service_km)}.</>}
          </p>
        )}
        {serverError && <p role="alert" className="text-sm font-semibold text-red-700">{serverError}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="outline" isLoading={busy === 'serviced'} disabled={busy !== null} onClick={() => void send('serviced')}>Mark serviced</Button>
          <Button type="button" variant="ghost" onClick={onClose}>Cancel</Button>
          <Button type="submit" isLoading={busy === 'save'} disabled={busy !== null}>Save</Button>
        </div>
      </form>
    </Modal>
  );
};
