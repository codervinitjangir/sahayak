import React from 'react';

import { AnalyticsMatching, StrategyArm, num } from '../../types/admin';
import {
  ChartCard,
  DataTable,
  DivergingBars,
  GroupedBars,
  HeroFigure,
  StackedBar,
  StatTile,
  STAT_GROUP,
} from '../../features/admin/viz/primitives';
import { DIVERGING, SERIES, compact, humanise, pct } from '../../features/admin/viz/tokens';

/** The five scoring components, in the order ADR-009 weights them. */
const COMPONENTS = [
  'distance_score',
  'load_score',
  'skill_score',
  'rating_score',
] as const;

function armValues(arm: StrategyArm): (number | null)[] {
  return [
    num(arm.mean_distance_score),
    num(arm.mean_load_score),
    num(arm.mean_skill_score),
    num(arm.mean_rating_score),
  ];
}

/**
 * Matching: does the weighted engine actually pick differently from "nearest",
 * and when it does, which component made it?
 *
 * This is the panel the project is defended on. The hero is the divergence rate,
 * because if it were zero the weighted engine would not be degraded — it would
 * be *identical* to the naive baseline it exists to beat, which is exactly what
 * the rating-pipeline bug caused before 2026-09-29 (0.0% blind, 70.0% with real
 * ratings).
 */
export const MatchingPanel: React.FC<{ data: AnalyticsMatching }> = ({ data }) => {
  const { divergence, weighted_diverged: weighted, also_nearest: nearest, attribution } = data;

  const deltaRows = COMPONENTS.map((key) => ({
    label: humanise(key),
    value: num(attribution.deltas[key]),
    muted: attribution.constant_components.includes(key),
  }));

  return (
    <div className="space-y-5">
      <section className="rounded-[16px] border border-[#F0EADB] bg-white p-6 shadow-2xs">
        <div className="flex flex-wrap items-end justify-between gap-6">
          <HeroFigure
            label="Skipped the nearest partner"
            value={pct(divergence.rate)}
            caption={`${compact(divergence.diverged)} of ${compact(
              divergence.first_offers
            )} jobs were first offered to someone other than the closest partner`}
          />
          <div className="text-right">
            <p className="text-xs text-[#5B5346] font-medium">Main reason</p>
            <p className="text-lg font-bold text-[#1B1712]">
              {attribution.driver ? humanise(attribution.driver) : '—'}
            </p>
            <p className="max-w-[18rem] text-xs text-slate-400">
              {attribution.driver
                ? 'The factor that differed most when the closest partner was skipped.'
                : 'No single factor stood out.'}
            </p>
          </div>
        </div>
        {divergence.rate === 0 && divergence.first_offers > 0 && (
          <p className="mt-4 rounded-lg bg-[#FAF7F0] p-3 text-xs text-[#5B5346]">
            0% means every job in this period was offered to the closest partner first.
          </p>
        )}
      </section>


      <ChartCard
        title="Matching factors: skipped nearest vs chose nearest"
        subtitle="Average score of each factor (0 to 1) in both groups."
        empty={divergence.first_offers === 0}
        emptyLabel="No first offers in this window, so there is nothing to compare."
        table={
          <DataTable
            columns={['Component', 'Diverged', 'Chose nearest', 'Difference']}
            rows={COMPONENTS.map((key, i) => [
              humanise(key),
              armValues(weighted)[i]?.toFixed(4) ?? '—',
              armValues(nearest)[i]?.toFixed(4) ?? '—',
              num(attribution.deltas[key])?.toFixed(4) ?? '—',
            ])}
          />
        }
      >
        <GroupedBars
          categories={COMPONENTS.map(humanise)}
          series={[
            { label: 'Skipped nearest', color: SERIES.one, values: armValues(weighted) },
            { label: 'Chose nearest', color: SERIES.two, values: armValues(nearest) },
          ]}
          max={1}
        />
      </ChartCard>

      <div className="grid gap-5 lg:grid-cols-2">
        <ChartCard
          title="How much each factor differed"
          subtitle="Average difference between the two groups for each factor."
          empty={attribution.diverged_offers === 0}
          emptyLabel="Nothing diverged, so there is no difference to attribute."
          table={
            <DataTable
              columns={['Component', 'Difference', 'Std. dev.', 'Status']}
              rows={COMPONENTS.map((key) => [
                humanise(key),
                num(attribution.deltas[key])?.toFixed(4) ?? '—',
                num(attribution.stddev[key])?.toFixed(4) ?? '—',
                attribution.constant_components.includes(key)
                  ? 'constant — excluded'
                  : attribution.driver === key
                    ? 'driver'
                    : 'eligible',
              ])}
            />
          }
        >
          <DivergingBars
            rows={deltaRows}
            positive={DIVERGING.positive}
            negative={DIVERGING.negative}
          />
          {attribution.constant_components.length > 0 && (
            <p className="mt-3 text-xs text-slate-500">
              <strong>{attribution.constant_components.map(humanise).join(', ')}</strong>{' '}
              {attribution.constant_components.length === 1 ? 'was' : 'were'} the same for every
              partner in this period, so {attribution.constant_components.length === 1 ? 'it' : 'they'} could
              not have changed any decision.
            </p>
          )}
        </ChartCard>

        <ChartCard
          title="Did the two groups behave differently?"
          subtitle="Acceptance rate in each group. Skipping the closest partner only helps if the chosen partner still accepts."
          empty={divergence.first_offers === 0}
          table={
            <DataTable
              columns={['Group', 'Offers', 'Answered', 'Accepted', 'Acceptance rate']}
              rows={[
                [
                  'Diverged',
                  weighted.offers.toLocaleString('en-IN'),
                  weighted.answered.toLocaleString('en-IN'),
                  weighted.accepted.toLocaleString('en-IN'),
                  pct(weighted.acceptance_rate),
                ],
                [
                  'Chose nearest',
                  nearest.offers.toLocaleString('en-IN'),
                  nearest.answered.toLocaleString('en-IN'),
                  nearest.accepted.toLocaleString('en-IN'),
                  pct(nearest.acceptance_rate),
                ],
              ]}
            />
          }
        >
          <StackedBar
            segments={[
              { label: 'Diverged', value: divergence.diverged, color: SERIES.one },
              {
                label: 'Chose nearest',
                value: divergence.agreed_with_nearest,
                color: SERIES.two,
              },
            ]}
            total={divergence.first_offers}
          />
          <GroupedBars
            categories={['Acceptance rate']}
            series={[
              {
                label: 'Diverged',
                color: SERIES.one,
                values: [weighted.acceptance_rate ?? null],
              },
              {
                label: 'Chose nearest',
                color: SERIES.two,
                values: [nearest.acceptance_rate ?? null],
              },
            ]}
            max={1}
            format={(v) => `${(v * 100).toFixed(1)}%`}
          />
        </ChartCard>
      </div>

      <div className={`${STAT_GROUP} sm:grid-cols-2 lg:grid-cols-4`}>
        <StatTile
          label="Jobs compared"
          value={compact(divergence.first_offers)}
          hint="First offer of each job"
        />
        <StatTile label="Diverged" value={compact(divergence.diverged)} />
        <StatTile label="Chose the nearest" value={compact(divergence.agreed_with_nearest)} />
        <StatTile
          label="Factors that differed"
          value={
            attribution.eligible_components.length > 0
              ? attribution.eligible_components.map(humanise).join(', ')
              : 'none'
          }
          hint={`${attribution.constant_components.length} stayed the same`}
        />
      </div>
    </div>
  );
};
