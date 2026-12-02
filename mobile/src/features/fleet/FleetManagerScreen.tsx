// Sahayak Fleet (ADR-062) manager desk on the phone (UI-PLAN-NEXT U4, was M5).
// Same tabs as web FleetPage: Live, History, Report, People, and the job detail with
// price approval, photo review and "continue without proof". The backend decides every
// rule (who is a member, the price cap, whether a photo counts); this only shows it.
import React, { useEffect, useState } from "react";
import { View, Text, ScrollView, Pressable, StyleSheet, TextInput, Image, Linking, Switch, RefreshControl } from "react-native";
import { Ionicons } from "@expo/vector-icons";
import { useNavigation } from "@react-navigation/native";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Colors, Radius, Spacing, Typography } from "../../constants/theme";
import ScreenHero from "../../components/ui/ScreenHero";
import Card from "../../components/ui/Card";
import Button from "../../components/ui/Button";
import { Chip, EmptyState, ErrorState, Skeleton, StatusChip, TERMINAL_STATUSES, type BackendJobStatus } from "../../components/ui/kit";
import { showDialog } from "../../components/ui/AppDialog";
import { BadgePill, JobProofBadge, ServiceDueBadge } from "../../components/ui/HistoryBadges";
import { fleetApi, fleetErrorText, fleetManagerApi, minutesText, type FleetJob, type JobProof, type FleetReport, type MyFleet, type ProofAttempt, type TimeStat } from "../../services/api/fleet";
import { amountOf, safeguardsApi } from "../../services/api/safeguards";
import VehicleHistoryModal, { type HistoryTarget } from "../account/VehicleHistoryModal";
import { HandoverButtons, ManagerHandovers, useHandovers } from "./Handover";

type Tab = "live" | "past" | "report" | "people";
const TABS: [Tab, string][] = [["live", "Live"], ["past", "History"], ["report", "Report"], ["people", "People"]];

const inr = (v: string | number | null | undefined) => {
  const n = amountOf(v);
  return n == null ? "—" : `₹${Math.round(n).toLocaleString("en-IN")}`;
};
const when = (iso: string | null | undefined) =>
  iso ? new Date(iso).toLocaleString("en-IN", { day: "numeric", month: "short", hour: "numeric", minute: "2-digit" }) : "—";
const mins = (a: string | null, b: string | null) => (a && b ? (new Date(b).getTime() - new Date(a).getTime()) / 60000 : null);
const isOver = (s: string) => TERMINAL_STATUSES.includes(s as BackendJobStatus);

export default function FleetManagerScreen() {
  const navigation = useNavigation();
  const me = useQuery({ queryKey: ["fleet", "me"], queryFn: fleetApi.me });
  const [tab, setTab] = useState<Tab>("live");
  const [open, setOpen] = useState<string | null>(null);
  const [history, setHistory] = useState<HistoryTarget | null>(null);
  const fleet = me.data?.fleet;

  const back = () => (open ? setOpen(null) : navigation.goBack());

  return (
    <View style={styles.root}>
      <ScreenHero title={fleet?.name ?? "Fleet"} subtitle="Every stopped scooter: timed, approved, proven."
        left={{ icon: "chevron-back", onPress: back, label: open ? "All breakdowns" : "Back" }} />
      {me.isLoading ? (
        <View style={styles.pad}><Skeleton height={64} /></View>
      ) : me.isError ? (
        <View style={styles.pad}><ErrorState message="We could not load your fleet." onRetry={() => void me.refetch()} /></View>
      ) : !fleet || me.data?.role !== "manager" ? (
        <View style={styles.pad}><EmptyState icon="people-outline" title="Only fleet managers see this" message="Riders manage their fleet from Account, Fleet." /></View>
      ) : open ? (
        <JobDetail jobId={open} onHistory={setHistory} />
      ) : (
        <>
          <View style={styles.tabs} accessibilityRole="tablist">
            {TABS.map(([key, label]) => (
              <Pressable key={key} onPress={() => setTab(key)} accessibilityRole="tab" accessibilityState={{ selected: tab === key }}
                style={[styles.tab, tab === key && styles.tabOn]}>
                <Text style={[styles.tabText, tab === key && styles.tabTextOn]}>{label}</Text>
              </Pressable>
            ))}
          </View>
          {(tab === "live" || tab === "past") && <JobList key={tab} state={tab} onOpen={setOpen} />}
          {tab === "report" && <Report />}
          {tab === "people" && me.data && <People me={me.data} onHistory={setHistory} />}
        </>
      )}
      <VehicleHistoryModal vehicle={history} scope="fleet" onClose={() => setHistory(null)} />
    </View>
  );
}

// ─── Live / History ─────────────────────────────────────────────────────────
function JobList({ state, onOpen }: { state: "live" | "past"; onOpen: (id: string) => void }) {
  const [offset, setOffset] = useState(0);
  const q = useQuery({
    queryKey: ["fleet", "jobs", state, offset],
    queryFn: () => fleetManagerApi.jobs(state, offset),
    refetchInterval: state === "live" ? 8000 : false,
  });
  const items = q.data?.items ?? [];
  if (q.isLoading) return <View style={styles.pad}><Skeleton height={72} /></View>;
  if (q.isError) return <View style={styles.pad}><ErrorState message={fleetErrorText(q.error)} onRetry={() => void q.refetch()} /></View>;
  return (
    <ScrollView contentContainerStyle={styles.content} refreshControl={<RefreshControl refreshing={q.isRefetching} onRefresh={() => void q.refetch()} />}>
      {items.length === 0 && offset === 0 ? (
        <EmptyState icon={state === "live" ? "checkmark-done-outline" : "time-outline"}
          title={state === "live" ? "No scooter is stopped right now." : "No finished breakdowns yet."}
          message={state === "live" ? "A rider's breakdown shows here at once." : "Finished and cancelled breakdowns show here."} />
      ) : (
        <Card noPad>
          {items.map((j, i) => <JobRow key={j.id} job={j} last={i === items.length - 1} onOpen={() => onOpen(j.id)} />)}
        </Card>
      )}
      <View style={styles.rowWrap}>
        {offset > 0 ? <Button label="Newer" variant="ghost" size="md" onPress={() => setOffset(Math.max(0, offset - 50))} /> : null}
        {q.data?.has_more ? <Button label="Older" variant="ghost" size="md" onPress={() => setOffset(offset + 50)} /> : null}
      </View>
    </ScrollView>
  );
}

function JobRow({ job, last, onOpen }: { job: FleetJob; last: boolean; onOpen: () => void }) {
  return (
    <Pressable onPress={onOpen} accessibilityRole="button"
      accessibilityLabel={`${job.vehicle_number ?? "No plate"}, ${job.service_name}, ${job.rider_name ?? "Rider"}${job.price_waiting ? ", price waiting" : ""}`}
      style={({ pressed }) => [styles.jobRow, !last && styles.divider, pressed && { backgroundColor: Colors.borderLight }]}>
      <View style={{ flex: 1, gap: 4 }}>
        <Text style={styles.plate}>{job.vehicle_number ?? "No plate"}</Text>
        <Text style={styles.sub}>{`${job.service_name} · ${job.rider_name ?? "Rider"} · ${when(job.requested_at)}`}</Text>
        <View style={styles.badges}>
          <StatusChip status={job.status} />
          {job.price_waiting ? <BadgePill icon="pricetag" text="Price waiting" color={Colors.warning} bg={Colors.warningLight} /> : null}
          <JobProofBadge state={job.proof} />
        </View>
      </View>
      <Ionicons name="chevron-forward" size={18} color={Colors.textMuted} />
    </Pressable>
  );
}

// ─── Job detail ─────────────────────────────────────────────────────────────
function JobDetail({ jobId, onHistory }: { jobId: string; onHistory: (v: HistoryTarget) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fleet", "job", jobId], queryFn: () => fleetManagerApi.job(jobId), refetchInterval: 6000 });
  // A fleet job carries no vehicle_id (HANDOFF §33): find it through the member who has that plate.
  const members = useQuery({ queryKey: ["fleet", "members"], queryFn: fleetManagerApi.members });
  const plate = q.data?.job.vehicle_number;
  const memberVehicle = plate ? members.data?.find((m) => m.vehicle_number === plate && m.vehicle_id)?.vehicle_id ?? null : null;
  const [busy, setBusy] = useState<"yes" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const d = q.data;
  const pending = d?.revisions.find((r) => r.status === "pending");

  const decide = async (approve: boolean) => {
    if (!pending) return;
    setBusy(approve ? "yes" : "no");
    setError(null);
    try {
      await safeguardsApi.decidePrice(jobId, pending.id, approve);
    } catch (e) {
      setError(fleetErrorText(e));
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ["fleet"] });
    }
  };

  if (q.isLoading) return <View style={styles.pad}><Skeleton height={120} /></View>;
  if (q.isError || !d) return <View style={styles.pad}><ErrorState message="We could not load this breakdown." onRetry={() => void q.refetch()} /></View>;
  const j = d.job;
  const facts: [string, string][] = [
    ["Where", j.address || "Address not typed"],
    ["Problem", j.issue || j.service_name],
    ["Mechanic", j.partner_name || "Not yet"],
    ["Estimate", inr(j.price_estimate)],
    ["Most that can be charged now", inr(d.price_allowed_max)],
    ["Final price", inr(j.price_final)],
    ["Reported", when(j.requested_at)],
    ["Accepted after", minutesText(mins(j.requested_at, j.accepted_at))],
    ["Work started after", minutesText(mins(j.requested_at, j.started_at))],
    ["Fixed after", minutesText(mins(j.requested_at, j.completed_at))],
  ];

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.rowWrap}>
        <Text style={styles.h2}>{j.vehicle_number ?? "No plate"}</Text>
        <StatusChip status={j.status} />
      </View>
      {memberVehicle ? (
        <Button label="Vehicle history" variant="secondary" size="md"
          icon={<Ionicons name="time-outline" size={18} color={Colors.textPrimary} />}
          onPress={() => onHistory({ id: memberVehicle, vehicle_number: j.vehicle_number })} />
      ) : null}

      {pending && !isOver(j.status) ? (
        <Card style={styles.alert}>
          <Text style={styles.strong} accessibilityRole="alert">{`The mechanic asks for ${inr(pending.proposed_amount)} (estimate ${inr(j.price_estimate)})`}</Text>
          <Text style={styles.quote}>{`“${pending.reason}”`}</Text>
          <View style={styles.rowWrap}>
            <Button label="Reject" variant="outline" size="md" onPress={() => void decide(false)} loading={busy === "no"} disabled={busy !== null} />
            <Button label="Approve" size="md" onPress={() => void decide(true)} loading={busy === "yes"} disabled={busy !== null} />
          </View>
        </Card>
      ) : null}
      {error ? <Text style={styles.err} accessibilityRole="alert">{error}</Text> : null}

      <Card>
        <View style={styles.fact}>
          <Text style={styles.factKey}>Rider</Text>
          <Text style={styles.factVal}>{j.rider_name ?? "—"}</Text>
          {j.rider_phone ? (
            <Pressable onPress={() => void Linking.openURL(`tel:${j.rider_phone}`)} accessibilityRole="button" accessibilityLabel={`Call ${j.rider_name ?? "rider"}`} style={styles.callBtn}>
              <Ionicons name="call" size={16} color={Colors.textPrimary} />
              <Text style={styles.callText}>{j.rider_phone}</Text>
            </Pressable>
          ) : null}
        </View>
        {facts.map(([k, v]) => (
          <View key={k} style={styles.fact}>
            <Text style={styles.factKey}>{k}</Text>
            <Text style={styles.factVal}>{v}</Text>
          </View>
        ))}
      </Card>

      <ManagerProof proof={d.proof} live={!isOver(j.status)} onChanged={() => void q.refetch()} />

      <View style={{ gap: Spacing.sm }}>
        <Text style={styles.h3} accessibilityRole="header">Timeline</Text>
        <Card>
          {d.timeline.map((t, i) => (
            <View key={i} style={styles.timeline}>
              <Text style={styles.timeAt}>{when(t.at)}</Text>
              <Text style={styles.factVal}>{t.status.replace(/_/g, " ")}</Text>
            </View>
          ))}
        </Card>
      </View>
    </ScrollView>
  );
}

const STAGE = { before: "Before", after: "After" } as const;

function AttemptRow({ jobId, a, onChanged }: { jobId: string; a: ProofAttempt; onChanged: () => void }) {
  const [busy, setBusy] = useState<"ok" | "no" | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [preview, setPreview] = useState<string | null>(null);
  const accepted = a.result === "ACCEPTED";
  const good = accepted && a.review !== "rejected";

  useEffect(() => {
    if (!a.photo_id) return;
    let alive = true;
    safeguardsApi.photoUrl(jobId, a.photo_id).then((r) => alive && setPreview(r.url)).catch(() => undefined);
    return () => { alive = false; };
  }, [jobId, a.photo_id]);

  const answer = async (ok: boolean) => {
    setBusy(ok ? "ok" : "no");
    setError(null);
    try {
      await fleetManagerApi.review(jobId, a.id, ok);
    } catch (e) {
      setError(fleetErrorText(e));
    } finally {
      setBusy(null);
      onChanged();
    }
  };

  return (
    <View style={styles.attempt}>
      <View style={styles.rowWrap}>
        <Text style={styles.strong}>{STAGE[a.stage]}</Text>
        <Ionicons name={good ? "checkmark-circle" : "close-circle"} size={16} color={good ? Colors.success : Colors.error} />
        <Text style={[styles.sub, { color: good ? Colors.success : Colors.error }]}>
          {a.review === "rejected" ? "Rejected by manager" : accepted ? "Accepted" : "Refused"}
        </Text>
        <Text style={styles.sub}>{new Date(a.created_at).toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" })}</Text>
      </View>
      {preview ? (
        <Pressable onPress={() => void Linking.openURL(preview)} accessibilityRole="imagebutton" accessibilityLabel={`Open the ${STAGE[a.stage].toLowerCase()} photo full size`}>
          <Image source={{ uri: preview }} style={styles.preview} resizeMode="cover" onError={() => setPreview(null)} />
        </Pressable>
      ) : null}
      {!accepted ? <Text style={styles.sub}>{a.message}</Text> : null}
      {a.warnings.map((w) => (
        <View key={w} style={styles.rowWrap}>
          <Ionicons name="warning" size={14} color={Colors.warning} />
          <Text style={[styles.sub, { color: Colors.warning, flex: 1 }]}>{w}</Text>
        </View>
      ))}
      {a.review === "pending" ? (
        <View style={styles.rowWrap}>
          <Button label="Reject, take again" variant="outline" size="md" onPress={() => void answer(false)} loading={busy === "no"} disabled={busy !== null} />
          <Button label="Photo is fine" size="md" onPress={() => void answer(true)} loading={busy === "ok"} disabled={busy !== null} />
        </View>
      ) : null}
      {error ? <Text style={styles.err} accessibilityRole="alert">{error}</Text> : null}
    </View>
  );
}

/** Every try, the warnings, and continuing without proof (reason required). */
export function ManagerProof({ proof, live, onChanged }: { proof: JobProof; live: boolean; onChanged: () => void }) {
  const [asking, setAsking] = useState(false);
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  if (!proof.required && proof.attempts.length === 0) return null;

  const skip = async () => {
    if (reason.trim().length < 5) return setError("Write why, in a few words.");
    setBusy(true);
    setError(null);
    try {
      await fleetManagerApi.override(proof.job_id, reason.trim());
      setAsking(false);
    } catch (e) {
      setError(fleetErrorText(e));
    } finally {
      setBusy(false);
      onChanged();
    }
  };

  return (
    <View style={{ gap: Spacing.sm }}>
      <View style={styles.rowWrap}>
        <Text style={styles.h3} accessibilityRole="header">Proof</Text>
        <JobProofBadge state={proof.state} />
      </View>
      <Card>
        {proof.override_at ? <Text style={[styles.sub, { color: Colors.error }]}>{`Continued without proof: “${proof.override_reason}”`}</Text> : null}
        {proof.attempts.length === 0
          ? <Text style={styles.sub}>No photos yet.</Text>
          : proof.attempts.map((a) => <AttemptRow key={a.id} jobId={proof.job_id} a={a} onChanged={onChanged} />)}
        {live && proof.required && !proof.override_at && proof.state !== "proven" ? (
          asking ? (
            <View style={{ gap: Spacing.sm, marginTop: Spacing.md }}>
              <Text style={styles.label}>Why continue without proof?</Text>
              <TextInput value={reason} onChangeText={setReason} maxLength={300} placeholder="e.g. rider's phone is broken"
                placeholderTextColor={Colors.textMuted} style={styles.input} accessibilityLabel="Why continue without proof?" />
              <Text style={styles.sub}>The record will say NOT PROVEN. This cannot be undone.</Text>
              <View style={styles.rowWrap}>
                <Button label="Back" variant="ghost" size="md" onPress={() => setAsking(false)} />
                <Button label="Continue without proof" variant="danger" size="md" onPress={() => void skip()} loading={busy} />
              </View>
            </View>
          ) : (
            <Pressable onPress={() => setAsking(true)} accessibilityRole="button" style={styles.linkBtn}>
              <Text style={styles.link}>Photos not possible? Continue without proof</Text>
            </Pressable>
          )
        ) : null}
        {error ? <Text style={styles.err} accessibilityRole="alert">{error}</Text> : null}
      </Card>
    </View>
  );
}

// ─── Report ─────────────────────────────────────────────────────────────────
const timeHint = (t: TimeStat) => (t.count ? `middle of ${t.count}, slowest ${minutesText(t.slowest_min)}` : "no breakdowns to measure yet");

function Report() {
  const [days, setDays] = useState<7 | 30 | 90>(30);
  const q = useQuery({ queryKey: ["fleet", "report", days], queryFn: () => fleetManagerApi.report(days) });
  const r = q.data;
  return (
    <ScrollView contentContainerStyle={styles.content}>
      <View style={styles.rowWrap} accessibilityLabel="Period">
        {([7, 30, 90] as const).map((d) => <Chip key={d} label={`${d} days`} selected={d === days} onPress={() => setDays(d)} />)}
      </View>
      {q.isLoading ? <Skeleton height={120} /> : null}
      {q.isError ? <ErrorState message="We could not load the report." onRetry={() => void q.refetch()} /> : null}
      {r ? (
        <>
          <View style={styles.grid}>
            <Stat label="Breakdowns reported" value={String(r.breakdowns)} hint={`${r.completed} fixed, ${r.live} live, ${r.cancelled} cancelled, ${r.no_mechanic} no mechanic`} />
            <Stat label="Mechanic accepted in" value={minutesText(r.to_accept.median_min)} hint={timeHint(r.to_accept)} />
            <Stat label="Work started in" value={minutesText(r.to_start.median_min)} hint={timeHint(r.to_start)} />
            <Stat label="Fixed in" value={minutesText(r.to_fixed.median_min)} hint={timeHint(r.to_fixed)} />
            <Stat label="Total cost" value={inr(r.total_cost)} hint={r.average_cost != null ? `${inr(r.average_cost)} on average` : undefined} />
            <Stat label="Proven repairs" value={String(r.proven)} />
            <Stat label="Not proven" value={String(r.not_proven)} />
            <Stat label="Photos refused" value={String(r.photos_refused)} />
          </View>
          <FixedIn days={r.daily} />
          <Text style={styles.h3} accessibilityRole="header">Scooters that stop again</Text>
          <Card noPad={r.repeat_vehicles.length > 0}>
            {r.repeat_vehicles.length === 0 ? <Text style={styles.sub}>No scooter stopped twice in this time.</Text> : r.repeat_vehicles.map((v, i) => (
              <View key={v.vehicle_number} style={[styles.jobRow, i < r.repeat_vehicles.length - 1 && styles.divider]}>
                <Text style={[styles.plate, { flex: 1 }]}>{v.vehicle_number}</Text>
                <Text style={styles.sub}>{`${v.breakdowns} breakdowns · ${inr(v.cost)}`}</Text>
              </View>
            ))}
          </Card>
          {r.truncated ? <Text style={[styles.sub, { color: Colors.warning }]}>Only the newest 2,000 breakdowns are counted. Choose a shorter time.</Text> : null}
          <Text style={styles.note}>{r.note}</Text>
        </>
      ) : null}
    </ScrollView>
  );
}

const dayLabel = (iso: string) => new Date(`${iso}T00:00:00`).toLocaleDateString("en-IN", { day: "numeric", month: "short" });

/** Same as web FixedInChart: one bar per day the server reports, the middle time to fixed. */
function FixedIn({ days }: { days: FleetReport["daily"] }) {
  const rows = (days ?? []).slice(-31);
  if (rows.length === 0) return null;
  const top = Math.max(0, ...rows.map((d) => d.fixed_median_min ?? 0));
  return (
    <View style={{ gap: Spacing.sm }}>
      <Text style={styles.h3} accessibilityRole="header">Fixed in, per day</Text>
      <Card>
        {rows.map((d) => {
          const w = d.fixed_median_min != null && top > 0 ? Math.max(2, (d.fixed_median_min / top) * 100) : 0;
          return (
            <View key={d.day} style={styles.barRow} accessible
              accessibilityLabel={`${dayLabel(d.day)}: fixed in ${minutesText(d.fixed_median_min)}, ${d.fixed} of ${d.breakdowns} fixed`}>
              <Text style={styles.barDay}>{dayLabel(d.day)}</Text>
              <View style={styles.barTrack}>{w > 0 ? <View style={[styles.barFill, { width: `${w}%` }]} /> : null}</View>
              <Text style={styles.barVal}>{`${minutesText(d.fixed_median_min)} · ${d.fixed}/${d.breakdowns}`}</Text>
            </View>
          );
        })}
        <Text style={[styles.note, { marginTop: Spacing.sm }]}>Bar: middle time from report to fixed that day. Days with no breakdown are left out.</Text>
      </Card>
    </View>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Card style={styles.stat}>
      <Text style={styles.factKey}>{label}</Text>
      <Text style={styles.statVal}>{value}</Text>
      {hint ? <Text style={styles.note}>{hint}</Text> : null}
    </Card>
  );
}

// ─── People ─────────────────────────────────────────────────────────────────
function People({ me, onHistory }: { me: MyFleet; onHistory: (v: HistoryTarget) => void }) {
  const qc = useQueryClient();
  const q = useQuery({ queryKey: ["fleet", "members"], queryFn: fleetManagerApi.members });
  const handovers = useHandovers();
  const hoItems = handovers.data?.items ?? [];
  const [busy, setBusy] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const fleet = me.fleet!;

  const run = async (key: string, fn: () => Promise<unknown>) => {
    setBusy(key);
    setError(null);
    try {
      await fn();
    } catch (e) {
      setError(fleetErrorText(e));
    } finally {
      setBusy(null);
      void qc.invalidateQueries({ queryKey: ["fleet"] });
    }
  };

  return (
    <ScrollView contentContainerStyle={styles.content}>
      <Card>
        <Text style={styles.factKey}>Code for your riders</Text>
        <Text style={styles.code} testID="join-code" selectable>{fleet.join_code}</Text>
        <Text style={styles.sub}>Riders open Sahayak, Account, Fleet, and type this code. Make a new one if it gets out.</Text>
        <Button label="New code" variant="outline" size="md" style={{ marginTop: Spacing.md, alignSelf: "flex-start" }} loading={busy === "code"} disabled={busy !== null}
          onPress={() => showDialog("Make a new code?", "The old one stops working.", [
            { text: "Keep it", style: "cancel" },
            { text: "New code", onPress: () => void run("code", fleetManagerApi.newCode) },
          ])} />
      </Card>

      {me.proof_enabled ? (
        <Card style={styles.switchRow}>
          <View style={{ flex: 1 }}>
            <Text style={styles.strong}>Photo proof is required</Text>
            <Text style={styles.sub}>Changes apply to new breakdowns.</Text>
          </View>
          <Switch value={fleet.proof_required} disabled={busy !== null} accessibilityLabel="Photo proof is required"
            onValueChange={(v) => void run("proof", () => fleetManagerApi.setProofRequired(v))} />
        </Card>
      ) : null}

      <Text style={styles.h3} accessibilityRole="header">People</Text>
      {q.isLoading ? <Skeleton height={64} /> : null}
      {q.isError ? <ErrorState message="We could not load the people." onRetry={() => void q.refetch()} /> : null}
      <Card noPad>
        {(q.data ?? []).map((m, i, all) => (
          <View key={m.id} style={[styles.member, i < all.length - 1 && styles.divider]}>
            <View style={styles.rowWrap}>
              <Text style={[styles.strong, { flexShrink: 1 }]}>{`${m.name}${m.is_me ? " (you)" : ""}`}</Text>
              <ServiceDueBadge due={m.service_due} />
            </View>
            <Text style={styles.sub}>
              {`${m.role === "manager" ? "Manager" : "Rider"}${m.vehicle_number ? ` · ${m.vehicle_number}` : m.role === "rider" ? " · no vehicle chosen" : ""} · ${m.phone}`}
            </Text>
            <View style={styles.rowWrap}>
              {m.vehicle_id ? (
                <Button label="History" variant="secondary" size="md" accessibilityLabel={`History of ${m.vehicle_number ?? "this vehicle"}`}
                  onPress={() => onHistory({ id: m.vehicle_id!, vehicle_number: m.vehicle_number, make: m.vehicle_name })} />
              ) : null}
              {handovers.data ? (
                <HandoverButtons member={m} open={hoItems.find((h) => h.state === "open" && h.member_id === m.id)} onError={setError} />
              ) : null}
              {!m.is_me ? (
                <>
                  <Button label={m.role === "manager" ? "Make rider" : "Make manager"} variant="ghost" size="md" disabled={busy !== null}
                    onPress={() => void run("role", () => fleetManagerApi.setRole(m.id, m.role === "manager" ? "rider" : "manager"))} />
                  <Button label="Remove" variant="ghost" size="md" disabled={busy !== null}
                    onPress={() => showDialog(`Remove ${m.name} from the fleet?`, undefined, [
                      { text: "Keep", style: "cancel" },
                      { text: "Remove", style: "destructive", onPress: () => void run("remove", () => fleetManagerApi.removeMember(m.id)) },
                    ])} />
                </>
              ) : null}
            </View>
          </View>
        ))}
      </Card>
      {error ? <Text style={styles.err} accessibilityRole="alert">{error}</Text> : null}
      <ManagerHandovers items={hoItems} />
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: Colors.surface },
  pad: { padding: Spacing.screenHorizontal },
  content: { padding: Spacing.screenHorizontal, gap: Spacing.base, paddingBottom: Spacing["3xl"] },
  tabs: { flexDirection: "row", gap: Spacing.xs, marginHorizontal: Spacing.screenHorizontal, marginTop: Spacing.base, padding: 4, borderRadius: Radius.full, backgroundColor: Colors.surfaceWhite },
  tab: { flex: 1, minHeight: 48, borderRadius: Radius.full, alignItems: "center", justifyContent: "center" },
  tabOn: { backgroundColor: Colors.primary },
  tabText: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.semiBold, color: Colors.textSecondary },
  tabTextOn: { color: Colors.onPrimary },
  rowWrap: { flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: Spacing.sm },
  badges: { flexDirection: "row", flexWrap: "wrap", gap: 6, marginTop: 2 },
  jobRow: { flexDirection: "row", alignItems: "center", gap: Spacing.md, paddingVertical: 14, paddingHorizontal: Spacing.base, minHeight: 56 },
  member: { gap: 6, paddingVertical: 14, paddingHorizontal: Spacing.base },
  divider: { borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border },
  plate: { fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary, letterSpacing: 1 },
  sub: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.medium, color: Colors.textSecondary },
  note: { fontSize: Typography.fontSize.xs, fontFamily: Typography.fontFamily.medium, color: Colors.textMuted },
  strong: { fontSize: Typography.fontSize.base, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary },
  quote: { fontSize: Typography.fontSize.base, fontFamily: Typography.fontFamily.medium, fontStyle: "italic", color: Colors.textSecondary },
  h2: { fontSize: Typography.fontSize["3xl"], fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary, letterSpacing: 1 },
  h3: { fontSize: Typography.fontSize.xl, fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  alert: { backgroundColor: Colors.warningLight, gap: Spacing.sm },
  err: { color: Colors.error, fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.semiBold },
  fact: { paddingVertical: 8, gap: 2 },
  factKey: { fontSize: Typography.fontSize.xs, fontFamily: Typography.fontFamily.medium, color: Colors.textMuted },
  factVal: { fontSize: Typography.fontSize.base, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary },
  callBtn: { flexDirection: "row", alignItems: "center", gap: 6, minHeight: 48, alignSelf: "flex-start" },
  callText: { fontSize: Typography.fontSize.base, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary, textDecorationLine: "underline" },
  timeline: { flexDirection: "row", gap: Spacing.md, paddingVertical: 4 },
  timeAt: { width: 130, fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.medium, color: Colors.textMuted },
  attempt: { gap: Spacing.sm, paddingVertical: Spacing.md, borderBottomWidth: StyleSheet.hairlineWidth, borderBottomColor: Colors.border },
  preview: { width: "100%", height: 220, borderRadius: Radius.xl, backgroundColor: Colors.borderLight },
  label: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.semiBold, color: Colors.textSecondary },
  input: { minHeight: 52, borderRadius: Radius.xl, borderWidth: 1, borderColor: Colors.border, paddingHorizontal: Spacing.base, fontSize: Typography.fontSize.md, fontFamily: Typography.fontFamily.medium, color: Colors.textPrimary },
  linkBtn: { minHeight: 48, justifyContent: "center", marginTop: Spacing.sm },
  link: { fontSize: Typography.fontSize.sm, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary, textDecorationLine: "underline" },
  grid: { flexDirection: "row", flexWrap: "wrap", gap: Spacing.sm },
  stat: { width: "48.5%", gap: 2 },
  statVal: { fontSize: Typography.fontSize["3xl"], fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary },
  code: { fontSize: Typography.fontSize["4xl"], fontFamily: Typography.fontFamily.bold, color: Colors.textPrimary, letterSpacing: 6, marginVertical: Spacing.xs },
  barRow: { flexDirection: "row", alignItems: "center", gap: Spacing.sm, paddingVertical: 4 },
  barDay: { width: 52, fontSize: Typography.fontSize.xs, fontFamily: Typography.fontFamily.medium, color: Colors.textMuted },
  barTrack: { flex: 1, height: 14, borderRadius: 4, backgroundColor: Colors.borderLight, overflow: "hidden" },
  barFill: { height: "100%", borderRadius: 4, backgroundColor: Colors.primary },
  barVal: { fontSize: Typography.fontSize.xs, fontFamily: Typography.fontFamily.semiBold, color: Colors.textPrimary },
  switchRow: { flexDirection: "row", alignItems: "center", gap: Spacing.md },
});
