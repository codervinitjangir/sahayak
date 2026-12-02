import { apiClient } from './api';
import type { PriceRevision } from './safeguards.service';

// Sahayak Fleet (ADR-062) and Sahayak Proof (ADR-063).

export type FleetRole = 'manager' | 'rider';
export type ProofStage = 'before' | 'after';
export type ProofState = 'not_required' | 'waiting' | 'needs_review' | 'proven' | 'not_proven';

export interface MyFleet {
  enabled: boolean;
  proof_enabled: boolean;
  fleet: { id: string; name: string; join_code: string | null; proof_required: boolean } | null;
  role: FleetRole | null;
  vehicle_id: string | null;
}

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

export interface ProofAttempt {
  id: string;
  stage: ProofStage;
  result: string;
  message: string;
  warnings: string[];
  review: 'none' | 'pending' | 'ok' | 'rejected';
  review_note: string | null;
  photo_id: string | null;
  sha256: string | null;
  created_at: string;
}

export interface JobProof {
  job_id: string;
  required: boolean;
  state: ProofState;
  viewer: 'owner' | 'partner' | 'manager' | 'staff';
  fleet_name: string | null;
  next_stage: ProofStage | null;
  can_send_now: boolean;
  attempts: ProofAttempt[];
  override_reason: string | null;
  override_at: string | null;
}

export interface FleetJobDetail {
  job: FleetJob;
  timeline: { status: string; at: string }[];
  revisions: PriceRevision[];
  price_allowed_max: string | number | null;
  proof: JobProof;
}

export interface TimeStat { count: number; median_min: number | null; slowest_min: number | null }

/** One India day with at least one breakdown. */
export interface DayStat { day: string; breakdowns: number; fixed: number; fixed_median_min: number | null }

export interface FleetReport {
  days: number;
  from_at: string;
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
  /** Absent on an older backend: the chart then shows nothing. */
  daily?: DayStat[];
  truncated: boolean;
  note: string;
}

export interface ProofCode { stage: ProofStage; qr: string; refresh_in: number }
export interface ProofPhotoResult { accepted: boolean; attempt: ProofAttempt; proof: JobProof }

// ─── Rental hand-over (ADR-067, HANDOFF §33) ───
export type HandoverDirection = 'out' | 'in';
export interface HandoverItem {
  id: string;
  member_id: string;
  rider_name: string;
  vehicle_id: string | null;
  vehicle_number: string;
  direction: HandoverDirection;
  state: 'open' | 'done' | 'cancelled';
  started_at: string;
  done_at: string | null;
  odometer_km: number | null;
  note: string | null;
  warnings: string[];
  tries: number;
  has_photo: boolean;
  viewer: 'manager' | 'rider';
  can_show_code: boolean;
}
export interface HandoverList { items: HandoverItem[]; proof_enabled: boolean }
export interface HandoverPhotoResult { accepted: boolean; result: string; message: string; warnings: string[]; handover: HandoverItem }

export const fleetService = {
  async me(): Promise<MyFleet> {
    return (await apiClient<MyFleet>('/fleets/me', { method: 'GET' })).data;
  },
  async create(name: string): Promise<MyFleet> {
    return (await apiClient<MyFleet>('/fleets', { method: 'POST', body: JSON.stringify({ name }) })).data;
  },
  async join(code: string, vehicleId: string): Promise<MyFleet> {
    return (await apiClient<MyFleet>('/fleets/join', {
      method: 'POST', body: JSON.stringify({ code, vehicle_id: vehicleId }),
    })).data;
  },
  async setVehicle(vehicleId: string | null): Promise<MyFleet> {
    return (await apiClient<MyFleet>('/fleets/me/vehicle', {
      method: 'PUT', body: JSON.stringify({ vehicle_id: vehicleId }),
    })).data;
  },
  async leave(): Promise<MyFleet> {
    return (await apiClient<MyFleet>('/fleets/me/leave', { method: 'POST', body: '{}' })).data;
  },
  async newCode(): Promise<MyFleet> {
    return (await apiClient<MyFleet>('/fleets/me/join-code', { method: 'POST', body: '{}' })).data;
  },
  async setProofRequired(value: boolean): Promise<MyFleet> {
    return (await apiClient<MyFleet>('/fleets/me', {
      method: 'PATCH', body: JSON.stringify({ proof_required: value }),
    })).data;
  },
  async members(): Promise<FleetMember[]> {
    return (await apiClient<FleetMember[]>('/fleets/me/members', { method: 'GET' })).data;
  },
  async removeMember(id: string): Promise<FleetMember[]> {
    return (await apiClient<FleetMember[]>(`/fleets/me/members/${id}`, { method: 'DELETE' })).data;
  },
  async setRole(id: string, role: FleetRole): Promise<FleetMember[]> {
    return (await apiClient<FleetMember[]>(`/fleets/me/members/${id}/role`, {
      method: 'PUT', body: JSON.stringify({ role }),
    })).data;
  },
  async jobs(state: 'live' | 'past', offset = 0): Promise<FleetJobList> {
    const query = new URLSearchParams({ state, offset: String(offset) });
    return (await apiClient<FleetJobList>(`/fleets/me/jobs?${query}`, { method: 'GET' })).data;
  },
  async job(jobId: string): Promise<FleetJobDetail> {
    return (await apiClient<FleetJobDetail>(`/fleets/me/jobs/${jobId}`, { method: 'GET' })).data;
  },
  async report(days: number): Promise<FleetReport> {
    return (await apiClient<FleetReport>(`/fleets/me/report?days=${days}`, { method: 'GET' })).data;
  },
  async handovers(openOnly = false): Promise<HandoverList> {
    return (await apiClient<HandoverList>(`/fleets/me/handovers?open_only=${openOnly}&limit=50`, { method: 'GET' })).data;
  },
  async startHandover(memberId: string, direction: HandoverDirection): Promise<HandoverItem> {
    return (await apiClient<HandoverItem>('/fleets/me/handovers', {
      method: 'POST', body: JSON.stringify({ member_id: memberId, direction }),
    })).data;
  },
  /** Raw image bytes. A refused photo is 200 with accepted: false. */
  async sendHandoverPhoto(id: string, photo: Blob, odometerKm?: number | null, note?: string | null): Promise<HandoverPhotoResult> {
    const q = new URLSearchParams();
    if (odometerKm != null) q.set('odometer_km', String(odometerKm));
    if (note) q.set('note', note);
    return (await apiClient<HandoverPhotoResult>(`/fleets/me/handovers/${id}/photo?${q}`, {
      method: 'POST', body: photo, headers: { 'Content-Type': 'image/jpeg' },
    })).data;
  },
  async cancelHandover(id: string): Promise<HandoverItem> {
    return (await apiClient<HandoverItem>(`/fleets/me/handovers/${id}/cancel`, { method: 'POST', body: '{}' })).data;
  },
  async proof(jobId: string): Promise<JobProof> {
    return (await apiClient<JobProof>(`/jobs/${jobId}/proof`, { method: 'GET' })).data;
  },
  async proofCode(jobId: string): Promise<ProofCode> {
    return (await apiClient<ProofCode>(`/jobs/${jobId}/proof/code`, { method: 'POST', body: '{}' })).data;
  },
  async sendPhoto(jobId: string, stage: ProofStage, photo: Blob): Promise<ProofPhotoResult> {
    return (await apiClient<ProofPhotoResult>(`/jobs/${jobId}/proof/photos/${stage}`, {
      method: 'POST', body: photo, headers: { 'Content-Type': 'image/jpeg' },
    })).data;
  },
  async review(jobId: string, attemptId: string, ok: boolean): Promise<JobProof> {
    return (await apiClient<JobProof>(`/jobs/${jobId}/proof/attempts/${attemptId}/review`, {
      method: 'POST', body: JSON.stringify({ ok }),
    })).data;
  },
  async override(jobId: string, reason: string): Promise<JobProof> {
    return (await apiClient<JobProof>(`/jobs/${jobId}/proof/override`, {
      method: 'POST', body: JSON.stringify({ reason }),
    })).data;
  },
};

/** "1 h 20 min" from minutes. */
export function minutesText(m: number | null | undefined): string {
  if (m === null || m === undefined) return '—';
  if (m < 60) return `${Math.round(m)} min`;
  const total = Math.round(m);
  return `${Math.floor(total / 60)} h ${total % 60} min`;
}

const csvCell = (v: unknown): string => {
  let s = v === null || v === undefined ? '' : String(v);
  if (/^[=+\-@\t\r]/.test(s)) s = `'${s}`; // a spreadsheet must never run it as a formula
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
};

export function jobsCsv(jobs: FleetJob[]): string {
  const head = ['Job', 'Reported', 'Scooter', 'Rider', 'Problem', 'Mechanic', 'Status', 'Accepted', 'Work started', 'Fixed', 'Estimate', 'Final price', 'Proof'];
  const body = jobs.map((j) => [j.id, j.requested_at, j.vehicle_number, j.rider_name, j.service_name, j.partner_name, j.status,
    j.accepted_at, j.started_at, j.completed_at, j.price_estimate, j.price_final, j.proof]);
  return [head, ...body].map((r) => r.map(csvCell).join(',')).join('\r\n');
}

/** A smaller JPEG, so a photo reaches the server inside the 45 seconds on a slow
 *  connection. Any failure sends the original: the server decides. */
export async function shrinkPhoto(file: Blob, side = 2000): Promise<Blob> {
  try {
    const bmp = await createImageBitmap(file);
    const k = Math.min(1, side / Math.max(bmp.width, bmp.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(bmp.width * k);
    canvas.height = Math.round(bmp.height * k);
    const ctx = canvas.getContext('2d');
    if (!ctx) return file;
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const out = await new Promise<Blob | null>((done) => canvas.toBlob(done, 'image/jpeg', 0.85));
    return out ?? file;
  } catch {
    return file;
  }
}
