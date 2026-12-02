import React, { useEffect, useState } from "react";
import { Modal, View, Text, Pressable, ScrollView, StyleSheet, Image } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useSafeAreaInsets } from "react-native-safe-area-context";
import { useInfiniteQuery } from "@tanstack/react-query";
import { Colors, Radius, Spacing, Typography } from "../../constants/theme";
import { EmptyState, ErrorState, Skeleton } from "../../components/ui/kit";
import Button from "../../components/ui/Button";
import { HistoryProofBadge, ServiceDueBadge } from "../../components/ui/HistoryBadges";
import { amountOf } from "../../services/api/safeguards";
import {
  itemPhotos, itemState, itemTime, itemTitle, itemWho, vehicleHistoryApi,
  type HistoryItem, type HistoryScope, type PhotoRef,
} from "../../services/api/vehicleHistory";
import { useMyJobs } from "../shared/ownerData";
import { historySummary, vehicleHistory } from "./vehicleHistory";

export interface HistoryTarget { id: string; make?: string | null; model?: string | null; vehicle_number?: string | null }

/**
 * Everything that happened to one vehicle, newest first (UI-PLAN-NEXT U1).
 * Owner: GET /vehicles/{id}/history. Manager: GET /fleets/me/vehicles/{id}/history.
 * Until the owner endpoint is deployed (404 on the owner's own vehicle), the owner sees
 * the old list built from their finished jobs, without proof badges.
 */
export default function VehicleHistoryModal({
  vehicle,
  onClose,
  scope = "owner",
}: {
  vehicle: HistoryTarget | null;
  onClose: () => void;
  scope?: HistoryScope;
}) {
  const insets = useSafeAreaInsets();
  const [photos, setPhotos] = useState<PhotoRef[] | null>(null);
  const q = useInfiniteQuery({
    queryKey: ["vehicle-history", scope, vehicle?.id],
    queryFn: ({ pageParam }) => vehicleHistoryApi.page(scope, vehicle!.id, pageParam),
    initialPageParam: null as string | null,
    getNextPageParam: (last) => last.next_before ?? undefined,
    enabled: Boolean(vehicle),
    retry: false,
  });
  const status = (q.error as any)?.response?.status;
  const useOldList = scope === "owner" && status === 404;
  const items = q.data?.pages.flatMap((p) => p.items) ?? [];
  const v = q.data?.pages[0]?.vehicle;
  const title = [vehicle?.make, vehicle?.model].filter(Boolean).join(" ");

  return (
    <Modal visible={Boolean(vehicle)} transparent animationType="slide" onRequestClose={onClose}>
      <Pressable style={styles.scrim} onPress={onClose} accessibilityLabel="Close" />
      <View style={[styles.sheet, { paddingBottom: insets.bottom + Spacing.lg }]}>
        <View style={styles.grabber} />
        <View style={styles.head}>
          <View style={{ flex: 1, gap: 2 }}>
            <Text style={styles.title} accessibilityRole="header">History</Text>
            {vehicle ? <Text style={styles.sub}>{[title, vehicle.vehicle_number].filter(Boolean).join(" · ")}</Text> : null}
          </View>
          <Pressable onPress={onClose} hitSlop={8} accessibilityRole="button" accessibilityLabel="Close history" style={styles.close}>
            <Ionicons name="close" size={22} color={Colors.textPrimary} />
          </Pressable>
        </View>

        {v && (v.service_due === true || v.odometer_km != null || v.service_interval_km != null) ? (
          <View style={styles.facts}>
            <ServiceDueBadge due={v.service_due} />
            {v.odometer_km != null ? <Text style={styles.sub}>{`${v.odometer_km.toLocaleString("en-IN")} km`}</Text> : null}
            {v.service_interval_km != null ? <Text style={styles.sub}>{`Service every ${v.service_interval_km.toLocaleString("en-IN")} km`}</Text> : null}
            {v.next_service_km != null ? <Text style={styles.sub}>{`Next service at ${v.next_service_km.toLocaleString("en-IN")} km`}</Text> : null}
          </View>
        ) : null}

        {q.isLoading ? (
          <Skeleton height={64} />
        ) : useOldList && vehicle ? (
          <OldList vehicleId={vehicle.id} />
        ) : q.isError ? (
          status === 404 ? (
            <EmptyState icon="lock-closed-outline" title="History not available" message="This vehicle's history is not available." />
          ) : (
            <ErrorState message="We could not load the history." onRetry={() => void q.refetch()} />
          )
        ) : items.length === 0 ? (
          <EmptyState icon="construct-outline" title="No repairs or hand-overs yet." message="Repairs and hand-overs of this vehicle will show here." />
        ) : (
          <ScrollView style={{ maxHeight: 420 }}>
            {items.map((it, i) => (
              <Row key={it.job_id ?? it.handover_id ?? i} item={it} last={i === items.length - 1} onPhotos={setPhotos} />
            ))}
            {q.hasNextPage ? (
              <Button label="Load more" variant="ghost" size="md" onPress={() => void q.fetchNextPage()} loading={q.isFetchingNextPage} disabled={q.isFetchingNextPage} />
            ) : null}
            {q.isFetchNextPageError ? <Text style={styles.err} accessibilityRole="alert">Could not load more. Try again.</Text> : null}
          </ScrollView>
        )}
      </View>

      <Modal visible={photos !== null} animationType="fade" onRequestClose={() => setPhotos(null)}>
        <View style={[styles.viewer, { paddingTop: insets.top + Spacing.sm, paddingBottom: insets.bottom + Spacing.lg }]}>
          <View style={styles.viewerHead}>
            <Text style={styles.viewerTitle}>Photos</Text>
            <Pressable onPress={() => setPhotos(null)} accessibilityRole="button" accessibilityLabel="Close photos" style={styles.close}>
              <Ionicons name="close" size={24} color={Colors.textWhite} />
            </Pressable>
          </View>
          <ScrollView contentContainerStyle={{ gap: Spacing.lg }}>
            {(photos ?? []).map((p, i) => <ViewerPhoto key={`${p.photoId ?? p.handoverId}-${i}`} photo={p} />)}
          </ScrollView>
        </View>
      </Modal>
    </Modal>
  );
}

/** One photo with its 60-second link, fetched when the viewer opens. */
function ViewerPhoto({ photo }: { photo: PhotoRef }) {
  const [url, setUrl] = useState<string | null | undefined>(undefined);
  useEffect(() => {
    let alive = true;
    vehicleHistoryApi.photoUrl(photo).then((u) => alive && setUrl(u)).catch(() => alive && setUrl(null));
    return () => { alive = false; };
  }, [photo]);
  return (
    <View style={{ gap: Spacing.xs }}>
      {url ? (
        <Image source={{ uri: url }} style={styles.photo} resizeMode="contain" accessibilityLabel={`${photo.label} photo`} />
      ) : url === null ? (
        <View style={[styles.photo, styles.photoGone]}>
          <Text style={styles.viewerCaption} accessibilityRole="alert">Could not open the photo. Photos are deleted 90 days after the job.</Text>
        </View>
      ) : (
        <View style={styles.photo} accessibilityLabel="Loading photo" />
      )}
      <Text style={styles.viewerCaption}>{photo.label}</Text>
    </View>
  );
}

function Row({ item, last, onPhotos }: { item: HistoryItem; last: boolean; onPhotos: (p: PhotoRef[]) => void }) {
  const who = itemWho(item);
  // Only what was charged: an estimate on a cancelled job would read like a bill (same as web).
  const price = item.kind === "repair" ? amountOf(item.price_final) : null;
  const pics = itemPhotos(item);
  const state = itemState(item);
  const km = item.kind !== "repair" && item.odometer_km != null ? `${item.odometer_km.toLocaleString("en-IN")} km` : null;
  const icon = item.kind === "handover_out" ? "arrow-up-circle" : item.kind === "handover_in" ? "arrow-down-circle" : "construct";
  const when = formatDate(itemTime(item));
  return (
    <View style={[styles.row, !last && styles.divider]} testID="history-row">
      <View style={styles.icon}><Ionicons name={icon} size={20} color={Colors.brand700} /></View>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.service}>{itemTitle(item)}</Text>
        <Text style={styles.sub}>{[when, who, km, state].filter(Boolean).join(" · ")}</Text>
        <HistoryProofBadge state={item.proof ?? "not_required"} />
        {pics.length > 0 ? (
          <Pressable onPress={() => onPhotos(pics)} accessibilityRole="button" style={styles.link}
            accessibilityLabel={`See ${pics.length === 1 ? "photo" : `${pics.length} photos`} of ${itemTitle(item)}`}>
            <Text style={styles.linkText}>{pics.length === 1 ? "See photo" : `See ${pics.length} photos`}</Text>
          </Pressable>
        ) : null}
      </View>
      {price != null ? <Text style={styles.price}>{`₹${Math.round(price).toLocaleString("en-IN")}`}</Text> : null}
    </View>
  );
}

/** Before the history endpoint is deployed: finished jobs from the owner's own list. */
function OldList({ vehicleId }: { vehicleId: string }) {
  const jobs = useMyJobs();
  if (jobs.isLoading) return <Skeleton height={64} />;
  if (jobs.isError) return <ErrorState message="We could not load the history." onRetry={() => void jobs.refetch()} />;
  const entries = vehicleHistory(jobs.data ?? [], vehicleId);
  if (entries.length === 0) return <EmptyState icon="construct-outline" title="No repairs or hand-overs yet." message="Repairs of this vehicle will show here." />;
  return (
    <ScrollView style={{ maxHeight: 420 }}>
      <Text style={[styles.sub, { marginBottom: Spacing.xs }]}>{historySummary(entries)}</Text>
      {entries.map((e, i) => (
        <View key={e.id} style={[styles.row, i < entries.length - 1 && styles.divider]} testID="history-row">
          <View style={styles.icon}><Ionicons name="construct" size={20} color={Colors.brand700} /></View>
          <View style={{ flex: 1, gap: 4 }}>
            <Text style={styles.service}>{e.service}</Text>
            <Text style={styles.sub}>{formatDate(e.when)}</Text>
          </View>
          {amountOf(e.price) != null ? <Text style={styles.price}>{`₹${Math.round(amountOf(e.price)!).toLocaleString("en-IN")}`}</Text> : null}
        </View>
      ))}
    </ScrollView>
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
  facts: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: Spacing.sm },
  row: { flexDirection: "row", alignItems: "flex-start", gap: Spacing.md, paddingVertical: Spacing.md, minHeight: 56 },
  divider: { borderBottomWidth: 1, borderBottomColor: Colors.border },
  icon: { width: 40, height: 40, borderRadius: Radius.full, backgroundColor: Colors.primaryMuted, alignItems: "center", justifyContent: "center" },
  service: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary },
  sub: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.medium, color: Colors.textSecondary },
  price: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  link: { minHeight: 48, justifyContent: "center", alignSelf: "flex-start" },
  linkText: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary, textDecorationLine: "underline" },
  err: { color: Colors.error, fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.medium, textAlign: "center" },
  viewer: { flex: 1, backgroundColor: Colors.primaryDeep, paddingHorizontal: Spacing.screenHorizontal, gap: Spacing.md },
  viewerHead: { flexDirection: "row", alignItems: "center", justifyContent: "space-between" },
  viewerTitle: { fontSize: Typography.fontSize.xl, fontFamily: Typography.fontFamily.bold, color: Colors.textWhite },
  viewerCaption: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.medium, color: Colors.textWhite },
  photo: { width: "100%", aspectRatio: 3 / 4, borderRadius: Radius.xl, backgroundColor: "#000" },
  photoGone: { alignItems: "center", justifyContent: "center", padding: Spacing.lg },
});
