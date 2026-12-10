import { apiClient } from "./client";
import { API_BASE_URL } from "../../constants";
import { useAuthStore } from "../../store/authStore";
import { ApiCodeError, errCode } from "./fleet";

// Rented vehicles (ADR-068). Contract: HANDOFF section 34.
// The renter's own record of a vehicle rented from a shop that is not on Sahayak:
// the shop's name and number, a pick-up and a return check (four photos + a short
// checklist), the bills paid during the rental, and "the shop paid me back".
// The server decides everything (locks, comparison, totals); the app only shows it.

export type RentalStage = "pickup" | "return";
export type RentalSide = "front" | "back" | "left" | "right" | "odometer";
export type ItemState = "ok" | "problem";

/** The four body sides are always needed; the odometer photo only with a typed reading. */
export const SIDES: RentalSide[] = ["front", "back", "left", "right"];
export const PHOTO_SLOTS: RentalSide[] = [...SIDES, "odometer"];
export const SIDE_LABEL: Record<RentalSide, string> = { front: "Front", back: "Back", left: "Left side", right: "Right side", odometer: "Odometer" };
export const STAGE_LABEL: Record<RentalStage, string> = { pickup: "Pick-up check", return: "Return check" };
/** Labels for the server's fixed checklist keys. Unknown keys fall back to the key itself. */
export const ITEM_LABEL: Record<string, string> = {
  tyres: "Tyres", brakes: "Brakes", lights: "Lights", horn: "Horn", mirrors: "Mirrors",
  indicators: "Indicators", body: "Body (scratches, dents)", seat: "Seat",
};
export const itemLabel = (k: string) => ITEM_LABEL[k] ?? k;

export interface CheckPhoto { side: RentalSide; taken_at: string; warnings: string[]; has_photo: boolean }

export interface RentalCheck {
  stage: RentalStage;
  state: "open" | "done";
  photos: CheckPhoto[];
  missing_sides: RentalSide[];
  items: Record<string, ItemState> | null;
  level_pct: number | null;
  odometer_km: number | null;
  note: string | null;
  done_at: string | null;
}

export interface RentalBill {
  job_id: string;
  service_name: string;
  requested_at: string;
  completed_at: string | null;
  price_final: string | number | null;
  paid: boolean;
  reimbursed_at: string | null;
}

export interface RentalComparison { new_problems: string[]; fixed: string[]; km_driven: number | null; level_change: number | null }

export interface Rental {
  id: string;
  state: "active" | "ended";
  vehicle_id: string | null;
  vehicle_number: string;
  shop_name: string;
  shop_phone: string | null;
  starts_at: string;
  return_by: string | null;
  ended_at: string | null;
  overdue: boolean;
  checks: { pickup: RentalCheck | null; return: RentalCheck | null };
  comparison: RentalComparison | null;
  bills: RentalBill[];
  bills_total: string | number;
  not_reimbursed_total: string | number;
  check_items: string[];
}

export interface RentalSummary {
  id: string;
  state: "active" | "ended";
  vehicle_number: string;
  shop_name: string;
  starts_at: string;
  return_by: string | null;
  ended_at: string | null;
}

export interface RentalStart { vehicle_id: string; shop_name: string; shop_phone?: string | null; return_by?: string | null }
export interface CheckSubmit { items: Record<string, ItemState>; level_pct?: number | null; odometer_km?: number | null; note?: string | null }

export const rentalsApi = {
  active: () => apiClient.get<{ rental: Rental | null }>("/rentals/active").then((r) => r.data.rental),
  list: (limit = 20) => apiClient.get<RentalSummary[]>(`/rentals?limit=${limit}`).then((r) => r.data),
  get: (id: string) => apiClient.get<Rental>(`/rentals/${id}`).then((r) => r.data),
  start: (body: RentalStart) => apiClient.post<Rental>("/rentals", body).then((r) => r.data),
  update: (id: string, body: Partial<Pick<RentalStart, "shop_name" | "shop_phone" | "return_by">>) =>
    apiClient.patch<Rental>(`/rentals/${id}`, body).then((r) => r.data),
  end: (id: string) => apiClient.post<Rental>(`/rentals/${id}/end`, {}).then((r) => r.data),
  submit: (id: string, stage: RentalStage, body: CheckSubmit) =>
    apiClient.post<Rental>(`/rentals/${id}/checks/${stage}/submit`, body).then((r) => r.data),
  photoUrl: (id: string, stage: RentalStage, side: RentalSide) =>
    apiClient.get<{ url: string; expires_in: number }>(`/rentals/${id}/checks/${stage}/photos/${side}/url`).then((r) => r.data.url),
  setReimbursed: (id: string, jobId: string, reimbursed: boolean) =>
    apiClient.put<Rental>(`/rentals/${id}/bills/${jobId}/reimbursed`, { reimbursed }).then((r) => r.data),

  /** Raw image bytes, like the Proof and hand-over photos: the server strips EXIF and hashes it. */
  async sendPhoto(id: string, stage: RentalStage, side: RentalSide, uri: string, send: typeof fetch = fetch): Promise<Rental> {
    const blob = await (await send(uri)).blob();
    const { token, activeProfile } = useAuthStore.getState();
    const headers: Record<string, string> = { "Content-Type": "image/jpeg", "X-Sahayak-Profile": String(activeProfile ?? "") };
    if (token) headers.Authorization = `Bearer ${token}`;
    const res = await send(`${API_BASE_URL}/rentals/${id}/checks/${stage}/photos/${side}`, { method: "POST", headers, body: blob });
    const body = await res.json().catch(() => null);
    if (!res.ok) {
      throw new ApiCodeError(res.status, body?.error?.code ?? `HTTP_${res.status}`, body?.error?.message ?? "Could not send the photo.");
    }
    return body.data as Rental;
  },
};

/** 404 RENTALS_DISABLED means the feature is switched off: the app hides every entry to it. */
export const isRentalsOff = (e: unknown) => errCode(e) === "RENTALS_DISABLED";

export function rentalErrorText(e: unknown): string {
  switch (errCode(e)) {
    case "RENTALS_DISABLED": return "Rented vehicles are not available yet.";
    case "RENTAL_NOT_FOUND": return "This rental was not found.";
    case "RENTAL_ALREADY_ACTIVE": return "You already have a rental going. End it first.";
    case "RENTAL_NOT_ACTIVE": return "This rental has ended, so it can no longer change.";
    case "RENTAL_CHECK_LOCKED": return "This check is already saved and cannot change.";
    case "RENTAL_CHECK_INCOMPLETE": return "Take all four photos first.";
    case "RENTAL_PHOTO_NOT_FOUND": return "This photo is no longer kept.";
    case "RENTAL_BILL_NOT_FOUND": return "This job is not a bill of this rental.";
    case "RENTAL_BAD_PHOTO": return "That photo could not be read. Take it again.";
    case "PROOF_PHOTO_TOO_LARGE": return "That photo is too large. Take it again.";
    case "ODOMETER_WENT_DOWN": return "The return reading cannot be below the pick-up reading.";
    case "VEHICLE_NOT_FOUND": return "That vehicle was not found. Pick another one.";
    case "VALIDATION_ERROR": return "Check the details and try again.";
    default: return "Could not save. Check your connection and try again.";
  }
}

// ─── Pure helpers (tested in tests/rentals.test.ts) ─────────────────────────────

/** "+919876543210" → "98765 43210" for display. */
export function formatShopPhone(p: string | null | undefined): string {
  if (!p) return "";
  const d = p.replace(/\D/g, "").slice(-10);
  return d.length === 10 ? `${d.slice(0, 5)} ${d.slice(5)}` : p;
}

/** What the user typed → what the server accepts, or null if it cannot be a mobile number. */
export function cleanPhoneInput(raw: string): string | null | "invalid" {
  const d = raw.replace(/\D/g, "");
  if (!d) return null;
  const ten = d.length === 12 && d.startsWith("91") ? d.slice(2) : d.length === 11 && d.startsWith("0") ? d.slice(1) : d;
  return /^[6-9]\d{9}$/.test(ten) ? ten : "invalid";
}

/** Return-time choices instead of a date picker: hours from now. */
export const RETURN_CHOICES: { label: string; hours: number | null }[] = [
  { label: "Not sure", hours: null },
  { label: "4 hours", hours: 4 },
  { label: "8 hours", hours: 8 },
  { label: "1 day", hours: 24 },
  { label: "2 days", hours: 48 },
  { label: "1 week", hours: 168 },
];

export const returnByFromHours = (hours: number | null, now: Date = new Date()): string | null =>
  hours == null ? null : new Date(now.getTime() + hours * 3_600_000).toISOString();

/** "Return in 3 h 20 min", "Return by now", "Overdue by 45 min". */
export function returnText(returnBy: string | null, now: Date = new Date()): string | null {
  if (!returnBy) return null;
  const ms = new Date(returnBy).getTime() - now.getTime();
  const mins = Math.round(Math.abs(ms) / 60_000);
  const span = mins >= 1440 ? `${Math.floor(mins / 1440)} d ${Math.floor((mins % 1440) / 60)} h`
    : mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} min`;
  if (mins === 0) return "Return now";
  return ms > 0 ? `Return in ${span}` : `Overdue by ${span}`;
}

/** The message the renter sends the shop when the vehicle breaks down. */
/** The breakdown sentence only when there is a breakdown, so "Message shop" on a fine day
 * is just a greeting. The live link is added when there is one. */
export function shopMessage(r: Pick<Rental, "shop_name" | "vehicle_number">, trackUrl?: string | null, brokeDown = !!trackUrl): string {
  const hello = `Hello ${r.shop_name}, this is about the vehicle ${r.vehicle_number} I rented from you.`;
  if (!brokeDown) return hello;
  const base = `${hello} It broke down and I have booked help on Sahayak.`;
  return trackUrl ? `${base} You can follow the help live here: ${trackUrl}` : base;
}

/** wa.me wants the number with the country code and no "+". */
export const whatsAppLink = (phone: string, text: string) =>
  `https://wa.me/${phone.replace(/\D/g, "")}?text=${encodeURIComponent(text)}`;

export const telLink = (phone: string) => `tel:${phone.replace(/[^\d+]/g, "")}`;

export const money = (v: string | number | null | undefined) => `₹${Math.round(Number(v ?? 0)).toLocaleString("en-IN")}`;

/** What the rental screen shows next, so the user always has one obvious step. */
export function nextStep(r: Rental): "pickup" | "riding" | "return" | "end" | "ended" {
  if (r.state === "ended") return "ended";
  if (r.checks.pickup?.state !== "done" && r.checks.return?.state !== "done") return "pickup";
  if (r.checks.return?.state === "done") return "end";
  if (r.checks.return && r.checks.return.photos.length > 0) return "return";
  return "riding";
}
