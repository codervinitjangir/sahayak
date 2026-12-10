// Home entry to "Rented vehicle" (ADR-068). Hidden while the feature is off (404
// RENTALS_DISABLED), still loading, or failing: Home never shows a broken tile.
import React from "react";
import { View, Text, Pressable, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import type { NativeStackNavigationProp } from "@react-navigation/native-stack";
import { Colors, Radius, Spacing, Typography } from "../../constants/theme";
import type { OwnerStackParamList } from "../../types";
import Card from "../../components/ui/Card";
import { ListRow } from "../../components/ui/kit";
import { returnText } from "../../services/api/rentals";
import { useActiveRental } from "./useRental";

export default function RentedHomeCard() {
  const nav = useNavigation<NativeStackNavigationProp<OwnerStackParamList>>();
  const q = useActiveRental();
  if (q.isLoading || q.isError) return null;
  const r = q.data;
  const open = () => nav.navigate("Rented", undefined);
  if (!r) {
    return (
      <Card noPad>
        <ListRow icon="key-outline" title="Rented a vehicle?" subtitle="Check it at pick-up, keep bills, tell the shop" onPress={open} last />
      </Card>
    );
  }
  const due = returnText(r.return_by);
  const pickupDone = r.checks.pickup?.state === "done";
  return (
    <Pressable onPress={open} accessibilityRole="button"
      accessibilityLabel={`Rented vehicle ${r.vehicle_number} from ${r.shop_name}. ${due ?? ""} Open`}
      style={({ pressed }) => [styles.card, r.overdue && styles.overdue, pressed && { opacity: 0.9 }]}>
      <Ionicons name="key" size={24} color={r.overdue ? Colors.error : Colors.brand700} />
      <View style={{ flex: 1, gap: 2 }}>
        <Text style={styles.title}>Rented: {r.vehicle_number}</Text>
        <Text style={styles.sub} numberOfLines={1}>{r.shop_name}{due ? ` · ${due}` : ""}</Text>
        {!pickupDone ? <Text style={styles.todo}>Do the pick-up check before you ride</Text> : null}
      </View>
      <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
    </Pressable>
  );
}

const styles = StyleSheet.create({
  card: { flexDirection: "row", alignItems: "center", gap: Spacing.md, padding: Spacing.base, borderRadius: Radius.lg, backgroundColor: Colors.brand700Muted, borderWidth: 1, borderColor: Colors.border, minHeight: 64 },
  overdue: { backgroundColor: Colors.errorLight, borderColor: Colors.error },
  title: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  sub: { fontSize: Typography.fontSize.base, fontFamily: Typography.fontFamily.medium, color: Colors.textSecondary },
  todo: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.semiBold, color: Colors.brand700 },
});
