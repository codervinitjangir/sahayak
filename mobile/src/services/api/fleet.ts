import { apiClient } from "./client";
import { API_BASE_URL } from "../../constants";
import { useAuthStore } from "../../store/authStore";
import type { PriceRevision } from "./safeguards";

// Sahayak Fleet (ADR-062) and Sahayak Proof (ADR-063). Contract: HANDOFF section 32.
// The backend decides membership, price rules and whether a photo counts; the app only shows it.

export type FleetRole = "manager" | "rider";
export type ProofStage = "before" | "after";
export type ProofState = "not_required" | "waiting" | "needs_review" | "proven" | "not_proven";

export interface MyFleet {
  enabled: boolean;
  proof_enabled: boolean;
  fleet: { id: string; name: string; join_code: string | null; proof_required: boolean } | null;
  role: FleetRole | null;
  vehicle_id: string | null;
}

export interface ProofAttempt {
  id: string;
  stage: ProofStage;
  result: string;
  message: string;
  warnings: string[];
  review: "none" | "pending" | "ok" | "rejected";
  review_note: string | null;
  photo_id: string | null;
  created_at: string;
}

export interface JobProof {
  job_id: string;
  required: boolean;
  state: ProofState;
  viewer: "owner" | "partner" | "manager" | "staff";
  fleet_name: string | null;
  next_stage: ProofStage | null;
  can_send_now: boolean;
  attempts: ProofAttempt[];
  override_reason: string | null;
  override_at: string | null;
}

export interface ProofCode { stage: ProofStage; qr: string; refresh_in: number }

// ─── Manager desk (UI-PLAN-NEXT U4). Same endpoints the web FleetPage uses. ───
export interface FleetMember {
  id: string;
  role: FleetRole;
  name: string;
  phone: string;
  vehicle_number: string | null;
  vehicle_name: string | null;
  /** Opens GET /fleets/me/vehicles/{vehicle_id}/history (HANDOFF §33). */
  vehicle_id?: string | null;
  service_due?: boolean | null;
  joined_at: string;
  is_me: boolean;
}

export interface FleetJob {
  id: string;
  status: string;
  service_name: string;
  vehicle_number: string | null;
  rider_name: string | null;
  rider_phone: string | null;
  partner_name: string | null;
  address: string | null;
  issue: string | null;
  price_estimate: string | number | null;
  price_final: string | number | null;
  requested_at: string;
  accepted_at: string | null;
  started_at: string | null;
  completed_at: string | null;
  cancelled_at: string | null;
  price_waiting: boolean;
  proof: ProofState;
  needs_you: boolean;
}

export interface FleetJobList { items: FleetJob[]; has_more: boolean }

export interface FleetJobDetail {
  job: FleetJob;
  timeline: { status: string; at: string }[];
  revisions: PriceRevision[];
  price_allowed_max: string | number | null;
  proof: JobProof;
}

export interface TimeStat { count: number; median_min: number | null; slowest_min: number | null }

export interface FleetReport {
  days: number;
  breakdowns: number;
  completed: number;
  cancelled: number;
  no_mechanic: number;
  live: number;
  to_accept: TimeStat;
  to_start: TimeStat;
  to_fixed: TimeStat;
  total_cost: string | number;
  average_cost: string | number | null;
  repeat_vehicles: { vehicle_number: string; breakdowns: number; cost: string | number }[];
  proven: number;
  not_proven: number;
  photos_refused: number;
  /** One India day with at least one breakdown. Absent on an older backend. */
  daily?: { day: string; breakdowns: number; fixed: number; fixed_median_min: number | null }[];
  truncated: boolean;
  note: string;
}

// ─── Rental hand-over (ADR-067, HANDOFF §33) ───
export type HandoverDirection = "out" | "in";
export interface HandoverItem {
  id: string;
  member_id: string;
  rider_name: string;
  vehicle_id: string | null;
  vehicle_number: string;
  direction: HandoverDirection;
  state: "open" | "done" | "cancelled";
  started_at: string;
  done_at: string | null;
  odometer_km: number | null;
  note: string | null;
  warnings: string[];
  tries: number;
  has_photo: boolean;
  viewer: "manager" | "rider";
  can_show_code: boolean;
}
export interface HandoverList { items: HandoverItem[]; proof_enabled: boolean }
export interface HandoverCode { qr: string; refresh_in: number }
export interface HandoverPhotoResult { accepted: boolean; result: string; message: string; warnings: string[]; handover: HandoverItem }

export const handoverApi = {
  list: (openOnly = false) => apiClient.get<HandoverList>(`/fleets/me/handovers?open_only=${openOnly}&limit=50`).then((r) => r.data),
  start: (memberId: string, direction: HandoverDirection) =>
    apiClient.post<HandoverItem>("/fleets/me/handovers", { member_id: memberId, direction }).then((r) => r.data),
  code: (id: string) => apiClient.post<HandoverCode>(`/fleets/me/handovers/${id}/code`, {}).then((r) => r.data),
  cancel: (id: string) => apiClient.post<HandoverItem>(`/fleets/me/handovers/${id}/cancel`, {}).then((r) => r.data),
  photoUrl: (id: string) => apiClient.get<{ url: string; expires_in: number }>(`/fleets/me/handovers/${id}/photo-url`).then((r) => r.data.url),

  /** Raw image bytes, like the job Proof photo. A refused photo is 200 with accepted: false. */
  async sendPhoto(id: string, uri: string, odometerKm?: number | null, note?: string | null, send: typeof fetch = fetch): Promise<HandoverPhotoResult> {
    const blob = await (await send(uri)).blob();
    const { token, activeProfile } = useAuthStore.getState();
    const headers: Record<string, string> = { "Content-Type": "image/jpeg", "X-Sahayak-Profile": String(activeProfile ?? "") };
    if (token) headers.Authorization = `Bearer ${token}`;
    const q = [odometerKm != null ? `odometer_km=${odometerKm}` : "", note ? `note=${encodeURIComponent(note)}` : ""].filter(Boolean).join("&");
    const res = await send(`${API_BASE_URL}/fleets/me/handovers/${id}/photo${q ? `?${q}` : ""}`, { method: "POST", headers, body: blob });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiCodeError(res.status, body?.error?.code ?? `HTTP_${res.status}`, body?.error?.message ?? "Could not send the photo.");
    }
    return body.data as HandoverPhotoResult;
  },
};

export const fleetManagerApi = {
  jobs: (state: "live" | "past", offset = 0) =>
    apiClient.get<FleetJobList>(`/fleets/me/jobs?state=${state}&offset=${offset}`).then((r) => r.data),
  job: (jobId: string) => apiClient.get<FleetJobDetail>(`/fleets/me/jobs/${jobId}`).then((r) => r.data),
  report: (days: 7 | 30 | 90) => apiClient.get<FleetReport>(`/fleets/me/report?days=${days}`).then((r) => r.data),
  members: () => apiClient.get<FleetMember[]>("/fleets/me/members").then((r) => r.data),
  newCode: () => apiClient.post<MyFleet>("/fleets/me/join-code", {}).then((r) => r.data),
  setProofRequired: (value: boolean) => apiClient.patch<MyFleet>("/fleets/me", { proof_required: value }).then((r) => r.data),
  setRole: (id: string, role: FleetRole) => apiClient.put<FleetMember[]>(`/fleets/me/members/${id}/role`, { role }).then((r) => r.data),
  removeMember: (id: string) => apiClient.delete<FleetMember[]>(`/fleets/me/members/${id}`).then((r) => r.data),
  review: (jobId: string, attemptId: string, ok: boolean) =>
    apiClient.post<JobProof>(`/jobs/${jobId}/proof/attempts/${attemptId}/review`, { ok }).then((r) => r.data),
  override: (jobId: string, reason: string) =>
    apiClient.post<JobProof>(`/jobs/${jobId}/proof/override`, { reason }).then((r) => r.data),
};

/** "1 h 20 min" from minutes. */
export function minutesText(m: number | null | undefined): string {
  if (m === null || m === undefined) return "—";
  if (m < 60) return `${Math.round(m)} min`;
  const total = Math.round(m);
  return `${Math.floor(total / 60)} h ${total % 60} min`;
}
export interface ProofPhotoResult { accepted: boolean; attempt: ProofAttempt; proof: JobProof }

/** An error with the backend's code, shaped like an axios error so `errCode` reads it. */
export class ApiCodeError extends Error {
  response: { status: number; data: { error: { code: string; message: string } } };
  constructor(status: number, code: string, message: string) {
    super(message);
    this.response = { status, data: { error: { code, message } } };
  }
}

export const errCode = (e: any): string | undefined => e?.response?.data?.error?.code;

export const fleetApi = {
  me: () => apiClient.get<MyFleet>("/fleets/me").then((r) => r.data),
  join: (code: string, vehicleId: string) =>
    apiClient.post<MyFleet>("/fleets/join", { code, vehicle_id: vehicleId }).then((r) => r.data),
  setVehicle: (vehicleId: string | null) =>
    apiClient.put<MyFleet>("/fleets/me/vehicle", { vehicle_id: vehicleId }).then((r) => r.data),
  leave: () => apiClient.post<MyFleet>("/fleets/me/leave", {}).then((r) => r.data),
  proof: (jobId: string) => apiClient.get<JobProof>(`/jobs/${jobId}/proof`).then((r) => r.data),
  proofCode: (jobId: string) => apiClient.post<ProofCode>(`/jobs/${jobId}/proof/code`, {}).then((r) => r.data),

  /** Raw image bytes, not JSON or base64. A refused photo is 200 with accepted: false. */
  async sendPhoto(jobId: string, stage: ProofStage, uri: string, send: typeof fetch = fetch): Promise<ProofPhotoResult> {
    const blob = await (await send(uri)).blob();
    const { token, activeProfile } = useAuthStore.getState();
    const headers: Record<string, string> = { "Content-Type": "image/jpeg", "X-Sahayak-Profile": String(activeProfile ?? "") };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await send(`${API_BASE_URL}/jobs/${jobId}/proof/photos/${stage}`, { method: "POST", headers, body: blob });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiCodeError(res.status, body?.error?.code ?? `HTTP_${res.status}`, body?.error?.message ?? "Could not send the photo.");
    }
    return body.data as ProofPhotoResult;
  },
};

/** Join codes: small letters, spaces and dashes are fine; the server compares cleaned codes. */
export const cleanJoinCode = (raw: string) => raw.toUpperCase().replace(/[\s-]+/g, "");

export function fleetErrorText(e: unknown): string {
  switch (errCode(e)) {
    case "FLEET_CODE_INVALID": return "No fleet has this code.";
    case "FLEET_ALREADY_MEMBER": return "You are already in a fleet. Leave it first.";
    case "FLEET_FULL": return "This fleet is full. Ask your manager.";
    case "VEHICLE_NOT_FOUND": return "That vehicle was not found. Pick another one.";
    case "FLEET_LAST_MANAGER": return "You are the last manager. Make someone else manager first (Fleet desk, People).";
    case "FLEET_DISABLED": return "Fleets are not switched on yet.";
    case "PROOF_PHOTO_TOO_LARGE": return "That photo is too large. Take it again.";
    case "PROOF_TOO_MANY_TRIES": return "Too many tries. Call the fleet manager.";
    case "PROOF_NOT_OPEN": return "This photo step is not open now.";
    case "FLEET_MANAGER_DECIDES": return "Your fleet manager decides this price.";
    case "HANDOVER_ALREADY_OPEN": return "A hand-over is already open for this rider. Finish or cancel it first.";
    case "HANDOVER_NO_VEHICLE": return "This rider has not chosen a fleet vehicle yet.";
    case "HANDOVER_NOT_OPEN": return "This hand-over is already closed.";
    case "HANDOVER_NOT_FOUND": return "This hand-over was not found.";
    case "ODOMETER_WENT_DOWN": return "The reading cannot go below the last one saved.";
    default: return "Could not save. Check your connection and try again.";
  }
}
