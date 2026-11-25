import { describe, expect, it, vi } from "vitest";

vi.mock("react-native", () => ({ Share: { share: vi.fn() }, Linking: {}, StyleSheet: { create: (s: unknown) => s }, Platform: { OS: "android", select: (o: any) => o.android ?? o.default } }));
vi.mock("expo-location", () => ({}));
vi.mock("@expo/vector-icons", () => ({ Ionicons: () => null }));

import { historySummary, vehicleHistory } from "../src/features/account/vehicleHistory";
import { trackingUrl } from "../src/components/ui/SafetyActions";
import type { BackendJob } from "../src/services/api/jobs";

const job = (id: string, vehicle_id: string, status: string, completed_at?: string): BackendJob =>
  ({ id, vehicle_id, status, service_name: "Flat tyre", completed_at, requested_at: "2026-11-01T10:00:00Z", price_final: 450 } as unknown as BackendJob);

describe("vehicle service history", () => {
  it("lists only finished work on that vehicle, newest first", () => {
    const jobs = [
      job("a", "v1", "completed", "2026-10-02T10:00:00Z"),
      job("b", "v1", "cancelled"),
      job("c", "v2", "completed", "2026-11-05T10:00:00Z"),
      job("d", "v1", "completed", "2026-11-03T10:00:00Z"),
    ];
    expect(vehicleHistory(jobs, "v1").map((e) => e.id)).toEqual(["d", "a"]);
    expect(historySummary(vehicleHistory(jobs, "v1"))).toMatch(/^2 services · last on 3 Nov 2026$/);
    expect(historySummary([])).toBe("No completed service yet");
  });
});

describe("family share", () => {
  it("builds the public tracking link with the share token escaped", () => {
    expect(trackingUrl("j1", "a+b/c")).toMatch(/\/track\/j1\?t=a%2Bb%2Fc$/);
  });
});
