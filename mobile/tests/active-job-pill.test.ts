import { describe, expect, it, vi } from "vitest";

vi.mock("../src/constants/theme", () => ({ ServiceConfig: {} }));

import { activeJobPill } from "../src/features/partner/partnerFormat";

describe("partner job pill", () => {
  it("never says 'On the way' once the job is cancelled or finished", () => {
    expect(activeJobPill("cancelled", "en_route").label).toBe("Job cancelled");
    expect(activeJobPill("completed", "in_progress").label).toBe("Job completed");
  });
  it("follows the step while the job is live", () => {
    expect(activeJobPill("partner_en_route", "en_route").label).toBe("On the way to pickup");
    expect(activeJobPill("partner_en_route", "arrived").label).toBe("Arrived at pickup");
    expect(activeJobPill("in_progress", "in_progress").label).toBe("Service in progress");
  });
});
