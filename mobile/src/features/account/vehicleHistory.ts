// ─── Service history of one vehicle ─────────────────────────────────────────
// Built from the owner's own job list (GET /jobs), which already carries
// vehicle_id, so no new endpoint. Only finished work counts as service history;
// a cancelled request or one nobody took is not something done to the car.
import type { BackendJob } from "../../services/api/jobs";

export interface HistoryEntry {
  id: string;
  service: string;
  when: string;
  price: number | null;
}

export function vehicleHistory(jobs: BackendJob[], vehicleId: string): HistoryEntry[] {
  return jobs
    .filter((j) => j.vehicle_id === vehicleId && j.status === "completed")
    .map((j) => ({
      id: j.id,
      service: j.service_name || "Service",
      when: j.completed_at || j.requested_at || j.created_at || "",
      price: j.price_final ?? null,
    }))
    .sort((a, b) => (a.when < b.when ? 1 : a.when > b.when ? -1 : 0));
}

export function historySummary(entries: HistoryEntry[]): string {
  if (entries.length === 0) return "No completed service yet";
  const last = new Date(entries[0].when);
  const date = isNaN(last.getTime()) ? "" : last.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
  const n = entries.length === 1 ? "1 service" : `${entries.length} services`;
  return date ? `${n} · last on ${date}` : n;
}
