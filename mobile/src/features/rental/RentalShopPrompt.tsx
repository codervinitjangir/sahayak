// "Tell the rental shop" (ADR-068). When help is booked for a vehicle the user is renting,
// offer to send the shop the live tracking link from the user's own WhatsApp or share sheet.
// Sahayak sends no SMS itself. Shown once per job per app session, like FamilySharePrompt.
import React, { useState } from "react";
import { View, Text, Pressable, StyleSheet, Linking, Share } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { Colors, Radius, Spacing, Typography } from "../../constants/theme";
import { trackingUrl } from "../../components/ui/SafetyActions";
import { shopMessage, whatsAppLink, type Rental } from "../../services/api/rentals";
import { useActiveRental } from "./useRental";

const answered = new Set<string>();
const LIVE = new Set(["assigned", "partner_en_route", "in_progress"]);

export const shouldPromptRentalShop = (rental: Rental | null | undefined, status?: string, jobId?: string, vehicleId?: string | null): boolean =>
  Boolean(rental && rental.state === "active" && jobId && status && LIVE.has(status) && vehicleId && rental.vehicle_id === vehicleId
    && !answered.has(jobId));

export default function RentalShopPrompt({ jobId, shareToken, status, vehicleId }:
  { jobId?: string; shareToken?: string | null; status?: string; vehicleId?: string | null }) {
  const [, rerender] = useState(0);
  const q = useActiveRental(Boolean(jobId && vehicleId));
  const rental = q.data;
  if (!shouldPromptRentalShop(rental, status, jobId, vehicleId)) return null;
  const close = () => { answered.add(jobId!); rerender((n) => n + 1); };
  const text = shopMessage(rental!, shareToken ? trackingUrl(jobId!, shareToken) : null, true);
  const send = async () => {
    try {
      if (rental!.shop_phone) {
        try { await Linking.openURL(whatsAppLink(rental!.shop_phone, text)); return; } catch { /* share sheet below */ }
      }
      await Share.share({ message: text });
    } finally { close(); }
  };
  return (
    <View style={styles.card} accessibilityRole="summary">
      <Ionicons name="key-outline" size={24} color={Colors.brand700} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.title}>Tell {rental!.shop_name}?</Text>
        <Text style={styles.body}>This is a rented vehicle. Send the shop a live link to follow the help. It stops working when the job ends.</Text>
        <View style={styles.actions}>
          <Pressable onPress={() => void send()} accessibilityRole="button" accessibilityLabel={`Send ${rental!.shop_name} the live link`} style={styles.primary}>
            <Text style={styles.primaryText}>{rental!.shop_phone ? "WhatsApp the shop" : "Share link"}</Text>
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
  card: { flexDirection: "row", gap: Spacing.md, padding: Spacing.base, marginTop: Spacing.base, borderRadius: Radius.xl, backgroundColor: Colors.brand700Muted, borderWidth: 1, borderColor: Colors.border },
  title: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  body: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.medium, color: Colors.textSecondary },
  actions: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm, marginTop: Spacing.sm },
  primary: { minHeight: 48, paddingHorizontal: Spacing.base, borderRadius: Radius.full, backgroundColor: Colors.brand700, alignItems: "center", justifyContent: "center" },
  primaryText: { color: "#fff", fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.semiBold },
  ghost: { minHeight: 48, paddingHorizontal: Spacing.base, alignItems: "center", justifyContent: "center" },
  ghostText: { color: Colors.brand700, fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.semiBold },
});
