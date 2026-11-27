import React from 'react';

import { AnalyticsDispatch, num } from '../../types/admin';
import {
  ChartCard,
  DataTable,
  HBars,
  HeroFigure,
  RangeStrip,
  StackedBar,
  StatTile,
  STAT_GROUP,
} from '../../features/admin/viz/primitives';
import { ORDINAL, SERIES, compact, dur, pct } from '../../features/admin/viz/tokens';

/**
 * Dispatch: are offers being answered, and how fast does matching run?
 *
 * The hero is acceptance rate **of answered offers**, because that is the one an
 * operator can act on — it measures whether mechanics who looked at an offer
 * took it. The other rate, of *all* offers, is published immediately beside it
 * rather than buried: an offer nobody answers times out after 60 s (ADR-032) and
 * is not a refusal, so the two rates diverge with every timeout. Shipping only
 * one of them would be a choice about which way to flatter the number.
 */
export const DispatchPanel: React.FC<{ data: AnalyticsDispatch }> = ({ data }) => {
  const { offers, offers_before_acceptance: ranks, no_match: noMatch, dispatch_latency: latency } = data;

  const outcomeSegments = [
    { label: 'Accepted', value: offers.accepted, color: SERIES.one },
    { label: 'Declined', value: offers.declined, color: SERIES.two },
    { label: 'Timed out', value: offers.timed_out ?? 0, color: SERIES.four },
    { label: 'Still open', value: offers.unanswered, color: SERIES.three },
  ];

  // Ordered bins, so an ordered ramp: rank is a position, and the ramp's
  // light→dark carries that position. A categorical palette here would imply
  // three unrelated identities.
  const rankBars = [
    { label: 'Accepted at rank 1', value: ranks.at_rank_1, color: ORDINAL[0] },
    { label: 'At rank 2', value: ranks.at_rank_2, color: ORDINAL[1] },
    { label: 'At rank 3 or worse', value: ranks.at_rank_3_or_worse, color: ORDINAL[2] },
  ];

  return (
    <div className="space-y-5">
      <section className="rounded-[16px] border border-[#F0EADB] bg-white p-6 shadow-2xs">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <HeroFigure
            label="Offers accepted"
            value={pct(offers.acceptance_rate_of_answered)}
            caption={`${compact(offers.accepted)} of ${compact(
              offers.accepted + offers.declined
            )} answered offers were accepted`}
          />
          <dl className="grid grid-cols-2 gap-x-8 gap-y-2 text-right">
            <div>
              <dt className="text-xs text-[#5B5346] font-medium">Of all offers sent</dt>
              <dd
                className="text-lg font-bold text-[#1B1712]"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {pct(offers.acceptance_rate_of_all)}
              </dd>
              <dd className="text-xs text-[#6F6757]">
                {compact((offers.timed_out ?? 0) + offers.unanswered)} never answered
                {(offers.timed_out ?? 0) > 0 ? ` (${compact(offers.timed_out)} timed out)` : ''}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Offers sent</dt>
              <dd
                className="text-lg font-semibold text-slate-900"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {compact(offers.total)}
              </dd>
              <dd className="text-xs text-slate-400">
                to {compact(offers.partners_offered)} partners
              </dd>
            </div>
          </dl>
        </div>
      </section>


      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="Offer outcomes"
          subtitle="What partners did with each job offer they received."
          empty={offers.total === 0}
          table={
            <DataTable
              columns={['Outcome', 'Offers', 'Share']}
              rows={outcomeSegments.map((s) => [
                s.label,
                s.value.toLocaleString('en-IN'),
                pct(offers.total > 0 ? s.value / offers.total : null),
              ])}
            />
          }
        >
          <StackedBar segments={outcomeSegments} total={offers.total} />
          <p className="mt-3 text-xs text-slate-500">
            {compact(offers.jobs_offered)} jobs produced these offers.
          </p>
        </ChartCard>

        <ChartCard
          title="Which choice took the job"
          subtitle="When most jobs go to the first choice, matching is working well."
          empty={ranks.accepted_offers === 0}
          emptyLabel="No offer was accepted in this window."
          table={
            <DataTable
              columns={['Rank', 'Acceptances']}
              rows={[
                ...rankBars.map((r) => [r.label, r.value.toLocaleString('en-IN')]),
                ['Mean rank', num(ranks.mean_rank)?.toFixed(2) ?? '—'],
                ['Worst rank seen', ranks.worst_rank?.toLocaleString('en-IN') ?? '—'],
              ]}
            />
          }
        >
          <HBars data={rankBars} color={ORDINAL[1]} />
          <dl className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-3">
            <div>
              <dt className="text-xs text-slate-500">Mean rank</dt>
              <dd
                className="text-sm font-semibold text-slate-900"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {num(ranks.mean_rank)?.toFixed(2) ?? '—'}
              </dd>
            </div>
            <div>
              <dt className="text-xs text-slate-500">Worst rank seen</dt>
              <dd
                className="text-sm font-semibold text-slate-900"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {ranks.worst_rank ?? '—'}
              </dd>
            </div>
          </dl>
        </ChartCard>

        <ChartCard
          title="Jobs with no partner"
          subtitle="Why some requests could not be matched. System outages are counted apart from a real shortage of partners."
          empty={noMatch.jobs_in_window === 0}
          table={
            <DataTable
              columns={['Measure', 'Value']}
              rows={[
                ['No partner available', noMatch.genuine.toLocaleString('en-IN')],
                ['System outage', noMatch.dispatch_unavailable.toLocaleString('en-IN')],
                ['Total with no partner', noMatch.total.toLocaleString('en-IN')],
                ['Jobs in this period', noMatch.jobs_in_window.toLocaleString('en-IN')],
                ['Rate (without outages)', pct(noMatch.rate)],
                ['Rate (with outages)', pct(noMatch.rate_including_outages)],
              ]}
            />
          }
        >
          <StackedBar
            segments={[
              { label: 'No partner available', value: noMatch.genuine, color: SERIES.two },
              {
                label: 'System outage',
                value: noMatch.dispatch_unavailable,
                color: SERIES.three,
              },
              {
                label: 'Matched or in progress',
                value: Math.max(noMatch.jobs_in_window - noMatch.total, 0),
                color: SERIES.one,
              },
            ]}
            total={noMatch.jobs_in_window}
          />
          <div className="mt-4 grid grid-cols-2 gap-4 border-t border-slate-100 pt-3">
            <div>
              <p className="text-xs text-slate-500">No-partner rate</p>
              <p
                className="text-sm font-semibold text-slate-900"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {pct(noMatch.rate)}
              </p>
              <p className="text-xs text-slate-400">without outages</p>
            </div>
            <div>
              <p className="text-xs text-slate-500">With outages</p>
              <p
                className="text-sm font-semibold text-slate-900"
                style={{ fontVariantNumeric: 'tabular-nums' }}
              >
                {pct(noMatch.rate_including_outages)}
              </p>
              <p className="text-xs text-slate-400">
                {compact(noMatch.dispatch_unavailable)} outage jobs
              </p>
            </div>
          </div>
        </ChartCard>

        <ChartCard
          title="Time to first offer"
          subtitle={`How long it took to send the first offer, across ${compact(latency.count)} requests.`}
          empty={latency.count === 0}
          table={
            <DataTable
              columns={['Measure', latency.unit]}
              rows={[
                ['Dispatches measured', compact(latency.count)],
                ['Minimum', dur(num(latency.min), latency.unit)],
                ['Typical (median)', dur(num(latency.p50), latency.unit)],
                ['Slowest 5% start at', dur(num(latency.p95), latency.unit)],
                ['Maximum', dur(num(latency.max), latency.unit)],
                ['Mean', dur(num(latency.mean), latency.unit)],
              ]}
            />
          }
        >
          <RangeStrip
            min={num(latency.min)}
            p50={num(latency.p50)}
            p95={num(latency.p95)}
            max={num(latency.max)}
            mean={num(latency.mean)}
            unit={latency.unit}
            color={SERIES.one}
          />
          <dl className="mt-4 grid grid-cols-3 gap-4 border-t border-slate-100 pt-3">
            {[
              ['Typical', dur(num(latency.p50), latency.unit)],
              ['Slowest 5% start at', dur(num(latency.p95), latency.unit)],
              ['Mean', dur(num(latency.mean), latency.unit)],
            ].map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-slate-500">{label}</dt>
                <dd
                  className="text-sm font-semibold text-slate-900"
                  style={{ fontVariantNumeric: 'tabular-nums' }}
                >
                  {value}
                </dd>
              </div>
            ))}
          </dl>
        </ChartCard>
      </div>

      <div className={`${STAT_GROUP} sm:grid-cols-3`}>
        <StatTile label="Jobs that got offers" value={compact(offers.jobs_offered)} />
        <StatTile label="Partners who got offers" value={compact(offers.partners_offered)} />
        <StatTile
          label="Offers per job"
          value={
            offers.jobs_offered > 0 ? (offers.total / offers.jobs_offered).toFixed(2) : '—'
          }
          hint="Higher means more partners were asked per job"
        />
      </div>
    </div>
  );
};
