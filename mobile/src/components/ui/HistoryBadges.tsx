import React from "react";
import { View, Text, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors, Radius, Spacing, Typography } from "../../constants/theme";
import type { ProofState } from "../../services/api/fleet";

// Status = icon + word + colour (DESIGN-SYSTEM §8). Both badges show only what the server sent.

export function BadgePill({ icon, text, color, bg }: { icon: React.ComponentProps<typeof Ionicons>["name"]; text: string; color: string; bg: string }) {
  return (
    <View style={[styles.pill, { backgroundColor: bg }]} accessible accessibilityLabel={text}>
      <Ionicons name={icon} size={14} color={color} />
      <Text style={[styles.text, { color }]}>{text}</Text>
    </View>
  );
}

/** Green "Proven", amber "Not proven", nothing when proof was not required. */
export function HistoryProofBadge({ state }: { state: ProofState }) {
  if (state === "proven") return <BadgePill icon="shield-checkmark" text="Proven" color={Colors.success} bg={Colors.successLight} />;
  if (state === "not_proven") return <BadgePill icon="alert-circle" text="Not proven" color={Colors.warning} bg={Colors.warningLight} />;
  return null;
}

/** Only when the server says due (true); null = not enough numbers, nothing shown. */
export function ServiceDueBadge({ due }: { due?: boolean | null }) {
  return due === true ? <BadgePill icon="speedometer-outline" text="Service due" color={Colors.warning} bg={Colors.warningLight} /> : null;
}

/** A live fleet job's proof, same words as web ProofBadge. Nothing when not required. */
export function JobProofBadge({ state }: { state: ProofState }) {
  switch (state) {
    case "proven": return <BadgePill icon="shield-checkmark" text="Proven" color={Colors.success} bg={Colors.successLight} />;
    case "not_proven": return <BadgePill icon="alert-circle" text="Not proven" color={Colors.error} bg={Colors.errorLight} />;
    case "needs_review": return <BadgePill icon="warning" text="Check photo" color={Colors.warning} bg={Colors.warningLight} />;
    case "waiting": return <BadgePill icon="camera-outline" text="Waiting for photos" color={Colors.textSecondary} bg={Colors.borderLight} />;
    default: return null;
  }
}

const styles = StyleSheet.create({
  pill: { flexDirection: "row", alignItems: "center", gap: 4, alignSelf: "flex-start", paddingHorizontal: Spacing.sm, paddingVertical: 3, borderRadius: Radius.full },
  text: { fontSize: Typography.fontSize.xs, fontFamily: Typography.fontFamily.semiBold },
});
