import { describe, expect, it, vi } from "vitest";

vi.mock("../src/services/api/client", () => ({ apiClient: {} }));

import { REQUEST_STATUS, requestProblem, type ServiceRequestItem } from "../src/services/api/serviceRequests";

const req = (name: string, status: ServiceRequestItem["status"] = "pending"): ServiceRequestItem => ({
  id: name, name, status, created_at: "2026-11-22T10:00:00Z",
});

describe("skill requests (ADR-059)", () => {
  it("mirrors the server's rules before sending", () => {
    expect(requestProblem("AC", [])).toMatch(/at least 3/);
    expect(requestProblem("x".repeat(61), [])).toMatch(/under 60/);
    expect(requestProblem(" car  ac repair ", [req("Car AC repair")])).toMatch(/already asked/);
    expect(requestProblem("Denting", [req("a1x"), req("b2x"), req("c3x")])).toMatch(/at most 3/);
    expect(requestProblem("Denting", [req("a1x", "approved"), req("b2x", "rejected"), req("c3x")])).toBeNull();
  });
  it("labels every status with words, not colour alone", () => {
    expect(REQUEST_STATUS.pending.label).toBe("Waiting for review");
    expect(REQUEST_STATUS.approved.label).toMatch(/Approved/);
    expect(REQUEST_STATUS.rejected.label).toBe("Not approved");
  });
});
