import { describe, expect, it } from "vitest";
import { formatPhone } from "../src/utils/formatPhone";

describe("formatPhone", () => {
  it("groups an Indian number", () => {
    expect(formatPhone("+919000000901")).toBe("+91 90000 00901");
    expect(formatPhone("9000000901")).toBe("+91 90000 00901");
  });
  it("leaves other shapes alone", () => {
    expect(formatPhone("+14155550100")).toBe("+14155550100");
    expect(formatPhone(undefined)).toBe("");
  });
});
