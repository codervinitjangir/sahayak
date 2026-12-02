// @vitest-environment jsdom
// UI-PLAN-NEXT U1 (vehicle history), U3 (service due) and U4 (manager desk) on mobile,
// U2 (rental hand-over), against mocks of the HANDOFF section 33 API. The server decides badges,
// due flags, membership and whether a hand-over photo counts.
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const hist = vi.hoisted(() => ({ page: vi.fn(), photoUrl: vi.fn() }));
vi.mock("../../src/services/api/vehicleHistory", async (orig) => {
  const real: any = await orig();
  return { ...real, vehicleHistoryApi: hist };
});
const vehicles = vi.hoisted(() => ({ updateVehicle: vi.fn() }));
vi.mock("../../src/services/api/vehicles", async (orig) => {
  const real: any = await orig();
  return { ...real, vehiclesApi: { ...real.vehiclesApi, ...vehicles } };
});
const fleet = vi.hoisted(() => ({ me: vi.fn() }));
const ho = vi.hoisted(() => ({ list: vi.fn(), start: vi.fn(), code: vi.fn(), cancel: vi.fn(), photoUrl: vi.fn(), sendPhoto: vi.fn() }));
const mgr = vi.hoisted(() => ({
  jobs: vi.fn(), job: vi.fn(), report: vi.fn(), members: vi.fn(), newCode: vi.fn(), setProofRequired: vi.fn(),
  setRole: vi.fn(), removeMember: vi.fn(), review: vi.fn(), override: vi.fn(),
}));
vi.mock("../../src/services/api/fleet", async (orig) => {
  const real: any = await orig();
  return { ...real, fleetApi: fleet, fleetManagerApi: mgr, handoverApi: ho };
});
const safe = vi.hoisted(() => ({ decidePrice: vi.fn(), photoUrl: vi.fn() }));
vi.mock("../../src/services/api/safeguards", async (orig) => {
  const real: any = await orig();
  return { ...real, safeguardsApi: safe };
});
const jobs = vi.hoisted(() => ({ data: [] as any[] }));
vi.mock("../../src/features/shared/ownerData", () => ({
  QK: { vehicles: ["vehicles"], jobs: ["jobs"] },
  useMyJobs: () => ({ data: jobs.data, isLoading: false, isError: false, refetch: vi.fn() }),
}));
vi.mock("../../src/constants", () => ({ WEB_URL: "", API_BASE_URL: "http://x" }));
const dialog = vi.fn();
vi.mock("../../src/components/ui/AppDialog", () => ({ showDialog: (...a: any[]) => dialog(...a) }));
const picker = vi.hoisted(() => ({
  requestCameraPermissionsAsync: vi.fn(async () => ({ granted: true })),
  launchCameraAsync: vi.fn(async () => ({ canceled: false, assets: [{ uri: "file:///h.jpg" }] })),
  launchImageLibraryAsync: vi.fn(),
}));
vi.mock("expo-image-picker", () => picker);
vi.mock("expo-keep-awake", () => ({ useKeepAwake: vi.fn() }));
const nav = vi.hoisted(() => ({ navigate: vi.fn(), goBack: vi.fn() }));
vi.mock("@react-navigation/native", () => ({ useNavigation: () => nav }));

import VehicleHistoryModal from "../../src/features/account/VehicleHistoryModal";
import EditVehicleModal from "../../src/features/account/EditVehicleModal";
import FleetManagerScreen from "../../src/features/fleet/FleetManagerScreen";
import { validateService } from "../../src/services/api/vehicleHistory";
import { RiderHandoverCard, returnPairs } from "../../src/features/fleet/Handover";
import { routeForNotification } from "../../src/services/notificationMeta";

const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const vehicle = { id: "v1", vehicle_number: "KA01AB1234", make: "Honda", model: "Activa", odometer_km: 18250, service_interval_km: 3000,
  last_service_km: 15000, next_service_km: 18000, service_due: true };
const repair = (id: string, proof: string, extra: any = {}) => ({
  kind: "repair", job_id: id, service_name: "Puncture", status: "completed", at: "2026-11-20T09:00:00Z",
  completed_at: "2026-11-20T10:00:00Z", partner_name: "Ravi (Ravi Auto Works)", price_estimate: "400", price_final: "450", is_fleet_job: true,
  proof, photos: proof === "proven" ? [{ stage: "before", photo_id: "p1" }, { stage: "after", photo_id: "p2" }] : [],
  ...extra,
});
const page = (items: any[], next_before: string | null = null) => ({ vehicle, viewer: "owner", items, next_before });
const notFound = { response: { status: 404, data: { error: { code: "VEHICLE_NOT_FOUND", message: "Vehicle not found" } } } };

beforeEach(() => {
  vi.clearAllMocks();
  jobs.data = [];
  ho.list.mockRejectedValue({ response: { status: 404, data: { error: { code: "FLEET_DISABLED" } } } });
  mgr.members.mockResolvedValue([]);
});
afterEach(() => cleanup());

describe("VehicleHistoryModal (U1)", () => {
  it("shows rows with the three badge states, the service-due badge and the photos", async () => {
    hist.page.mockResolvedValue(page([
      repair("j1", "proven"), repair("j2", "not_proven"), repair("j3", "not_required", { service_name: "Battery" }),
      { kind: "handover_in", handover_id: "h1", at: "2026-11-19T08:00:00Z", status: "done", rider_name: "Arun", odometer_km: 18100,
        proof: "proven", photos: [], has_photo: true },
    ]));
    hist.photoUrl.mockImplementation(async (r: any) => `https://x/${r.photoId ?? r.handoverId}.jpg`);
    wrap(<VehicleHistoryModal vehicle={vehicle} onClose={() => {}} />);
    expect((await screen.findAllByText("Proven")).length).toBe(2);
    expect(screen.getByText("Not proven")).toBeTruthy();
    expect(screen.getAllByText(/^(Proven|Not proven)$/)).toHaveLength(3);
    expect(screen.getByText("Service due")).toBeTruthy();
    expect(screen.getByText("Next service at 18,000 km")).toBeTruthy();
    expect(screen.getByText("Returned")).toBeTruthy();
    expect(screen.getByText(/18,100 km/)).toBeTruthy();
    expect(screen.getAllByText("₹450").length).toBeGreaterThan(0);
    expect(screen.getAllByTestId("history-row")).toHaveLength(4);
    fireEvent.click(screen.getByText("See 2 photos"));
    expect(await screen.findByLabelText("Before photo")).toBeTruthy();
    expect(hist.photoUrl).toHaveBeenCalledWith({ label: "Before", jobId: "j1", photoId: "p1" });
    expect(hist.page).toHaveBeenCalledWith("owner", "v1", null);
  });

  it("a photo that cannot open says so (90-day delete)", async () => {
    hist.page.mockResolvedValue(page([repair("j1", "proven")]));
    hist.photoUrl.mockRejectedValue(new Error("gone"));
    wrap(<VehicleHistoryModal vehicle={vehicle} onClose={() => {}} />);
    fireEvent.click(await screen.findByText("See 2 photos"));
    expect((await screen.findAllByText(/Photos are deleted 90 days after the job/)).length).toBe(2);
  });

  it("no Service due badge when the server says null (not enough numbers)", async () => {
    hist.page.mockResolvedValue({ ...page([]), vehicle: { ...vehicle, service_due: null } });
    wrap(<VehicleHistoryModal vehicle={vehicle} onClose={() => {}} />);
    expect(await screen.findByText("No repairs or hand-overs yet.")).toBeTruthy();
    expect(screen.queryByText("Service due")).toBeNull();
  });

  it("pages with Load more using next_before", async () => {
    hist.page
      .mockResolvedValueOnce(page([repair("j1", "proven")], "2026-11-20T10:00:00Z"))
      .mockResolvedValueOnce(page([repair("j2", "not_proven", { service_name: "Chain" })]));
    wrap(<VehicleHistoryModal vehicle={vehicle} onClose={() => {}} />);
    fireEvent.click(await screen.findByText("Load more"));
    expect(await screen.findByText("Chain")).toBeTruthy();
    expect(hist.page).toHaveBeenLastCalledWith("owner", "v1", "2026-11-20T10:00:00Z");
    expect(screen.queryByText("Load more")).toBeNull();
  });

  it("shows only the final price, never an estimate on a cancelled job", async () => {
    hist.page.mockResolvedValue(page([repair("j1", "not_required", { status: "cancelled", price_final: null, price_estimate: "1499" })]));
    wrap(<VehicleHistoryModal vehicle={vehicle} onClose={() => {}} />);
    expect(await screen.findByText(/cancelled/)).toBeTruthy();
    expect(screen.queryByText(/1,499/)).toBeNull();
  });

  it("shows the empty state", async () => {
    hist.page.mockResolvedValue(page([]));
    wrap(<VehicleHistoryModal vehicle={vehicle} onClose={() => {}} />);
    expect(await screen.findByText("No repairs or hand-overs yet.")).toBeTruthy();
  });

  it("owner: falls back to finished jobs while the endpoint is not deployed", async () => {
    hist.page.mockRejectedValue(notFound);
    jobs.data = [{ id: "j9", vehicle_id: "v1", status: "completed", service_name: "Battery jump", completed_at: "2026-11-01T10:00:00Z", price_final: 300 }];
    wrap(<VehicleHistoryModal vehicle={vehicle} onClose={() => {}} />);
    expect(await screen.findByText("Battery jump")).toBeTruthy();
    expect(screen.queryByText("Proven")).toBeNull();
  });

  it("fleet: a 404 says not available (no fallback, no leak)", async () => {
    hist.page.mockRejectedValue(notFound);
    wrap(<VehicleHistoryModal vehicle={{ id: "v2" }} scope="fleet" onClose={() => {}} />);
    expect(await screen.findByText("This vehicle's history is not available.")).toBeTruthy();
    expect(hist.page).toHaveBeenCalledWith("fleet", "v2", null);
  });
});

describe("service fields (U3)", () => {
  const mine = { id: "v1", user_id: "u", make: "Honda", model: "Activa", vehicle_number: "KA01AB1234", vehicle_type: "two_wheeler", created_at: "", odometer_km: 1000, service_interval_km: null } as any;

  it("validates whole km, no going down, and the 500-20000 range", () => {
    expect(validateService("1.5", "", null).odometer).toMatch(/whole/);
    expect(validateService("900", "", 1000).odometer).toMatch(/cannot go below/);
    expect(validateService("", "499", null).interval).toMatch(/between 500/i);
    expect(validateService("1200", "3000", 1000)).toEqual({});
  });

  it("blocks a bad interval, then sends only the changed fields", async () => {
    vehicles.updateVehicle.mockResolvedValue({});
    wrap(<EditVehicleModal vehicle={mine} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Service every … km"), { target: { value: "100" } });
    fireEvent.click(screen.getByText("Save changes"));
    expect(await screen.findByText(/between 500/i)).toBeTruthy();
    expect(vehicles.updateVehicle).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Service every … km"), { target: { value: "3000" } });
    fireEvent.change(screen.getByLabelText("Odometer (km)"), { target: { value: "1500" } });
    fireEvent.click(screen.getByText("Save changes"));
    await waitFor(() => expect(vehicles.updateVehicle).toHaveBeenCalledWith("v1", { odometer_km: 1500, service_interval_km: 3000 }));
  });

  it("shows ODOMETER_WENT_DOWN from the server", async () => {
    vehicles.updateVehicle.mockRejectedValue({ response: { status: 422, data: { error: { code: "ODOMETER_WENT_DOWN", message: "x" } } } });
    wrap(<EditVehicleModal vehicle={{ ...mine, odometer_km: null }} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Odometer (km)"), { target: { value: "50" } });
    fireEvent.click(screen.getByText("Save changes"));
    expect(await screen.findByText("The reading cannot go below the last one saved.")).toBeTruthy();
  });

  it("Mark serviced sends the reading as last_service_km", async () => {
    vehicles.updateVehicle.mockResolvedValue({});
    wrap(<EditVehicleModal vehicle={{ ...mine, service_interval_km: 3000, last_service_km: 0, next_service_km: 3000 }} onClose={() => {}} />);
    expect(screen.getByText("Last serviced at 0 km · Next service at 3,000 km")).toBeTruthy();
    fireEvent.change(screen.getByLabelText("Odometer (km)"), { target: { value: "3100" } });
    fireEvent.click(screen.getByText("Mark serviced"));
    await waitFor(() => expect(vehicles.updateVehicle).toHaveBeenCalledWith("v1", { odometer_km: 3100, last_service_km: 3100 }));
  });

  it("Mark serviced needs a reading first", async () => {
    wrap(<EditVehicleModal vehicle={{ ...mine, odometer_km: null }} onClose={() => {}} />);
    fireEvent.click(screen.getByText("Mark serviced"));
    expect(await screen.findByText("Enter the odometer reading first.")).toBeTruthy();
    expect(vehicles.updateVehicle).not.toHaveBeenCalled();
  });
});

describe("FleetManagerScreen (U4)", () => {
  const me = { enabled: true, proof_enabled: true, fleet: { id: "f1", name: "Speedy Riders", join_code: "AB2CD3EF", proof_required: true }, role: "manager", vehicle_id: null };
  const job = {
    id: "j1", status: "in_progress", service_name: "Puncture", vehicle_number: "KA01FL0001", rider_name: "Ravi", rider_phone: "+919000000001",
    partner_name: "Manju", address: "MG Road", issue: null, price_estimate: "200", price_final: null, requested_at: "2026-12-01T06:00:00Z",
    accepted_at: "2026-12-01T06:05:00Z", started_at: "2026-12-01T06:30:00Z", completed_at: null, cancelled_at: null,
    price_waiting: true, proof: "needs_review", needs_you: true,
  };
  const proof = { job_id: "j1", required: true, state: "waiting", viewer: "manager", fleet_name: "Speedy Riders", next_stage: "before", can_send_now: false, attempts: [], override_reason: null, override_at: null };

  it("tells a rider this is for managers", async () => {
    fleet.me.mockResolvedValue({ ...me, role: "rider" });
    wrap(<FleetManagerScreen />);
    expect(await screen.findByText("Only fleet managers see this")).toBeTruthy();
  });

  it("lists live breakdowns; the detail approves a price and needs a reason to skip proof", async () => {
    fleet.me.mockResolvedValue(me);
    mgr.jobs.mockResolvedValue({ items: [job], has_more: false });
    mgr.job.mockResolvedValue({ job, timeline: [{ status: "requested", at: job.requested_at }], price_allowed_max: "300", proof,
      revisions: [{ id: "r1", proposed_amount: "450", reason: "Tube torn", status: "pending", created_at: "" }] });
    safe.decidePrice.mockResolvedValue({});
    mgr.override.mockResolvedValue(proof);
    wrap(<FleetManagerScreen />);
    expect(await screen.findByText("Price waiting")).toBeTruthy();
    expect(screen.getByText("Check photo")).toBeTruthy();
    fireEvent.click(screen.getByLabelText(/KA01FL0001, Puncture, Ravi/));
    expect(await screen.findByText("The mechanic asks for ₹450 (estimate ₹200)")).toBeTruthy();
    fireEvent.click(screen.getByText("Approve"));
    await waitFor(() => expect(safe.decidePrice).toHaveBeenCalledWith("j1", "r1", true));
    expect(screen.queryByText("Vehicle history")).toBeNull(); // no member with this plate

    fireEvent.click(screen.getByText("Photos not possible? Continue without proof"));
    fireEvent.click(screen.getByText("Continue without proof"));
    expect(await screen.findByText("Write why, in a few words.")).toBeTruthy();
    expect(mgr.override).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Why continue without proof?"), { target: { value: "rider phone broken" } });
    fireEvent.click(screen.getByText("Continue without proof"));
    await waitFor(() => expect(mgr.override).toHaveBeenCalledWith("j1", "rider phone broken"));
  });

  it("People: join code, service due and a History link per member vehicle", async () => {
    fleet.me.mockResolvedValue(me);
    mgr.jobs.mockResolvedValue({ items: [], has_more: false });
    mgr.members.mockResolvedValue([
      { id: "m1", role: "rider", name: "Arun", phone: "+919000000002", vehicle_number: "KA01FL0001", vehicle_name: "Ola S1", vehicle_id: "v1", service_due: true, joined_at: "", is_me: false },
      { id: "m2", role: "manager", name: "Me", phone: "+919000000003", vehicle_number: null, vehicle_name: null, joined_at: "", is_me: true },
    ]);
    hist.page.mockResolvedValue(page([]));
    wrap(<FleetManagerScreen />);
    fireEvent.click(await screen.findByText("People"));
    expect(await screen.findByText("Arun")).toBeTruthy();
    expect(screen.getByTestId("join-code").textContent).toBe("AB2CD3EF");
    expect(screen.getAllByText("Service due")).toHaveLength(1);
    fireEvent.click(screen.getByLabelText("History of KA01FL0001"));
    await waitFor(() => expect(hist.page).toHaveBeenCalledWith("fleet", "v1", null));
  });

  it("Report: switches the period", async () => {
    fleet.me.mockResolvedValue(me);
    mgr.jobs.mockResolvedValue({ items: [], has_more: false });
    const t = { count: 2, median_min: 30, slowest_min: 50 };
    mgr.report.mockResolvedValue({ days: 30, breakdowns: 4, completed: 3, cancelled: 1, no_mechanic: 0, live: 0, to_accept: t, to_start: t, to_fixed: t,
      total_cost: "900", average_cost: "300", repeat_vehicles: [], proven: 2, not_proven: 1, photos_refused: 0, truncated: false, note: "India time." });
    wrap(<FleetManagerScreen />);
    fireEvent.click(await screen.findByText("Report"));
    expect(await screen.findByText("Breakdowns reported")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText("7 days")); });
    await waitFor(() => expect(mgr.report).toHaveBeenLastCalledWith(7));
  });

  it("fleet_* notifications open the desk", () => {
    expect(routeForNotification("owner", "fleet_price_waiting", null)).toEqual({ name: "FleetManager" });
  });

  it("job detail opens Vehicle history through the member with that plate", async () => {
    fleet.me.mockResolvedValue(me);
    mgr.jobs.mockResolvedValue({ items: [job], has_more: false });
    mgr.job.mockResolvedValue({ job, timeline: [], price_allowed_max: null, proof, revisions: [] });
    mgr.members.mockResolvedValue([{ id: "m1", role: "rider", name: "Ravi", phone: "+91", vehicle_number: "KA01FL0001", vehicle_name: null, vehicle_id: "v9", joined_at: "", is_me: false }]);
    hist.page.mockResolvedValue(page([]));
    wrap(<FleetManagerScreen />);
    fireEvent.click(await screen.findByLabelText(/KA01FL0001, Puncture, Ravi/));
    fireEvent.click(await screen.findByText("Vehicle history"));
    await waitFor(() => expect(hist.page).toHaveBeenCalledWith("fleet", "v9", null));
  });
});

describe("rental hand-over (U2)", () => {
  const me = { enabled: true, proof_enabled: true, fleet: { id: "f1", name: "Speedy Riders", join_code: "AB2CD3EF", proof_required: true }, role: "manager", vehicle_id: null };
  const arun = { id: "m1", role: "rider", name: "Arun", phone: "+919000000002", vehicle_number: "KA01FL0001", vehicle_name: "Ola S1", vehicle_id: "v1", service_due: false, joined_at: "", is_me: false };
  const h = (o: any = {}) => ({ id: "h1", member_id: "m1", rider_name: "Arun", vehicle_id: "v1", vehicle_number: "KA01FL0001", direction: "out", state: "open",
    started_at: "2026-12-01T06:00:00Z", done_at: null, odometer_km: null, note: null, warnings: [], tries: 0, has_photo: false, viewer: "manager", can_show_code: false, ...o });
  const people = async () => {
    fleet.me.mockResolvedValue(me);
    mgr.jobs.mockResolvedValue({ items: [], has_more: false });
    mgr.members.mockResolvedValue([arun]);
    wrap(<FleetManagerScreen />);
    fireEvent.click(await screen.findByText("People"));
    await screen.findByText("Arun");
  };

  it("hides Hand out / Take back when hand-overs are off", async () => {
    await people();
    expect(screen.queryByText("Hand out")).toBeNull();
  });

  it("starts both directions for the rider", async () => {
    ho.list.mockResolvedValue({ items: [], proof_enabled: true });
    ho.start.mockResolvedValue(h());
    await people();
    fireEvent.click(await screen.findByLabelText("Hand out KA01FL0001 to Arun"));
    await waitFor(() => expect(ho.start).toHaveBeenCalledWith("m1", "out"));
    await waitFor(() => { // the buttons stay disabled until the first start has finished
      fireEvent.click(screen.getByLabelText("Take back KA01FL0001 from Arun"));
      expect(ho.start).toHaveBeenCalledWith("m1", "in");
    });
    expect(ho.start).toHaveBeenCalledTimes(2);
  });

  it("shows HANDOVER_ALREADY_OPEN in words", async () => {
    ho.list.mockResolvedValue({ items: [], proof_enabled: true });
    ho.start.mockRejectedValue({ response: { status: 409, data: { error: { code: "HANDOVER_ALREADY_OPEN", message: "x" } } } });
    await people();
    fireEvent.click(await screen.findByLabelText("Hand out KA01FL0001 to Arun"));
    expect(await screen.findByText("A hand-over is already open for this rider. Finish or cancel it first.")).toBeTruthy();
  });

  it("an open hand-over: camera photo refused, then accepted with the reading", async () => {
    ho.list.mockResolvedValue({ items: [h()], proof_enabled: true });
    ho.sendPhoto
      .mockResolvedValueOnce({ accepted: false, result: "no_code", message: "The code is not in the photo. Take it again.", warnings: [], handover: h({ tries: 1 }) })
      .mockResolvedValueOnce({ accepted: true, result: "ok", message: "Hand-out recorded.", warnings: ["Photo is a little dark."], handover: h({ state: "done" }) });
    await people();
    expect(await screen.findByTestId("open-handover")).toBeTruthy();
    expect(screen.queryByLabelText("Hand out KA01FL0001 to Arun")).toBeNull(); // one open at a time
    fireEvent.click(screen.getByText("Take photo"));
    expect(await screen.findByText("The code is not in the photo. Take it again.")).toBeTruthy();
    expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
    fireEvent.change(screen.getByLabelText("Odometer in kilometres, optional"), { target: { value: "18250" } });
    fireEvent.click(screen.getByText("Take photo"));
    expect(await screen.findByText("Hand-out recorded.")).toBeTruthy();
    expect(screen.getByText("Photo is a little dark.")).toBeTruthy();
    expect(ho.sendPhoto).toHaveBeenLastCalledWith("h1", "file:///h.jpg", 18250, null);
  });

  it("cancel asks first", async () => {
    ho.list.mockResolvedValue({ items: [h({ direction: "in" })], proof_enabled: true });
    ho.cancel.mockResolvedValue(h({ state: "cancelled" }));
    await people();
    fireEvent.click(await screen.findByText("Cancel"));
    expect(dialog.mock.calls[0][0]).toBe("Cancel this return?");
    await act(async () => { await dialog.mock.calls[0][2][1].onPress(); });
    expect(ho.cancel).toHaveBeenCalledWith("h1");
  });

  it("after Take back the out and in photos show side by side", async () => {
    const out = h({ id: "o1", state: "done", done_at: "2026-12-01T07:00:00Z", has_photo: true, odometer_km: 18000 });
    const back = h({ id: "i1", direction: "in", state: "done", done_at: "2026-12-02T07:00:00Z", has_photo: true, odometer_km: 18120 });
    expect(returnPairs([back, out] as any).map((p) => [p.out.id, p.in.id])).toEqual([["o1", "i1"]]);
    ho.list.mockResolvedValue({ items: [back, out], proof_enabled: true });
    ho.photoUrl.mockImplementation(async (id: string) => `https://x/${id}.jpg`);
    await people();
    expect(await screen.findByTestId("handover-pair")).toBeTruthy();
    expect(await screen.findByLabelText("Handed out photo")).toBeTruthy();
    expect(await screen.findByLabelText("Returned photo")).toBeTruthy();
    expect(screen.getByText(/18,120 km/)).toBeTruthy();
  });

  it("rider: shows the live code while open, and drops it at once on a failed refresh", async () => {
    fleet.me.mockResolvedValue({ ...me, role: "rider", vehicle_id: "v1" });
    ho.list.mockResolvedValue({ items: [h({ viewer: "rider", can_show_code: true })], proof_enabled: true });
    ho.code.mockResolvedValueOnce({ qr: "data:image/png;base64,AAA", refresh_in: 0.05 }).mockRejectedValue(new Error("offline"));
    wrap(<RiderHandoverCard />);
    expect(await screen.findByText("Show this to the owner. Hold your phone beside the scooter.")).toBeTruthy();
    expect(ho.list).toHaveBeenCalledWith(true);
    expect(await screen.findByText("No connection. Trying again.", {}, { timeout: 2000 })).toBeTruthy();
    expect(screen.queryByLabelText(/Live hand-over code/)).toBeNull();
  });

  it("rider: nothing when no hand-over is open, and managers never poll it", async () => {
    fleet.me.mockResolvedValue({ ...me, role: "rider" });
    ho.list.mockResolvedValue({ items: [], proof_enabled: true });
    const first = wrap(<RiderHandoverCard />);
    await waitFor(() => expect(ho.list).toHaveBeenCalled());
    expect(first.container.textContent).toBe("");
    cleanup();
    ho.list.mockClear();
    fleet.me.mockResolvedValue(me);
    wrap(<RiderHandoverCard />);
    await waitFor(() => expect(fleet.me).toHaveBeenCalledTimes(2));
    expect(ho.list).not.toHaveBeenCalled();
  });
});