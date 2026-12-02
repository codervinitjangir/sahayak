import { apiClient } from './api';
import type { ProofState } from './fleet.service';

// Vehicle history (ADR-065) and service due (ADR-066). Contract: HANDOFF section 33.
// The backend decides who may see a vehicle, the proof state and whether service is due.

export type HistoryKind = 'repair' | 'handover_out' | 'handover_in';

export interface HistoryPhoto { stage: 'before' | 'after' | 'pickup' | 'drop'; photo_id: string }

export interface HistoryItem {
  kind: HistoryKind;
  at: string;
  job_id?: string | null;
  handover_id?: string | null;
  status: string;
  service_name?: string | null;
  partner_name?: string | null;
  rider_name?: string | null;
  completed_at?: string | null;
  price_estimate?: string | number | null;
  price_final?: string | number | null;
  odometer_km?: number | null;
  is_fleet_job?: boolean;
  proof: ProofState;
  photos: HistoryPhoto[];
  /** A hand-over photo: GET /fleets/me/handovers/{handover_id}/photo-url */
  has_photo?: boolean;
}

export interface HistoryVehicle {
  id: string;
  vehicle_number: string;
  make: string | null;
  model: string | null;
  odometer_km?: number | null;
  service_interval_km?: number | null;
  last_service_km?: number | null;
  next_service_km?: number | null;
  /** null = not enough numbers to say. */
  service_due?: boolean | null;
}

export interface VehicleHistory { vehicle: HistoryVehicle; viewer: 'owner' | 'manager'; items: HistoryItem[]; next_before: string | null }

/** Owner: their own vehicle. Manager: a current member's fleet vehicle (404 otherwise). */
export type HistoryScope = 'owner' | 'fleet';

/** One photo to open: a job photo or a hand-over photo, each with its own 60-second link. */
export interface PhotoRef { label: string; jobId?: string; photoId?: string; handoverId?: string }

const PAGE = 20;

export const vehicleHistoryService = {
  async history(scope: HistoryScope, vehicleId: string, before?: string | null): Promise<VehicleHistory> {
    const q = new URLSearchParams({ limit: String(PAGE) });
    if (before) q.set('before', before); // URLSearchParams encodes the "+" of the offset
    const res = scope === 'fleet'
      ? await apiClient<VehicleHistory>(`/fleets/me/vehicles/${vehicleId}/history?${q}`, { method: 'GET' })
      : await apiClient<VehicleHistory>(`/vehicles/${vehicleId}/history?${q}`, { method: 'GET' });
    return res.data;
  },
  /** Odometer only goes up (ODOMETER_WENT_DOWN); interval null switches the reminder off;
   *  last_service_km = "mark serviced" at that reading. */
  async updateService(vehicleId: string, body: { odometer_km?: number; service_interval_km?: number | null; last_service_km?: number }) {
    return (await apiClient<unknown>(`/vehicles/${vehicleId}`, { method: 'PATCH', body: JSON.stringify(body) })).data;
  },
  async photoUrl(ref: PhotoRef): Promise<string> {
    if (ref.handoverId) {
      return (await apiClient<{ url: string }>(`/fleets/me/handovers/${ref.handoverId}/photo-url`, { method: 'GET' })).data.url;
    }
    return (await apiClient<{ url: string }>(`/jobs/${ref.jobId}/photos/${ref.photoId}/url`, { method: 'GET' })).data.url;
  },
};

const STAGE: Record<string, string> = { before: 'Before', after: 'After', pickup: 'Pickup', drop: 'Drop' };

/** The photos one row can open. */
export function itemPhotos(i: HistoryItem): PhotoRef[] {
  if (i.kind !== 'repair') return i.has_photo && i.handover_id ? [{ label: itemTitle(i), handoverId: i.handover_id }] : [];
  return i.job_id ? (i.photos ?? []).map((p) => ({ label: STAGE[p.stage] ?? p.stage, jobId: i.job_id!, photoId: p.photo_id })) : [];
}

/** When it happened: a finished repair's finish time, else when it was asked for or started. */
export const itemTime = (i: HistoryItem): string => i.completed_at || i.at || '';

/** What happened, in words. */
export const itemTitle = (i: HistoryItem): string =>
  i.kind === 'handover_out' ? 'Handed out' : i.kind === 'handover_in' ? 'Returned' : i.service_name || 'Repair';

/** Who was involved. */
export const itemWho = (i: HistoryItem): string | null => (i.kind === 'repair' ? i.partner_name ?? null : i.rider_name ?? null);

/** A row that is not finished says so; finished and done rows say nothing extra. */
export function itemState(i: HistoryItem): string | null {
  if (i.kind === 'repair') return i.status === 'completed' ? null : i.status.replace(/_/g, ' ');
  return i.status === 'open' ? 'waiting for the photo' : i.status === 'cancelled' ? 'cancelled' : null;
}

export const SERVICE_INTERVAL_MIN = 500;
export const SERVICE_INTERVAL_MAX = 20000;

export interface ServiceFields { odometer: string; interval: string }
export type ServiceErrors = Partial<Record<keyof ServiceFields, string>>;

/** Form checks only; the backend has the final word (it refuses an odometer that goes down). */
export function validateService(f: ServiceFields, currentOdometer: number | null): ServiceErrors {
  const errors: ServiceErrors = {};
  const odo = f.odometer.trim();
  if (odo) {
    if (!/^\d+$/.test(odo)) errors.odometer = 'Enter whole kilometres, numbers only.';
    else if (currentOdometer != null && Number(odo) < currentOdometer) errors.odometer = `The reading cannot go below ${currentOdometer.toLocaleString('en-IN')} km.`;
  }
  const iv = f.interval.trim();
  if (iv) {
    if (!/^\d+$/.test(iv)) errors.interval = 'Enter whole kilometres, numbers only.';
    else if (Number(iv) < SERVICE_INTERVAL_MIN || Number(iv) > SERVICE_INTERVAL_MAX) errors.interval = `Choose between ${SERVICE_INTERVAL_MIN} and ${SERVICE_INTERVAL_MAX.toLocaleString('en-IN')} km.`;
  }
  return errors;
}

/** Only the fields that changed. An emptied interval is sent as null (reminder off). */
export function servicePayload(f: ServiceFields, current: { odometer_km: number | null; service_interval_km: number | null }) {
  const body: { odometer_km?: number; service_interval_km?: number | null } = {};
  const odo = f.odometer.trim();
  if (odo && Number(odo) !== current.odometer_km) body.odometer_km = Number(odo);
  const iv = f.interval.trim();
  const next = iv ? Number(iv) : null;
  if (next !== current.service_interval_km) body.service_interval_km = next;
  return body;
}
