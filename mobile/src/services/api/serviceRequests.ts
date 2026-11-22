import { apiClient } from "./client";

// ADR-059. A partner asks for a skill that is not in the catalogue; staff approve it.

export interface ServiceRequestItem {
  id: string;
  name: string;
  note?: string | null;
  status: "pending" | "approved" | "rejected";
  service_code?: string | null;
  decision_note?: string | null;
  created_at: string;
  decided_at?: string | null;
}

export const serviceRequestsApi = {
  async list(): Promise<ServiceRequestItem[]> {
    const r = await apiClient.get<any>("/partners/me/service-requests");
    return r.data?.items ?? [];
  },
  async create(name: string, note?: string): Promise<ServiceRequestItem> {
    const r = await apiClient.post<any>("/partners/me/service-requests", { name, note: note || null });
    return r.data;
  },
};

export const REQUEST_STATUS: Record<ServiceRequestItem["status"], { label: string; tone: "warning" | "success" | "error" }> = {
  pending: { label: "Waiting for review", tone: "warning" },
  approved: { label: "Approved · now on your account", tone: "success" },
  rejected: { label: "Not approved", tone: "error" },
};

/** Client-side check mirroring the server (3 to 60 characters, at most 3 waiting). */
export function requestProblem(name: string, items: ServiceRequestItem[]): string | null {
  const n = name.trim().replace(/\s+/g, " ");
  if (n.length < 3) return "Enter at least 3 characters.";
  if (n.length > 60) return "Keep it under 60 characters.";
  if (items.some((i) => i.status === "pending" && i.name.toLowerCase() === n.toLowerCase())) return "You have already asked for this skill.";
  if (items.filter((i) => i.status === "pending").length >= 3) return "You can have at most 3 requests waiting for review.";
  return null;
}
