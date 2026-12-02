// @vitest-environment jsdom
// Sahayak Fleet and Proof on mobile (UI plan M1-M4): the mechanic's photo answers,
// the rider's live code (refresh, and removal on failure), joining a fleet, price wording.
import React from "react";
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { render, screen, fireEvent, waitFor, cleanup, act } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const api = vi.hoisted(() => ({
  proof: vi.fn(), proofCode: vi.fn(), sendPhoto: vi.fn(), join: vi.fn(), setVehicle: vi.fn(), leave: vi.fn(), me: vi.fn(),
}));
vi.mock("../../src/services/api/fleet", async (orig) => {
  const real: any = await orig();
  return { ...real, fleetApi: api };
});
const picker = vi.hoisted(() => ({
  requestCameraPermissionsAsync: vi.fn(async () => ({ granted: true })),
  launchCameraAsync: vi.fn(async () => ({ canceled: false, assets: [{ uri: "file:///p.jpg" }] })),
  launchImageLibraryAsync: vi.fn(),
}));
vi.mock("expo-image-picker", () => picker);
const awake = vi.hoisted(() => vi.fn());
vi.mock("expo-keep-awake", () => ({ useKeepAwake: awake }));
const dialog = vi.fn();
vi.mock("../../src/components/ui/AppDialog", () => ({ showDialog: (...a: any[]) => dialog(...a) }));
vi.mock("../../src/constants", () => ({ WEB_URL: "", API_BASE_URL: "http://x" }));
const nav = vi.hoisted(() => ({ navigate: vi.fn(), goBack: vi.fn() }));
vi.mock("@react-navigation/native", () => ({ useNavigation: () => nav }));

import PartnerProofCard from "../../src/features/partner/components/PartnerProofCard";
import RiderProofCard from "../../src/components/ui/RiderProofCard";
import FleetModal from "../../src/features/account/FleetModal";
import { allowedHint } from "../../src/features/partner/components/PartnerJobSafeguards";

const wrap = (ui: React.ReactElement) =>
  render(<QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>{ui}</QueryClientProvider>);

const proof = (over: any = {}) => ({
  job_id: "j1", required: true, state: "waiting", viewer: "partner", fleet_name: "Zip Riders",
  next_stage: "before", can_send_now: true, attempts: [], override_reason: null, override_at: null, ...over,
});
const attempt = (over: any = {}) => ({ id: "a1", stage: "before", result: "ACCEPTED", message: "Accepted.", warnings: [], review: "none", review_note: null, photo_id: "p1", created_at: "", ...over });
const apiError = (code: string, message = "server says no") => ({ response: { data: { error: { code, message } } } });

beforeEach(() => vi.clearAllMocks());
afterEach(() => { cleanup(); vi.useRealTimers(); });

describe("PartnerProofCard (M3)", () => {
  it("renders nothing on an ordinary job", async () => {
    api.proof.mockResolvedValue(proof({ required: false }));
    const { container } = wrap(<PartnerProofCard jobId="j1" />);
    await waitFor(() => expect(api.proof).toHaveBeenCalled());
    expect(container.textContent).toBe("");
  });

  it("uses the camera only and shows a refused photo's message", async () => {
    api.proof.mockResolvedValue(proof());
    api.sendPhoto.mockResolvedValue({ accepted: false, attempt: attempt({ result: "TOO_CLOSE", message: "Too close. Step back." }), proof: proof() });
    wrap(<PartnerProofCard jobId="j1" />);
    fireEvent.click(await screen.findByText("Take before photo"));
    expect(await screen.findByText("Too close. Step back.")).toBeTruthy();
    expect(picker.launchCameraAsync).toHaveBeenCalled();
    expect(picker.launchImageLibraryAsync).not.toHaveBeenCalled();
    expect(api.sendPhoto).toHaveBeenCalledWith("j1", "before", "file:///p.jpg");
  });

  it("says the manager will look when an accepted photo has warnings", async () => {
    api.proof.mockResolvedValue(proof());
    api.sendPhoto.mockResolvedValue({ accepted: true, attempt: attempt({ warnings: ["Blurry"] }), proof: proof({ next_stage: "after", can_send_now: false }) });
    wrap(<PartnerProofCard jobId="j1" />);
    fireEvent.click(await screen.findByText("Take before photo"));
    expect(await screen.findByText("Photo received. The fleet manager will look at it.")).toBeTruthy();
  });

  it("shows the accepted message", async () => {
    api.proof.mockResolvedValue(proof());
    api.sendPhoto.mockResolvedValue({ accepted: true, attempt: attempt({ message: "Before photo accepted." }), proof: proof({ next_stage: "after", can_send_now: false }) });
    wrap(<PartnerProofCard jobId="j1" />);
    fireEvent.click(await screen.findByText("Take before photo"));
    expect(await screen.findByText("Before photo accepted.")).toBeTruthy();
  });

  it("maps too many tries to calling the manager", async () => {
    api.proof.mockResolvedValue(proof());
    api.sendPhoto.mockRejectedValue(apiError("PROOF_TOO_MANY_TRIES"));
    wrap(<PartnerProofCard jobId="j1" />);
    fireEvent.click(await screen.findByText("Take before photo"));
    expect(await screen.findByText("Too many tries. Call the fleet manager.")).toBeTruthy();
  });
});

describe("RiderProofCard (M2)", () => {
  it("shows the code, keeps the screen awake, and asks again after refresh_in", async () => {
    api.proof.mockResolvedValue(proof({ viewer: "owner" }));
    api.proofCode.mockResolvedValue({ stage: "before", qr: "data:image/png;base64,AAA", refresh_in: 1 });
    wrap(<RiderProofCard jobId="j1" />);
    expect(await screen.findByLabelText("Live code for the before photo")).toBeTruthy();
    expect(awake).toHaveBeenCalled();
    await waitFor(() => expect(api.proofCode).toHaveBeenCalledTimes(2), { timeout: 2500 });
  });

  it("removes the old code at once when a refresh fails", async () => {
    api.proof.mockResolvedValue(proof({ viewer: "owner" }));
    api.proofCode
      .mockResolvedValueOnce({ stage: "before", qr: "data:image/png;base64,AAA", refresh_in: 1 })
      .mockRejectedValue(new Error("offline"));
    wrap(<RiderProofCard jobId="j1" />);
    expect(await screen.findByLabelText("Live code for the before photo")).toBeTruthy();
    expect(await screen.findByText(/No connection. Trying again./, {}, { timeout: 2500 })).toBeTruthy();
    expect(screen.queryByLabelText("Live code for the before photo")).toBeNull();
  });

  it("asks for no code before the step is open, and says when both photos are done", async () => {
    api.proof.mockResolvedValue(proof({ viewer: "owner", next_stage: "after", can_send_now: false }));
    wrap(<RiderProofCard jobId="j1" />);
    expect(await screen.findByText(/Give your start code first/)).toBeTruthy();
    expect(api.proofCode).not.toHaveBeenCalled();
    cleanup();
    api.proof.mockResolvedValue(proof({ viewer: "owner", state: "proven", next_stage: null, can_send_now: false }));
    wrap(<RiderProofCard jobId="j1" />);
    expect(await screen.findByText("Both photos are done. You can put your phone away.")).toBeTruthy();
  });
});

describe("FleetModal (M1)", () => {
  const vehicles = [{ id: "v1", user_id: "u", make: "Ather", model: "450", vehicle_number: "KA01AB1234", vehicle_type: "two_wheeler", created_at: "" }] as any;
  const off = { enabled: true, proof_enabled: true, fleet: null, role: null, vehicle_id: null };

  it.each([
    ["FLEET_CODE_INVALID", "No fleet has this code."],
    ["FLEET_ALREADY_MEMBER", "You are already in a fleet. Leave it first."],
    ["FLEET_FULL", "This fleet is full. Ask your manager."],
    ["VEHICLE_NOT_FOUND", "That vehicle was not found. Pick another one."],
  ])("shows %s as a plain message", async (code, text) => {
    api.join.mockRejectedValue(apiError(code));
    wrap(<FleetModal visible fleet={off} vehicles={vehicles} onClose={() => {}} />);
    fireEvent.change(screen.getByLabelText("Fleet code"), { target: { value: "abcd-1234" } });
    fireEvent.click(screen.getByText("Join fleet"));
    expect(await screen.findByText(text)).toBeTruthy();
    expect(api.join).toHaveBeenCalledWith("abcd-1234", "v1");
  });

  it("shows the fleet name and the privacy line once joined, and leaves after a confirm", async () => {
    const joined = { ...off, fleet: { id: "f", name: "Zip Riders", join_code: null, proof_required: true }, role: "rider", vehicle_id: "v1" } as any;
    wrap(<FleetModal visible fleet={joined} vehicles={vehicles} onClose={() => {}} />);
    expect(screen.getByText("You ride for Zip Riders")).toBeTruthy();
    expect(screen.getByText(/Your manager will see breakdowns of this vehicle only/)).toBeTruthy();
    fireEvent.click(screen.getByText("Leave fleet"));
    const buttons = dialog.mock.calls[0][2];
    api.leave.mockResolvedValue(off);
    await act(async () => { await buttons[1].onPress(); });
    expect(api.leave).toHaveBeenCalled();
  });
});

describe("FleetModal: manager entry (U4)", () => {
  it("offers the fleet desk to a manager only", async () => {
    const vehicles = [] as any;
    const fleet = { id: "f", name: "Zip Riders", join_code: "AB2CD3EF", proof_required: true };
    const onClose = vi.fn();
    const { unmount } = wrap(<FleetModal visible fleet={{ enabled: true, proof_enabled: true, fleet, role: "manager", vehicle_id: null } as any} vehicles={vehicles} onClose={onClose} />);
    fireEvent.click(screen.getByText("Open fleet desk"));
    expect(onClose).toHaveBeenCalled();
    expect(nav.navigate).toHaveBeenCalledWith("FleetManager");
    unmount();
    wrap(<FleetModal visible fleet={{ enabled: true, proof_enabled: true, fleet, role: "rider", vehicle_id: null } as any} vehicles={vehicles} onClose={onClose} />);
    expect(screen.queryByText("Open fleet desk")).toBeNull();
  });
});

describe("price wording (M4)", () => {
  it("names the fleet manager on a fleet job", () => {
    expect(allowedHint({ price_allowed_max: 500, price_decided_by: "fleet_manager" } as any)).toBe(
      "You can charge up to ₹500 without asking. Above that, ask the fleet manager first."
    );
    expect(allowedHint({ price_allowed_max: 500 } as any)).toContain("ask the owner first");
  });
});
