import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Clock, LifeBuoy, MapPin, Radio } from 'lucide-react';
import { useJobs } from '../../features/jobs/hooks';
import { useAuth } from '../../app/AuthProvider';
import { StatusBadge } from '../../components/StatusBadge';
import { FleetLink } from '../../components/FleetLink';
import { SafetyStrip } from '../../components/SafetyStrip';
import { Skeleton } from '../../components/ui/Skeleton';
import type { JobStatus } from '../../types/jobs';

const TERMINAL: JobStatus[] = ['completed', 'cancelled', 'no_match_found'];

function greeting(now = new Date()): string {
  const h = now.getHours();
  if (h < 12) return 'Good morning';
  if (h < 17) return 'Good afternoon';
  return 'Good evening';
}

/**
 * Owner home. Minimal by design: a heading with the primary action beside it,
 * the request in flight (if any), and the request history as a plain divided
 * list — no card frames. Vehicles and account live on their own pages.
 */
export const OwnerHome: React.FC = () => {
  const { user } = useAuth();
  const { data: jobs = [], isLoading: isLoadingJobs } = useJobs();
  const activeJob = jobs.find((j) => !TERMINAL.includes(j.status));
  const firstName = (user?.name || '').trim().split(/\s+/)[0];

  return (
    <div className="w-full max-w-6xl px-4 sm:px-8 py-6">
      {/* Heading + primary action */}
      <header className="flex flex-col gap-6 lg:flex-row lg:items-end lg:justify-between pb-6 border-b border-line">
        <div>
          <p className="inline-flex items-center gap-1.5 text-sm font-medium text-ink-muted">
            <MapPin className="w-4 h-4" aria-hidden="true" />
            Roadside assistance in Bengaluru
          </p>
          <h1 className="mt-2 text-2xl sm:text-3xl tracking-tight">
            {firstName ? `${greeting()}, ${firstName}` : 'Stranded on the road?'}
          </h1>
          <p className="mt-2 text-ink-soft max-w-lg leading-relaxed">
            Tell us where you are and what happened. We match you with a verified partner nearby.
          </p>
        </div>
        <div className="w-full lg:w-[300px] shrink-0 space-y-3">
          <Link
            to="/owner/request"
            className="flex w-full items-center justify-center gap-2 min-h-[48px] rounded-control bg-[#111111] text-white text-[15px] font-semibold hover:opacity-90 transition-opacity"
          >
            <LifeBuoy className="w-5 h-5" aria-hidden="true" />
            Request help
          </Link>
          <SafetyStrip />
          <FleetLink membersOnly />
        </div>
      </header>

      {/* The request in flight comes first */}
      {activeJob && (
        <Link
          to={`/owner/jobs/${activeJob.id}`}
          className="mt-8 flex items-center gap-4 rounded-card bg-[#111111] text-white px-5 py-4 hover:opacity-95 transition-opacity"
        >
          <Radio className="w-5 h-5 shrink-0" aria-hidden="true" />
          <span className="min-w-0 flex-1">
            <span className="block text-xs font-semibold uppercase tracking-wider text-white/70">In progress</span>
            <span className="block font-semibold truncate">{activeJob.service_name || activeJob.service_code}</span>
          </span>
          <span className="text-sm font-semibold">Track</span>
          <ChevronRight className="w-4 h-4 shrink-0" aria-hidden="true" />
        </Link>
      )}

      {/* History: a plain divided list */}
      <section aria-labelledby="recent-jobs-heading" className="mt-10">
        <div className="flex items-baseline justify-between mb-2">
          <h2 id="recent-jobs-heading" className="text-lg font-semibold">
            Recent requests
          </h2>
          {jobs.length > 0 && (
            <span className="text-sm text-ink-muted tnum">
              {jobs.length} {jobs.length === 1 ? 'request' : 'requests'}
            </span>
          )}
        </div>

        {isLoadingJobs ? (
          <div className="space-y-3 pt-2">
            {[1, 2, 3].map((i) => (
              <Skeleton key={i} variant="rectangular" height={52} className="w-full" />
            ))}
          </div>
        ) : jobs.length === 0 ? (
          <div className="py-16 text-center border-t border-line">
            <Clock className="w-7 h-7 text-ink-muted mx-auto mb-2" aria-hidden="true" />
            <p className="font-semibold">No requests yet</p>
            <p className="text-sm text-ink-soft mt-1">
              When you ask for help, it will show up here and you can follow it live.
            </p>
          </div>
        ) : (
          <ul className="border-t border-line divide-y divide-line">
            {jobs.map((job) => (
              <li key={job.id}>
                <Link
                  to={`/owner/jobs/${job.id}`}
                  className="group grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_150px_130px_20px] items-center gap-3 sm:gap-6 py-4 -mx-3 px-3 rounded-[10px] hover:bg-white transition-colors"
                >
                  <div className="min-w-0">
                    <p className="font-semibold truncate">{job.service_name || job.service_code}</p>
                    <p className="text-sm text-ink-muted truncate">
                      {job.vehicle_number ? `${job.vehicle_number} · ` : ''}
                      {job.pickup_address_text || 'Pickup location'}
                    </p>
                  </div>
                  <div className="justify-self-end sm:justify-self-start">
                    <StatusBadge status={job.status} size="sm" />
                  </div>
                  <p className="hidden sm:block text-sm text-ink-muted tnum">
                    {new Date(job.requested_at).toLocaleDateString([], { day: 'numeric', month: 'short' })}
                    {' · '}
                    {new Date(job.requested_at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
                  </p>
                  <ChevronRight
                    className="hidden sm:block w-4 h-4 text-ink-muted group-hover:text-ink transition-colors"
                    aria-hidden="true"
                  />
                </Link>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
};
