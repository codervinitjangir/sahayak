import { describe, expect, it, vi, beforeEach } from "vitest";

const rn = vi.hoisted(() => {
  const listeners: Record<string, (() => void)[]> = {};
  return {
    listeners,
    focused: null as object | null,
    visible: false,
    Keyboard: {
      isVisible: () => rn.visible,
      dismiss: vi.fn(),
      addListener: vi.fn((evt: string, cb: () => void) => {
        (listeners[evt] ??= []).push(cb);
        return { remove: () => { listeners[evt] = listeners[evt].filter((f) => f !== cb); } };
      }),
    },
    blur: vi.fn(),
  };
});
vi.mock("react-native", () => ({
  Platform: { OS: "android" },
  Keyboard: rn.Keyboard,
  TextInput: { State: { currentlyFocusedInput: () => rn.focused, blurTextInput: (f: object) => rn.blur(f) } },
}));

import { closeKeyboard, keyboardStillUp } from "../src/hooks/useKeyboardHeight";
describe("stale keyboard height (owner sheet after sending)", () => {
  it("a missed hide event with no focused field is not a keyboard", () => {
    // Keyboard.isVisible() still says true: it is the cached last event.
    expect(keyboardStillUp(true, false)).toBe(false);
  });
  it("a real keyboard over a focused field stays", () => {
    expect(keyboardStillUp(true, true)).toBe(true);
  });
  it("a delivered hide event clears it", () => {
    expect(keyboardStillUp(false, true)).toBe(false);
    expect(keyboardStillUp(false, false)).toBe(false);
  });
});

describe("closeKeyboard (partner start code left the screen short)", () => {
  beforeEach(() => {
    vi.useRealTimers();
    rn.focused = null;
    rn.visible = false;
    rn.blur.mockClear();
    rn.Keyboard.dismiss.mockClear();
    for (const k of Object.keys(rn.listeners)) delete rn.listeners[k];
  });
  it("nothing open: resolves at once and touches nothing", async () => {
    await closeKeyboard();
    expect(rn.Keyboard.dismiss).not.toHaveBeenCalled();
  });
  it("blurs the focused field and waits for the hide event", async () => {
    const field = {};
    rn.focused = field;
    rn.visible = true;
    let resolved = false;
    const p = closeKeyboard(5000).then(() => { resolved = true; });
    expect(rn.blur).toHaveBeenCalledWith(field);
    expect(rn.Keyboard.dismiss).toHaveBeenCalled();
    await Promise.resolve();
    expect(resolved).toBe(false);          // the field must still exist until the keyboard is gone
    rn.listeners.keyboardDidHide.forEach((f) => f());
    await p;
    expect(resolved).toBe(true);
    expect(rn.listeners.keyboardDidHide).toHaveLength(0);
  });
  it("a hide event that never comes does not block: gives up after the timeout", async () => {
    vi.useFakeTimers();
    rn.focused = {};
    const p = closeKeyboard(500);
    vi.advanceTimersByTime(500);
    await p;
    expect(rn.listeners.keyboardDidHide).toHaveLength(0);
  });
});
