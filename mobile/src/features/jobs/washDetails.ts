// ─── Car wash: what the washer needs to know before coming (ADR-061) ────────
// Water and a power socket decide whether the washer brings a tank and a
// generator; the car's size decides how long the slot needs. The answers go
// into the job's notes, which the partner already reads on the offer, so no
// new field crosses the API.

export type Answer = "yes" | "no" | "unsure";
export type CarSize = "hatchback" | "sedan" | "suv";

export interface WashAnswers {
  water: Answer | null;
  power: Answer | null;
  size: CarSize | null;
}

export const EMPTY_WASH: WashAnswers = { water: null, power: null, size: null };

export const ANSWER_LABEL: Record<Answer, string> = { yes: "Yes", no: "No", unsure: "Not sure" };
export const SIZE_LABEL: Record<CarSize, string> = { hatchback: "Hatchback", sedan: "Sedan", suv: "SUV or MUV" };

/** One line the washer reads. Unanswered questions are left out, not guessed. */
export function washNote(a: WashAnswers, twoWheeler = false): string {
  const parts: string[] = [];
  if (a.water) parts.push(`Water tap at the spot: ${ANSWER_LABEL[a.water]}`);
  if (a.power) parts.push(`Power socket: ${ANSWER_LABEL[a.power]}`);
  if (!twoWheeler && a.size) parts.push(`Size: ${SIZE_LABEL[a.size]}`);
  return parts.length ? `Wash details: ${parts.join(" · ")}.` : "";
}

/** The notes the owner typed, with the wash line in front (never duplicated). */
export function withWashNote(notes: string, a: WashAnswers, twoWheeler = false): string {
  const line = washNote(a, twoWheeler);
  const rest = notes.trim();
  return [line, rest].filter(Boolean).join("\n");
}
