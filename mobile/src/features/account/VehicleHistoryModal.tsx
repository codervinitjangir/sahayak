import React from "react";
import { Modal, View, Text, Pressable, ScrollView, StyleSheet } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { Colors, Radius, Spacing, Typography } from "../../constants/theme";
import { EmptyState, ErrorState, Skeleton } from "../../components/ui/kit";
import type { MobileVehicle } from "../../services/api/vehicles";
import { useMyJobs } from "../shared/ownerData";
import { historySummary, vehicleHistory } from "./vehicleHistory";

/** Completed work on one vehicle, newest first. Reads the owner's job list. */
export default function VehicleHistoryModal({ vehicle, onClose }: { vehicle: MobileVehicle | null; onClose: () => void }) {
  const insets = useSafeAreaInsets();
  const jobs = useMyJobs();
  const entries = vehicle && jobs.data ? vehicleHistory(jobs.data, vehicle.id) : [];

  return (
    <Modal visible={Boolean(vehicle)} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.lg }]}>
        <View style={styles.grabber} />
        <View style={styles.head}>
          <View style={{ flex: 1 }}>
            <Text style={styles.title} accessibilityRole="header">Service history</Text>
            {vehicle ? <Text style={styles.sub}>{`${vehicle.make} ${vehicle.model} · ${vehicle.vehicle_number}`}</Text> : null}
          </View>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close service history" style={styles.close}>
            <Ionicons name="close" size={22} color={Colors.textPrimary} />
          </Pressable>
        </View>
        {jobs.isLoading ? (
          <Skeleton height={64} />
        ) : jobs.isError ? (
          <ErrorState message="We could not load your service history." onRetry={() => void jobs.refetch()} />
        ) : entries.length === 0 ? (
          <EmptyState icon="construct-outline" title="No completed service yet" message="Finished jobs for this vehicle will show here." />
        ) : (
          <>
            <Text style={styles.sub}>{historySummary(entries)}</Text>
            <ScrollView style={{ maxHeight: 360 }}>
              {entries.map((e, i) => (
                <View key={e.id} style={[styles.row, i < entries.length - 1 && styles.divider]}
                  accessible accessibilityLabel={`${e.service}, ${formatDate(e.when)}${e.price != null ? `, ₹${e.price}` : ""}`}>
                  <Ionicons name="checkmark-circle" size={22} color={Colors.success} />
                  <View style={{ flex: 1 }}>
                    <Text style={styles.service}>{e.service}</Text>
                    <Text style={styles.sub}>{formatDate(e.when)}</Text>
                  </View>
                  {e.price != null ? <Text style={styles.price}>₹{e.price}</Text> : null}
                </View>
              ))}
            </ScrollView>
            <Text style={styles.note}>Shows your latest 50 requests.</Text>
          </>
        )}
      </View>
    </Modal>
  );
}

function formatDate(iso: string): string {
  const d = new Date(iso);
  return isNaN(d.getTime()) ? "" : d.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

const styles = StyleSheet.create({
  scrim: { flex: 1, backgroundColor: Colors.overlay },
  sheet: { backgroundColor: Colors.surfaceWhite, borderTopLeftRadius: Radius["2xl"], borderTopRightRadius: Radius["2xl"], paddingHorizontal: Spacing.screenHorizontal, paddingTop: Spacing.sm, gap: Spacing.md },
  grabber: { alignSelf: "center", width: 40, height: 4, borderRadius: 2, backgroundColor: Colors.border },
  head: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
  title: { fontSize: Typography.fontSize["2xl"], fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  close: { width: 48, height: 48, alignItems: "center", justifyContent: "center" },
  row: { flexDirection: "row", alignItems: "center", gap: Spacing.md, paddingVertical: Spacing.md, minHeight: 56 },
  divider: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  service: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary },
  sub: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.medium, color: Colors.textSecondary },
  price: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  note: { fontSize: Typography.fontSize.xs, fontFamily: Typography.fontFamily.medium, color: Colors.textMuted },
});
