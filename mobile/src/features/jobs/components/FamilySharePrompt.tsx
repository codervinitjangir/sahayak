// ─── "Let someone follow this" prompt ───────────────────────────────────────
// Once a partner is on the way, the owner is asked once per job whether to send
// the live tracking link to family. The same link SafetyActions shares; this
// only puts it in front of the owner at the moment it is most useful. Dismissal
// is kept in memory for the app session, so it never nags on every poll.
import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors, Radius, Spacing, Typography } from "../../../constants/theme";
import { shareTracking } from "../../../components/ui/SafetyActions";

const answered = new Set<string>();

export const shouldPromptFamilyShare = (status: string | undefined, jobId?: string, token?: string | null): boolean =>
  Boolean(jobId && token && (status === "assigned" || status === "partner_en_route") && !answered.has(jobId));

export default function FamilySharePrompt({ jobId, shareToken, status }: { jobId?: string; shareToken?: string | null; status?: string }) {
  const [, rerender] = useState(0);
  if (!shouldPromptFamilyShare(status, jobId, shareToken)) return null;
  const close = () => { answered.add(jobId!); rerender((n) => n + 1); };
  const share = async () => {
    try { await shareTracking(jobId!, shareToken!); } finally { close(); }
  };
  return (
    <View style={styles.card} accessibilityRole="summary">
      <Ionicons name="people-outline" size={24} color={Colors.brand700} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.title}>Let family follow your rescue?</Text>
        <Text style={styles.body}>Send them a live link showing where your partner is. It stops working when the job ends.</Text>
        <View style={styles.actions}>
          <Pressable onPress={share} accessibilityRole="button" accessibilityLabel="Share live tracking with family" style={styles.primary}>
            <Text style={styles.primaryText}>Share link</Text>
          </Pressable>
          <Pressable onPress={close} accessibilityRole="button" accessibilityLabel="Not now" style={styles.ghost}>
            <Text style={styles.ghostText}>Not now</Text>
          </Pressable>
        </View>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", gap: Spacing.md, padding: Spacing.base, borderRadius: Radius.xl, backgroundColor: Colors.brand700Muted, borderWidth: 1, borderColor: Colors.border },
  title: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  body: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.medium, color: Colors.textSecondary },
  actions: { flexDirection: "row", gap: Spacing.sm, marginTop: Spacing.sm },
  primary: { minHeight: 48, paddingHorizontal: Spacing.base, borderRadius: Radius.full, backgroundColor: Colors.brand700, alignItems: "center", justifyContent: "center" },
  primaryText: { color: "#fff", fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.semiBold },
  ghost: { minHeight: 48, paddingHorizontal: Spacing.base, alignItems: "center", justifyContent: "center" },
  ghostText: { color: Colors.brand700, fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.semiBold },
});
