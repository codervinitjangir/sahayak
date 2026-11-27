import { useLayoutEffect } from "react";
import { StatusBar } from "react-native";

/**
 * Dark status-bar icons while a light full-screen modal is open.
 * Android modals copy the screen's status-bar style when they open, so a
 * <StatusBar> rendered inside the modal is too late: set it before it shows.
 */
export function useDarkStatusBar(active: boolean) {
  useLayoutEffect(() => {
    if (!active) return;
    const entry = StatusBar.pushStackEntry({ barStyle: "dark-content", animated: true });
    return () => StatusBar.popStackEntry(entry);
  }, [active]);
}
