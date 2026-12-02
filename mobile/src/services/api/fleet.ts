import { apiClient } from "./client";
import { API_BASE_URL } from "../../constants";
import { useAuthStore } from "../../store/authStore";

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
    case "FLEET_LAST_MANAGER": return "You are the last manager. Make someone else manager on the website first.";
    case "FLEET_DISABLED": return "Fleets are not switched on yet.";
    case "PROOF_PHOTO_TOO_LARGE": return "That photo is too large. Take it again.";
    case "PROOF_TOO_MANY_TRIES": return "Too many tries. Call the fleet manager.";
    case "PROOF_NOT_OPEN": return "This photo step is not open now.";
    case "FLEET_MANAGER_DECIDES": return "Your fleet manager decides this price.";
    default: return "Could not save. Check your connection and try again.";
  }
}
