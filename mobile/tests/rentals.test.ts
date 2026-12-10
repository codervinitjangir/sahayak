// Rented vehicles (ADR-068, HANDOFF §34): the pure helpers and the raw-photo transport.
import { describe, expect, it, vi } from "vitest";

const client = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), patch: vi.fn(), put: vi.fn() }));
vi.mock("../src/services/api/client", () => ({ apiClient: client }));
vi.mock("../src/constants", () => ({ API_BASE_URL: "http://api.test/api/v1", WEB_URL: "" }));
vi.mock("../src/store/authStore", () => ({ useAuthStore: { getState: () => ({ token: "tok", activeProfile: "user" }) } }));

import {
  cleanPhoneInput, formatShopPhone, isRentalsOff, money, nextStep, rentalErrorText, rentalsApi, returnByFromHours,
  returnText, shopMessage, telLink, whatsAppLink, type Rental,
} from "../src/services/api/rentals";

const NOW = new Date("2026-12-10T10:00:00Z");
const check = (state: "open" | "done", photos = 4) => ({
  stage: "pickup", state, photos: Array.from({ length: photos }, () => ({ side: "front", taken_at: "", warnings: [], has_photo: true })),
  missing_sides: [], items: null, level_pct: null, odometer_km: null, note: null, done_at: state === "done" ? "x" : null,
}) as any;
const rental = (over: Partial<Rental> = {}): Rental => ({
  id: "r1", state: "active", vehicle_id: "v1", vehicle_number: "KA01AB1234", shop_name: "Ravi Rentals", shop_phone: "+919876543210",
  starts_at: "2026-12-10T08:00:00Z", return_by: null, ended_at: null, overdue: false, checks: { pickup: null, return: null },
  comparison: null, bills: [], bills_total: "0", not_reimbursed_total: "0", check_items: ["tyres"], ...over,
});

describe("shop phone", () => {
  it("accepts the ways people type a mobile number and refuses the rest", () => {
    expect(cleanPhoneInput("98765 43210")).toBe("9876543210");
    expect(cleanPhoneInput("+91 98765-43210")).toBe("9876543210");
    expect(cleanPhoneInput("09876543210")).toBe("9876543210");
    expect(cleanPhoneInput("")).toBeNull();
    expect(cleanPhoneInput("12345")).toBe("invalid");
    expect(cleanPhoneInput("5876543210")).toBe("invalid");
  });
  it("shows the stored number in two groups and builds call and WhatsApp links", () => {
    expect(formatShopPhone("+919876543210")).toBe("98765 43210");
    expect(formatShopPhone(null)).toBe("");
    expect(telLink("+91 98765 43210")).toBe("tel:+919876543210");
    expect(whatsAppLink("+919876543210", "Hi & bye")).toBe("https://wa.me/919876543210?text=Hi%20%26%20bye");
  });
});

describe("return time", () => {
  it("turns a choice into an ISO time, or none", () => {
    expect(returnByFromHours(null, NOW)).toBeNull();
    expect(returnByFromHours(4, NOW)).toBe("2026-12-10T14:00:00.000Z");
  });
  it("counts down, then counts how late", () => {
    expect(returnText(null, NOW)).toBeNull();
    expect(returnText("2026-12-10T13:20:00Z", NOW)).toBe("Return in 3 h 20 min");
    expect(returnText("2026-12-10T10:30:00Z", NOW)).toBe("Return in 30 min");
    expect(returnText("2026-12-12T12:00:00Z", NOW)).toBe("Return in 2 d 2 h");
    expect(returnText("2026-12-10T09:15:00Z", NOW)).toBe("Overdue by 45 min");
    expect(returnText("2026-12-10T10:00:10Z", NOW)).toBe("Return now");
  });
});

describe("message to the shop", () => {
  it("names the shop and the vehicle, and adds the live link only when there is one", () => {
    const r = rental();
    expect(shopMessage(r)).toMatch(/^Hello Ravi Rentals, .*KA01AB1234/);
    expect(shopMessage(r)).not.toMatch(/broke down|http/);   // no breakdown claimed on a fine day
    expect(shopMessage(r, null, true)).toMatch(/broke down and I have booked help on Sahayak\.$/);
    expect(shopMessage(r, "https://sahayak.test/track/j1?t=abc")).toMatch(/follow the help live here: https:\/\/sahayak\.test\/track\/j1\?t=abc$/);
  });
});

describe("next step", () => {
  it("walks pick-up → riding → return → end → ended", () => {
    expect(nextStep(rental())).toBe("pickup");
    expect(nextStep(rental({ checks: { pickup: check("open", 2), return: null } }))).toBe("pickup");
    expect(nextStep(rental({ checks: { pickup: check("done"), return: null } }))).toBe("riding");
    expect(nextStep(rental({ checks: { pickup: check("done"), return: check("open", 1) } }))).toBe("return");
    expect(nextStep(rental({ checks: { pickup: check("done"), return: check("done") } }))).toBe("end");
    expect(nextStep(rental({ checks: { pickup: null, return: check("done") } }))).toBe("end");
    expect(nextStep(rental({ state: "ended" }))).toBe("ended");
  });
});

describe("errors", () => {
  const err = (code: string) => ({ response: { data: { error: { code } } } });
  it("tells the switch being off apart from a failure", () => {
    expect(isRentalsOff(err("RENTALS_DISABLED"))).toBe(true);
    expect(isRentalsOff(err("RENTAL_NOT_FOUND"))).toBe(false);
    expect(isRentalsOff(new Error("network"))).toBe(false);
  });
  it("has words for every rental code and a fallback", () => {
    for (const c of ["RENTAL_ALREADY_ACTIVE", "RENTAL_NOT_ACTIVE", "RENTAL_CHECK_LOCKED", "RENTAL_CHECK_INCOMPLETE",
      "RENTAL_PHOTO_NOT_FOUND", "RENTAL_BILL_NOT_FOUND", "RENTAL_BAD_PHOTO", "ODOMETER_WENT_DOWN"]) {
      expect(rentalErrorText(err(c))).not.toMatch(/connection/);
    }
    expect(rentalErrorText(new Error("x"))).toMatch(/connection/);
  });
  it("formats rupees without paise", () => {
    expect(money("850.00")).toBe("₹850");
    expect(money(null)).toBe("₹0");
  });
});

describe("API paths", () => {
  it("calls the HANDOFF §34 routes", async () => {
    client.get.mockResolvedValue({ data: { rental: null } });
    expect(await rentalsApi.active()).toBeNull();
    expect(client.get).toHaveBeenCalledWith("/rentals/active");
    client.put.mockResolvedValue({ data: rental() });
    await rentalsApi.setReimbursed("r1", "j1", true);
    expect(client.put).toHaveBeenCalledWith("/rentals/r1/bills/j1/reimbursed", { reimbursed: true });
    client.post.mockResolvedValue({ data: rental() });
    await rentalsApi.submit("r1", "return", { items: { tyres: "ok" } });
    expect(client.post).toHaveBeenCalledWith("/rentals/r1/checks/return/submit", { items: { tyres: "ok" } });
  });

  it("sends a photo as raw JPEG bytes with the token and profile headers", async () => {
    const blob = new Blob(["jpeg"]);
    const send = vi.fn(async (url: string, init?: any) => {
      if (!init) return { blob: async () => blob } as any;
      return { ok: true, json: async () => ({ data: rental({ id: "r9" }) }) } as any;
    });
    const out = await rentalsApi.sendPhoto("r1", "pickup", "left", "file:///p.jpg", send as any);
    expect(out.id).toBe("r9");
    const [url, init] = send.mock.calls[1];
    expect(url).toBe("http://api.test/api/v1/rentals/r1/checks/pickup/photos/left");
    expect(init.method).toBe("POST");
    expect(init.body).toBe(blob);
    expect(init.headers).toMatchObject({ "Content-Type": "image/jpeg", Authorization: "Bearer tok", "X-Sahayak-Profile": "user" });
  });

  it("turns a refused photo into an error carrying the server's code", async () => {
    const send = vi.fn(async (_u: string, init?: any) => init
      ? ({ ok: false, status: 409, json: async () => ({ error: { code: "RENTAL_CHECK_LOCKED", message: "locked" } }) } as any)
      : ({ blob: async () => new Blob(["x"]) } as any));
    await expect(rentalsApi.sendPhoto("r1", "pickup", "front", "file:///p.jpg", send as any)).rejects.toSatisfy(
      (e: any) => rentalErrorText(e) === "This check is already saved and cannot change.");
  });
});
