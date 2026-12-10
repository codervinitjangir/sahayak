// @vitest-environment jsdom
// Rented vehicle (ADR-068) against mocks of the HANDOFF section 34 API. The server decides
// locks, the comparison and the totals; the screen only shows them.
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({
  active: vi.fn(), list: vi.fn(), get: vi.fn(), start: vi.fn(), update: vi.fn(), end: vi.fn(), submit: vi.fn(),
  photoUrl: vi.fn(), setReimbursed: vi.fn(), sendPhoto: vi.fn(),
}));
vi.mock("../../src/services/api/rentals", async (orig) => {
  const real: any = await orig();
  return { ...real, rentalsApi: api };
});
const fleetMe = vi.hoisted(() => vi.fn(async () => ({ enabled: false, fleet: null, role: null })));
vi.mock("../../src/services/api/fleet", async (orig) => {
  const real: any = await orig();
  return { ...real, fleetApi: { me: fleetMe } };
});
const jobsApi = vi.hoisted(() => ({ getJob: vi.fn() }));
vi.mock("../../src/services/api/jobs", () => ({ jobsApi }));
const owner = vi.hoisted(() => ({ jobs: [] as any[], vehicles: [] as any[] }));
vi.mock("../../src/features/shared/ownerData", () => ({
  QK: { vehicles: ["vehicles"], jobs: ["jobs"] },
  useMyJobs: () => ({ data: owner.jobs, isLoading: false, isError: false, refetch: vi.fn() }),
  useMyVehicles: () => ({ data: owner.vehicles, isLoading: false, isError: false, refetch: vi.fn() }),
  isActiveStatus: (s: string) => !["completed", "cancelled", "no_match_found", "scheduled"].includes(s),
  formatWhen: (iso?: string | null) => (iso ? "10 Dec" : ""),
}));
vi.mock("expo-location", () => ({}));
vi.mock("../../src/features/account/FleetModal", () => ({ default: ({ visible }: any) => (visible ? <div>Fleet join</div> : null) }));
vi.mock("../../src/features/account/AddVehicleModal", () => ({ default: () => null }));
vi.mock("../../src/components/ui/ScreenHero", () => ({ default: ({ title }: any) => <h1>{title}</h1> }));
vi.mock("../../src/constants", () => ({ WEB_URL: "https://web.test", API_BASE_URL: "http://x" }));
const dialog = vi.fn();
vi.mock("../../src/components/ui/AppDialog", () => ({ showDialog: (...a: any[]) => dialog(...a) }));
const picker = vi.hoisted(() => ({
  requestCameraPermissionsAsync: vi.fn(async () => ({ granted: true })),
  launchCameraAsync: vi.fn(async () => ({ canceled: false, assets: [{ uri: "file:///r.jpg" }] })),
  launchImageLibraryAsync: vi.fn(),
}));
vi.mock("expo-image-picker", () => picker);
const nav = vi.hoisted(() => ({ navigate: vi.fn(), goBack: vi.fn(), push: vi.fn() }));
const route = vi.hoisted(() => ({ params: undefined as any }));
const focus = vi.hoisted(() => ({ cb: null as null | (() => void) }));
vi.mock("@react-navigation/native", () => ({ useNavigation: () => nav, useRoute: () => route, useFocusEffect: (cb: () => void) => { focus.cb = cb; } }));

import RentedScreen from "../../src/features/rental/RentedScreen";
import RentedHomeCard from "../../src/features/rental/RentedHomeCard";
import RentalShopPrompt, { shouldPromptRentalShop } from "../../src/features/rental/RentalShopPrompt";

const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const ITEMS = ["tyres", "brakes", "lights", "horn", "mirrors", "indicators", "body", "seat"];
const photo = (side: string, extra: any = {}) => ({ side, taken_at: "2026-12-10T09:00:00Z", warnings: [], has_photo: true, ...extra });
const chk = (stage: string, state: "open" | "done", sides: string[], extra: any = {}) => ({
  stage, state, photos: sides.map((s) => photo(s)), missing_sides: ["front", "back", "left", "right"].filter((s) => !sides.includes(s)),
  items: state === "done" ? Object.fromEntries(ITEMS.map((k) => [k, "ok"])) : null, level_pct: null, odometer_km: null, note: null,
  done_at: state === "done" ? "2026-12-10T09:05:00Z" : null, ...extra,
});
const rental = (over: any = {}) => ({
  id: "r1", state: "active", vehicle_id: "v1", vehicle_number: "KA01RN0001", shop_name: "Ravi Rentals", shop_phone: "+919876543210",
  starts_at: "2026-12-10T08:00:00Z", return_by: null, ended_at: null, overdue: false, checks: { pickup: null, return: null },
  comparison: null, bills: [], bills_total: "0", not_reimbursed_total: "0", check_items: ITEMS, ...over,
});
const off = { response: { status: 404, data: { error: { code: "RENTALS_DISABLED" } } } };

beforeEach(() => {
  vi.clearAllMocks();
  owner.jobs = [];
  owner.vehicles = [{ id: "v1", vehicle_number: "KA01RN0001", vehicle_type: "two_wheeler", make: "Honda", model: "Activa" }];
  route.params = undefined;
  api.list.mockResolvedValue([]);
});
afterEach(() => cleanup());

describe("Home entry", () => {
  it("hides itself while the feature is off", async () => {
    api.active.mockRejectedValue(off);
    const { container } = wrap(<RentedHomeCard />);
    await waitFor(() => expect(api.active).toHaveBeenCalled());
    await new Promise((r) => setTimeout(r, 20));
    expect(container.textContent).toBe("");
  });
  it("offers a start when nothing is rented, and shows the rental when one is", async () => {
    api.active.mockResolvedValue(null);
    wrap(<RentedHomeCard />);
    fireEvent.click(await screen.findByLabelText(/Rented a vehicle\?/));
    expect(nav.navigate).toHaveBeenCalledWith("Rented", undefined);
    cleanup();
    api.active.mockResolvedValue(rental({ overdue: true, return_by: "2020-01-01T00:00:00Z" }));
    wrap(<RentedHomeCard />);
    expect(await screen.findByText("Rented: KA01RN0001")).toBeTruthy();
    expect(screen.getByText("Do the pick-up check before you ride")).toBeTruthy();
    expect(screen.getByText(/Overdue by/)).toBeTruthy();
  });
});

describe("Start", () => {
  it("off: says so instead of showing a form", async () => {
    api.active.mockRejectedValue(off);
    wrap(<RentedScreen />);
    expect(await screen.findByText("Not available yet")).toBeTruthy();
  });
  it("fleets off: no Sahayak-code choice, since it could only say 'not switched on'", async () => {
    api.active.mockResolvedValue(null);
    wrap(<RentedScreen />);
    expect(await screen.findByLabelText(/The shop is not on Sahayak/)).toBeTruthy();
    await waitFor(() => expect(fleetMe).toHaveBeenCalled());
    expect(screen.queryByLabelText(/The shop gave me a Sahayak code/)).toBeNull();
  });
  it("fleets on: two choices; the Sahayak-code one opens the fleet join", async () => {
    fleetMe.mockResolvedValueOnce({ enabled: true, fleet: null, role: null } as any);
    api.active.mockResolvedValue(null);
    wrap(<RentedScreen />);
    fireEvent.click(await screen.findByLabelText(/The shop gave me a Sahayak code/));
    expect(screen.getByText("Fleet join")).toBeTruthy();
  });
  it("checks the form before sending and sends the cleaned values", async () => {
    api.active.mockResolvedValue(null);
    api.start.mockResolvedValue(rental());
    wrap(<RentedScreen />);
    fireEvent.click(await screen.findByLabelText(/The shop is not on Sahayak/));
    fireEvent.click(screen.getByText("Start rental"));
    expect(screen.getByText("Pick the rented vehicle.")).toBeTruthy();
    fireEvent.click(screen.getByText("KA01RN0001"));
    fireEvent.change(screen.getByLabelText("Shop name"), { target: { value: "Ravi Rentals" } });
    fireEvent.change(screen.getByLabelText("Shop's mobile number"), { target: { value: "12345" } });
    fireEvent.click(screen.getByText("Start rental"));
    expect(screen.getByText(/10-digit mobile number/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Shop's mobile number"), { target: { value: "+91 98765 43210" } });
    fireEvent.click(screen.getByText("Not sure"));
    fireEvent.click(screen.getByText("Start rental"));
    await waitFor(() => expect(api.start).toHaveBeenCalledWith({ vehicle_id: "v1", shop_name: "Ravi Rentals", shop_phone: "9876543210", return_by: null }));
  });
  it("shows the server's refusal in words", async () => {
    api.active.mockResolvedValue(null);
    api.start.mockRejectedValue({ response: { data: { error: { code: "RENTAL_ALREADY_ACTIVE" } } } });
    wrap(<RentedScreen />);
    fireEvent.click(await screen.findByLabelText(/The shop is not on Sahayak/));
    fireEvent.click(screen.getByText("KA01RN0001"));
    fireEvent.change(screen.getByLabelText("Shop name"), { target: { value: "Ravi" } });
    fireEvent.click(screen.getByText("Start rental"));
    expect(await screen.findByText("You already have a rental going. End it first.")).toBeTruthy();
  });
});

describe("An active rental", () => {
  it("takes a side photo with the camera, never the gallery, and shows what is missing", async () => {
    api.active.mockResolvedValue(rental({ checks: { pickup: chk("pickup", "open", ["front"]), return: null } }));
    const after = rental({ checks: { pickup: chk("pickup", "open", ["front", "back"]), return: null } });
    api.sendPhoto.mockResolvedValue(after);
    wrap(<RentedScreen />);
    expect(await screen.findByText("Take 3 more photos first")).toBeTruthy();
    api.active.mockResolvedValue(after);   // the refetch after a change sees the server's new state
    fireEvent.click(screen.getByLabelText("Back: take photo"));
    await waitFor(() => expect(api.sendPhoto).toHaveBeenCalledWith("r1", "pickup", "back", "file:///r.jpg"));
    expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(await screen.findByText("Take 2 more photos first")).toBeTruthy();
  });
  it("saves the check only after the user confirms, with the problems ticked", async () => {
    api.active.mockResolvedValue(rental({ checks: { pickup: chk("pickup", "open", ["front", "back", "left", "right", "odometer"]), return: null } }));
    api.submit.mockResolvedValue(rental({ checks: { pickup: chk("pickup", "done", ["front", "back", "left", "right"]), return: null } }));
    wrap(<RentedScreen />);
    await screen.findByText("Save pick-up check");
    const seatRow = screen.getByText("Seat").parentElement!;
    fireEvent.click(Array.from(seatRow.querySelectorAll("[role=button]")).find((b) => b.textContent === "Problem")!);
    fireEvent.change(screen.getByLabelText("Odometer in kilometres"), { target: { value: "12000" } });
    fireEvent.click(screen.getByText("Save pick-up check"));
    expect(api.submit).not.toHaveBeenCalled();
    const [, , buttons] = dialog.mock.calls.at(-1)!;
    buttons.find((b: any) => b.text === "Save").onPress();
    await waitFor(() => expect(api.submit).toHaveBeenCalled());
    const [, stage, body] = api.submit.mock.calls[0];
    expect(stage).toBe("pickup");
    expect(body.items.seat).toBe("problem");
    expect(body.items.tyres).toBe("ok");
    expect(body.odometer_km).toBe(12000);
  });
  it("a typed odometer reading asks for the odometer photo first", async () => {
    api.active.mockResolvedValue(rental({ checks: { pickup: chk("pickup", "open", ["front", "back", "left", "right"]), return: null } }));
    wrap(<RentedScreen />);
    expect(await screen.findByText("Save pick-up check")).toBeTruthy();
    expect(screen.getByLabelText("Odometer: take photo")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Odometer in kilometres"), { target: { value: "12000" } });
    expect(screen.getByText("Take 1 more photo first")).toBeTruthy();
  });
  it("View opens the photo inside the app, never the storage link in a browser", async () => {
    api.active.mockResolvedValue(rental({ checks: { pickup: chk("pickup", "done", ["front", "back", "left", "right"]), return: null } }));
    api.photoUrl.mockResolvedValue("https://storage.test/signed/front.jpg");
    const { Linking } = await import("react-native");
    const open = vi.spyOn(Linking, "openURL").mockResolvedValue(true as any);
    wrap(<RentedScreen />);
    fireEvent.click(await screen.findByLabelText("Front: tap to view"));
    await waitFor(() => expect(api.photoUrl).toHaveBeenCalledWith("r1", "pickup", "front"));
    expect(await screen.findByLabelText("Pick-up check: Front photo")).toBeTruthy();
    expect(open).not.toHaveBeenCalled();
    fireEvent.click(screen.getByLabelText("Close photo"));
    await waitFor(() => expect(screen.queryByLabelText("Pick-up check: Front photo")).toBeNull());
  });
  it("coming back to the screen reloads it, so a new bill shows at once", async () => {
    api.active.mockResolvedValue(rental());
    wrap(<RentedScreen />);
    await screen.findByText("Get breakdown help");
    const before = api.active.mock.calls.length;
    focus.cb?.();   // the first focus is the mount, which already loaded
    expect(api.active.mock.calls.length).toBe(before);
    focus.cb?.();
    await waitFor(() => expect(api.active.mock.calls.length).toBe(before + 1));
  });
  it("a saved check shows its photos as View, not Retake", async () => {
    api.active.mockResolvedValue(rental({ checks: { pickup: chk("pickup", "done", ["front", "back", "left", "right"]), return: null } }));
    wrap(<RentedScreen />);
    expect(await screen.findByLabelText("Front: tap to view")).toBeTruthy();
    expect(screen.getByText("Everything was OK.")).toBeTruthy();
  });
  it("breakdown help opens the request flow with this vehicle picked", async () => {
    api.active.mockResolvedValue(rental());
    wrap(<RentedScreen />);
    fireEvent.click(await screen.findByText("Get breakdown help"));
    expect(nav.navigate).toHaveBeenCalledWith("OwnerFlow", { initialStep: "service_select", vehicleId: "v1" });
  });
  it("bills: totals from the server and a paid-back toggle", async () => {
    const bill = { job_id: "j1", service_name: "Puncture", requested_at: "2026-12-10T09:00:00Z", completed_at: null, price_final: "350", paid: true, reimbursed_at: null };
    api.active.mockResolvedValue(rental({ bills: [bill], bills_total: "350", not_reimbursed_total: "350" }));
    const after = rental({ bills: [{ ...bill, reimbursed_at: "x" }], bills_total: "350", not_reimbursed_total: "0" });
    api.setReimbursed.mockResolvedValue(after);
    wrap(<RentedScreen />);
    expect(await screen.findByText("Total ₹350 · shop still owes you ₹350")).toBeTruthy();
    api.active.mockResolvedValue(after);
    fireEvent.click(screen.getByText("Not paid back"));
    await waitFor(() => expect(api.setReimbursed).toHaveBeenCalledWith("r1", "j1", true));
    expect(await screen.findByText("Total ₹350 · shop still owes you ₹0")).toBeTruthy();
  });
  it("comparison is shown as the server computed it, with the caveat", async () => {
    api.active.mockResolvedValue(rental({
      checks: { pickup: chk("pickup", "done", ["front", "back", "left", "right"]), return: chk("return", "done", ["front", "back", "left", "right"]) },
      comparison: { new_problems: ["brakes"], fixed: [], km_driven: 85, level_change: -45 },
    }));
    wrap(<RentedScreen />);
    expect(await screen.findByText("New since pick-up: Brakes")).toBeTruthy();
    expect(screen.getByText("Driven 85 km")).toBeTruthy();
    expect(screen.getByText("This is your own record, not the shop's agreement.")).toBeTruthy();
  });
  it("ending warns when there is no return check", async () => {
    api.active.mockResolvedValue(rental());
    api.end.mockResolvedValue(rental({ state: "ended", ended_at: "2026-12-10T12:00:00Z" }));
    wrap(<RentedScreen />);
    fireEvent.click(await screen.findByText("End rental"));
    const [title, message, buttons] = dialog.mock.calls.at(-1)!;
    expect(title).toBe("End this rental?");
    expect(message).toMatch(/not done the return check/);
    buttons.find((b: any) => b.text === "End rental").onPress();
    await waitFor(() => expect(api.end).toHaveBeenCalledWith("r1"));
  });
  it("an ended rental opened from history is read-only", async () => {
    route.params = { rentalId: "r1" };
    api.get.mockResolvedValue(rental({ state: "ended", ended_at: "2026-12-10T12:00:00Z", checks: { pickup: chk("pickup", "done", ["front"]), return: null } }));
    wrap(<RentedScreen />);
    expect(await screen.findByText("Ended")).toBeTruthy();
    expect(screen.queryByText("End rental")).toBeNull();
    expect(screen.queryByText("Get breakdown help")).toBeNull();
    expect(screen.queryByLabelText(/take photo/)).toBeNull();
  });
});

describe("Tell the rental shop", () => {
  it("prompts only for a live job on the rented vehicle", () => {
    const r = rental() as any;
    expect(shouldPromptRentalShop(r, "partner_en_route", "j1", "v1")).toBe(true);
    expect(shouldPromptRentalShop(r, "partner_en_route", "j1", "v2")).toBe(false);
    expect(shouldPromptRentalShop(r, "completed", "j1", "v1")).toBe(false);
    expect(shouldPromptRentalShop({ ...r, state: "ended" }, "assigned", "j1", "v1")).toBe(false);
    expect(shouldPromptRentalShop(null, "assigned", "j1", "v1")).toBe(false);
  });
  it("renders nothing while the feature is off", async () => {
    api.active.mockRejectedValue(off);
    const { container } = wrap(<RentalShopPrompt jobId="j2" shareToken="t" status="assigned" vehicleId="v1" />);
    await waitFor(() => expect(api.active).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });
  it("offers WhatsApp to the shop for the rented vehicle", async () => {
    api.active.mockResolvedValue(rental());
    wrap(<RentalShopPrompt jobId="j3" shareToken="t" status="assigned" vehicleId="v1" />);
    expect(await screen.findByText("Tell Ravi Rentals?")).toBeTruthy();
    expect(screen.getByText("WhatsApp the shop")).toBeTruthy();
  });
});
