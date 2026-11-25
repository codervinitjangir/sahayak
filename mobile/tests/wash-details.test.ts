import { describe, expect, it } from "vitest";
import { EMPTY_WASH, washNote, withWashNote } from "../src/features/jobs/washDetails";

describe("car wash details (ADR-061)", () => {
  it("writes only what the owner answered", () => {
    expect(washNote(EMPTY_WASH)).toBe("");
    expect(washNote({ water: "no", power: "yes", size: "suv" })).toBe(
      "Wash details: Water tap at the spot: No · Power socket: Yes · Size: SUV or MUV.");
    expect(washNote({ water: "unsure", power: null, size: null })).toBe("Wash details: Water tap at the spot: Not sure.");
  });
  it("leaves car size out for a two-wheeler and keeps the owner's own notes", () => {
    expect(washNote({ water: null, power: null, size: "sedan" }, true)).toBe("");
    expect(withWashNote("  gate code 42 ", { water: "yes", power: null, size: null })).toBe(
      "Wash details: Water tap at the spot: Yes.\ngate code 42");
    expect(withWashNote("", EMPTY_WASH)).toBe("");
  });
});
