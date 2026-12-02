import { apiClient } from "./client";

import type { ProofState } from "./fleet";

// Vehicle history (ADR-065) and service due (ADR-066). Contract: HANDOFF section 33.
// The server decides who may see a vehicle, the proof state and whether service is due:
// the phone only shows them.

export type HistoryKind = "repair" | "handover_out" | "handover_in";

export interface HistoryPhoto { stage: "before" | "after" | "pickup" | "drop"; photo_id: string }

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

export interface VehicleHistoryPage { vehicle: HistoryVehicle; viewer: "owner" | "manager"; items: HistoryItem[]; next_before: string | null }

/** One photo to open: a job photo or a hand-over photo, each with its own 60-second link. */
export interface PhotoRef { label: string; jobId?: string; photoId?: string; handoverId?: string }

export type HistoryScope = "owner" | "fleet";

export const vehicleHistoryApi = {
  page: (scope: HistoryScope, vehicleId: string, before?: string | null) => {
    const q = `limit=20${before ? `&before=${encodeURIComponent(before)}` : ""}`;
    const req = scope === "fleet"
      ? apiClient.get<VehicleHistoryPage>(`/fleets/me/vehicles/${vehicleId}/history?${q}`)
      : apiClient.get<VehicleHistoryPage>(`/vehicles/${vehicleId}/history?${q}`);
    return req.then((r) => r.data);
  },
  photoUrl: (ref: PhotoRef) =>
    (ref.handoverId
      ? apiClient.get<{ url: string }>(`/fleets/me/handovers/${ref.handoverId}/photo-url`)
      : apiClient.get<{ url: string }>(`/jobs/${ref.jobId}/photos/${ref.photoId}/url`)
    ).then((r) => r.data.url),
};

const STAGE: Record<string, string> = { before: "Before", after: "After", pickup: "Pickup", drop: "Drop" };

/** The photos one row can open. */
export function itemPhotos(i: HistoryItem): PhotoRef[] {
  if (i.kind !== "repair") return i.has_photo && i.handover_id ? [{ label: itemTitle(i), handoverId: i.handover_id }] : [];
  return i.job_id ? (i.photos ?? []).map((p) => ({ label: STAGE[p.stage] ?? p.stage, jobId: i.job_id!, photoId: p.photo_id })) : [];
}

/** A row that is not finished says so; finished and done rows say nothing extra. */
export function itemState(i: HistoryItem): string | null {
  if (i.kind === "repair") return i.status === "completed" ? null : i.status.replace(/_/g, " ");
  return i.status === "open" ? "waiting for the photo" : i.status === "cancelled" ? "cancelled" : null;
}

export const itemTime = (i: HistoryItem): string => i.completed_at || i.at || "";
export const itemTitle = (i: HistoryItem): string =>
  i.kind === "handover_out" ? "Handed out" : i.kind === "handover_in" ? "Returned" : i.service_name || "Repair";
export const itemWho = (i: HistoryItem): string | null => (i.kind === "repair" ? i.partner_name ?? null : i.rider_name ?? null);

export const SERVICE_INTERVAL_MIN = 500;
export const SERVICE_INTERVAL_MAX = 20000;

/** Form checks only; the backend has the final word (ODOMETER_WENT_DOWN). */
export function validateService(odometer: string, interval: string, currentOdometer: number | null): { odometer?: string; interval?: string } {
  const e: { odometer?: string; interval?: string } = {};
  const o = odometer.trim();
  if (o) {
    if (!/^\d+$/.test(o)) e.odometer = "Enter whole kilometres, numbers only.";
    else if (currentOdometer != null && Number(o) < currentOdometer) e.odometer = `The reading cannot go below ${currentOdometer} km.`;
  }
  const iv = interval.trim();
  if (iv) {
    if (!/^\d+$/.test(iv)) e.interval = "Enter whole kilometres, numbers only.";
    else if (Number(iv) < SERVICE_INTERVAL_MIN || Number(iv) > SERVICE_INTERVAL_MAX) e.interval = `Choose between ${SERVICE_INTERVAL_MIN} and ${SERVICE_INTERVAL_MAX} km.`;
  }
  return e;
}
