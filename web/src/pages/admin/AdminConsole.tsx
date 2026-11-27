import React, { useState } from 'react';
import { Link, useNavigate, useParams } from 'react-router-dom';
import { LogoMark } from '../../components/Logo';
import {
  AlertTriangle,
  ArrowLeft,
  BarChart3,
  Compass,
  Globe,
  LogOut,
  RefreshCw,
  ShieldCheck,
  Zap,
  ClipboardList,
  Users,
  ScrollText,
  Flag,
} from 'lucide-react';

import { ApiError } from '../../services/api';
import { useAuth } from '../../app/AuthProvider';
import { SidebarToggle, useSidebarCollapsed } from '../../components/SidebarCollapse';
import {
  WINDOW_PRESETS,
  WindowPreset,
  useDispatch,
  useMatching,
  useOverview,
} from '../../features/admin/hooks';
import { OverviewPanel } from './OverviewPanel';
import { DispatchPanel } from './DispatchPanel';
import { MatchingPanel } from './MatchingPanel';
import { PartnersPanel } from './PartnersPanel';
import { AuditPanel, CataloguePanel, JobsBoardPanel, OwnersPanel, StaffPanel } from './BackOfficePanels';
import { DisputesPanel } from './DisputesPanel';
import { SkillRequestsPanel } from './SkillRequestsPanel';
import { ReportedMessagesPanel } from './ReportedMessagesPanel';
import '../partner/partner.css';

type TabId = 'overview' | 'dispatch' | 'matching' | 'jobs' | 'disputes' | 'partners' | 'owners' | 'catalogue' | 'staff' | 'audit';

/** Sidebar groups — the same "label, then items" rhythm as the partner console. */
const NAV_SECTIONS: { label: string; ids: TabId[] }[] = [
  { label: 'Reports', ids: ['overview', 'dispatch', 'matching'] },
  { label: 'Operations', ids: ['jobs', 'disputes', 'partners', 'owners'] },
  { label: 'Settings', ids: ['catalogue', 'staff', 'audit'] },
];

const TABS: { id: TabId; label: string; blurb: string; Icon: React.ElementType }[] = [
  { id: 'overview', label: 'Overview', blurb: 'Jobs, completion and partner supply', Icon: BarChart3 },
  { id: 'dispatch', label: 'Dispatch', blurb: 'Offers, acceptance and latency', Icon: Zap },
  { id: 'matching', label: 'Matching', blurb: 'Weighted engine vs pure-nearest', Icon: Compass },
  { id: 'jobs', label: 'Jobs', blurb: 'Live board, staff cancel', Icon: ClipboardList },
  { id: 'disputes', label: 'Reports', blurb: 'Owner problem reports', Icon: Flag },
  { id: 'partners', label: 'Partners', blurb: 'Mechanic verification & KYC approval', Icon: ShieldCheck },
  { id: 'owners', label: 'Owners', blurb: 'Search, suspend, reinstate', Icon: Users },
  { id: 'catalogue', label: 'Pricing', blurb: 'Service base prices', Icon: ClipboardList },
  { id: 'staff', label: 'Staff', blurb: 'Accounts, roles, invites', Icon: Users },
  { id: 'audit', label: 'Audit', blurb: 'Every staff action', Icon: ScrollText },
];

const REPORT_COPY: Partial<Record<TabId, { title: string; blurb: string }>> = {
  overview: { title: 'Overview', blurb: 'Jobs, completion and partner supply for the selected period.' },
  dispatch: { title: 'Dispatch', blurb: 'How offers were answered, how far down the ranking acceptances came from, and how fast dispatch was.' },
  matching: { title: 'Matching', blurb: 'How often the closest partner was skipped for a better match, and why.' },
};

// Tabs that are operations, not time-windowed reports.
const OPS_TABS: TabId[] = ['jobs', 'disputes', 'partners', 'owners', 'catalogue', 'staff', 'audit'];
const OPS_COPY: Record<string, { tag: string; title: string; blurb: string }> = {
  jobs: { tag: 'Live Ops', title: 'Live jobs board', blurb: 'Every job still in motion, with who to call. Cancelling here notifies both sides and is recorded in the audit log.' },
  disputes: { tag: 'Support', title: 'Problem reports', blurb: 'What owners reported after a job, with the price history and tow photos. Resolving, rejecting or recording a refund is audited.' },
  partners: { tag: 'Verification', title: 'Partner verification', blurb: 'Review new partners, check their documents and tools, and approve or reject them.' },
  owners: { tag: 'Accounts', title: 'Vehicle owners', blurb: 'Search owners and suspend or reinstate an account. Suspension is audited and blocks every request the owner makes.' },
  catalogue: { tag: 'Catalogue', title: 'Service pricing', blurb: 'The base price each new request is estimated at. Every change needs a reason and is recorded in the audit log.' },
  staff: { tag: 'Access', title: 'Staff accounts', blurb: 'Who can use this console and what each role may change. Invites are single-use and tied to one mobile number.' },
  audit: { tag: 'Compliance', title: 'Audit log', blurb: 'A permanent record of every staff action: who did what, when and why.' },
};

/**
 * The Admin Operations Console.
 *
 * Fully unified with the Partner Console design language:
 * - Partner-shell sidebar layout with neutral canvas and white surfaces
 * - Active navigation pills (.nav-active-pill)
 * - Scoped global time window filter above all reporting panels
 */
export const AdminConsole: React.FC = () => {
  const navigate = useNavigate();
  const { tab } = useParams<{ tab?: string }>();
  const active: TabId = TABS.some((t) => t.id === tab) ? (tab as TabId) : 'overview';
  const isOps = OPS_TABS.includes(active);
  const [preset, setPreset] = useState<WindowPreset>('7d');
  const { logout } = useAuth();
  const [collapsed, toggleCollapsed] = useSidebarCollapsed();

  const overview = useOverview(preset, { enabled: active === 'overview' });
  const dispatch = useDispatch(preset, { enabled: active === 'dispatch' });
  const matching = useMatching(preset, { enabled: active === 'matching' });

  const query =
    active === 'overview' ? overview : active === 'dispatch' ? dispatch : matching;

  return (
    <div className="partner-shell">
      {/* ── Admin Operations Sidebar (Matching Partner Console UI/UX) ── */}
      <aside
        aria-label="Admin Navigation Sidebar"
        className={`partner-sidebar ${collapsed ? 'partner-sidebar--collapsed' : ''}`}
      >
        <div>
          {/* Brand Header */}
          <div className="sb-brand mb-6 pb-4 border-b border-[#F0EADB] flex items-center justify-between gap-2">
            <Link to="/admin" className="block group focus:outline-none">
              <span className="flex items-center gap-2.5">
              <LogoMark className="w-9 h-9 shrink-0" />
              <span className="sb-text min-w-0">
                <span className="font-display font-medium text-xl tracking-tight text-[#1B1712] block leading-tight">
                  Sahayak
                </span>
                <span className="text-xs font-bold text-[#6F6757] tracking-wider uppercase block mt-0.5">
                  Operations &amp; Analytics
                </span>
              </span>
            </span>
            </Link>
            <SidebarToggle collapsed={collapsed} onToggle={toggleCollapsed} />
          </div>

          {NAV_SECTIONS.map((section, si) => (
            <div key={section.label}>
              <div
                className={`partner-sidebar__label text-xs font-bold tracking-wider text-[#6F6757] uppercase px-3 mb-2 ${
                  si === 0 ? 'mt-4' : 'mt-6'
                }`}
              >
                {section.label}
              </div>
              <nav aria-label={section.label} className="partner-sidebar__nav space-y-1 w-full">
                {section.ids.map((id) => {
                  const { label, Icon } = TABS.find((t) => t.id === id)!;
                  const isActive = active === id;
                  return (
                    <button
                      key={id}
                      type="button"
                      aria-current={isActive ? 'page' : undefined}
                      onClick={() => navigate(`/admin/${id}`)}
                      title={label}
                      className={`w-full text-left flex items-center gap-3 px-3.5 py-2.5 text-sm font-semibold cursor-pointer transition-all ${
                        isActive
                          ? 'nav-active-pill'
                          : 'text-[#5B5346] hover:text-[#1B1712] rounded-[10px] hover:bg-[#FAF7F0]/70'
                      }`}
                    >
                      <Icon className={`w-4 h-4 shrink-0 ${isActive ? 'text-[#1B1712]' : 'text-[#6F6757]'}`} />
                      <span className="sb-text">{label}</span>
                    </button>
                  );
                })}
              </nav>
            </div>
          ))}

          {/* Owner and partner screens are not reachable from an admin login
              (the backend answers them with 403), so no shortcuts to them. */}
          <nav className="partner-sidebar__nav space-y-1 w-full mt-6">
            <Link
              to="/"
              title="Public website"
              className="w-full text-left flex items-center gap-3 px-3.5 py-2.5 text-sm font-semibold text-[#5B5346] hover:text-[#1B1712] rounded-[10px] hover:bg-[#FAF7F0]/70 transition-all"
            >
              <Globe className="w-4 h-4 text-[#5B5346] shrink-0" />
              <span className="sb-text">Public website</span>
            </Link>
          </nav>
        </div>

        {/* Bottom profile card + sign out (same card as partner and owner) */}
        <div className="sb-card max-lg:hidden p-3 rounded-card bg-white border border-line flex items-center gap-3 mt-6">
          <span
            aria-hidden="true"
            className="w-10 h-10 rounded-full bg-[#111111] text-white flex items-center justify-center text-sm font-semibold shrink-0"
          >
            A
          </span>
          <div className="sb-text min-w-0 flex-1 leading-tight">
            <div className="text-sm font-semibold text-[#1B1712] truncate">Operations</div>
            <div className="text-xs text-[#6F6757] truncate">Admin access</div>
          </div>
          <button
            type="button"
            onClick={logout}
            title="Sign out"
            aria-label="Sign out"
            className="shrink-0 min-w-[40px] min-h-[40px] inline-flex items-center justify-center rounded-[10px] text-[#6F6757] hover:text-[#B91C1C] hover:bg-[#FAF7F0] transition-colors"
          >
            <LogOut className="w-4 h-4" aria-hidden="true" />
          </button>
        </div>
      </aside>

      {/* ── Main Canvas ── */}
      <main className="partner-main-canvas flex flex-col min-w-0">
        {/* Executive Header & Filter Bar */}
        <div className="w-full flex flex-col md:flex-row md:items-center justify-between gap-4 mb-6 pb-4 border-b border-[#F0EADB]">
          <div>
            <p className="text-xs font-bold uppercase tracking-wider text-[#6F6757] mb-1.5">
              {isOps ? OPS_COPY[active].tag : 'Reports'}
            </p>
            <h1 className="text-2xl sm:text-3xl tracking-tight text-[#1B1712]">
              {isOps ? OPS_COPY[active].title : REPORT_COPY[active]?.title}
            </h1>
            <p className="mt-1 text-sm text-[#5B5346] max-w-2xl leading-relaxed">
              {isOps
                ? OPS_COPY[active].blurb
                : REPORT_COPY[active]?.blurb}
            </p>
          </div>

          {/* Time window + refresh, one row (report tabs only) */}
          {!isOps && (
            <div className="flex items-center gap-2 shrink-0">
              <div
                role="group"
                aria-label="Time window"
                className="flex items-center gap-1 bg-white p-1 rounded-[12px] border border-[#F0EADB]"
              >
                {WINDOW_PRESETS.map((p) => (
                  <button
                    key={p.id}
                    type="button"
                    onClick={() => setPreset(p.id)}
                    aria-pressed={preset === p.id}
                    className={`whitespace-nowrap rounded-[8px] px-3 py-1.5 text-xs font-semibold transition-all ${
                      preset === p.id
                        ? 'bg-[#111111] text-white shadow-2xs'
                        : 'text-[#5B5346] hover:text-[#1B1712] hover:bg-[#FAF7F0]'
                    }`}
                  >
                    {p.label}
                  </button>
                ))}
              </div>

              <button
                type="button"
                onClick={() => query.refetch()}
                disabled={query.isFetching}
                className="flex items-center gap-1.5 rounded-[12px] border border-[#F0EADB] bg-white hover:bg-[#FAF7F0] px-3.5 h-[38px] text-xs font-semibold text-[#1B1712] transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`h-3.5 w-3.5 text-[#111111] ${query.isFetching ? 'animate-spin' : ''}`}
                  aria-hidden="true"
                />
                <span>Refresh</span>
              </button>
            </div>
          )}
        </div>

        {!isOps && (
          <div className="mb-5">
            <WindowCaption
              from={query.data?.window.requested_from ?? null}
              firstJob={query.data?.window.first_job_at ?? null}
              lastJob={query.data?.window.last_job_at ?? null}
            />
          </div>
        )}

        {/* Panel Rendering */}
        {active === 'partners' ? (
          <PartnersPanel />
        ) : active === 'jobs' ? (
          <JobsBoardPanel />
        ) : active === 'owners' ? (
          <OwnersPanel />
        ) : active === 'catalogue' ? (
          <div className="space-y-8">
            <SkillRequestsPanel />
            <CataloguePanel />
          </div>
        ) : active === 'staff' ? (
          <StaffPanel />
        ) : active === 'disputes' ? (
          <div className="space-y-8">
            <DisputesPanel />
            <ReportedMessagesPanel />
          </div>
        ) : active === 'audit' ? (
          <AuditPanel />
        ) : query.isError ? (
          <AnalyticsError error={query.error} />
        ) : query.data ? (
          <div className={query.isFetching ? 'opacity-60 transition-opacity' : 'transition-opacity'}>
            {active === 'overview' && overview.data && <OverviewPanel data={overview.data} />}
            {active === 'dispatch' && dispatch.data && <DispatchPanel data={dispatch.data} />}
            {active === 'matching' && matching.data && <MatchingPanel data={matching.data} />}
          </div>
        ) : (
          <div className="py-24 text-center">
            <RefreshCw className="w-6 h-6 text-[#111111] animate-spin mx-auto mb-3" />
            <p className="text-sm font-semibold text-[#5B5346]">Loading report…</p>
          </div>
        )}
      </main>
    </div>
  );
};

/** What the window actually covered, which is rarely what was asked for. */
const WindowCaption: React.FC<{
  from: string | null;
  firstJob: string | null;
  lastJob: string | null;
}> = ({ from, firstJob, lastJob }) => {
  if (!firstJob && !lastJob) {
    return <p className="text-xs text-[#6F6757]">No jobs in this window</p>;
  }
  const fmt = (iso: string | null) =>
    iso ? new Date(iso).toLocaleString('en-IN', { dateStyle: 'medium', timeStyle: 'short' }) : '—';
  return (
    <p className="text-xs text-[#5B5346]">
      Data from {fmt(firstJob)} to {fmt(lastJob)}
      {from && <span className="text-[#6F6757]"> · asked from {fmt(from)}</span>}
    </p>
  );
};

/**
 * 403s and 500 error presentation matching the partner design tokens.
 */
const AnalyticsError: React.FC<{ error: unknown }> = ({ error }) => {
  const apiError = error instanceof ApiError ? error : null;
  const isForbidden = apiError?.status === 403;

  return (
    <div className="rounded-[16px] border border-[#FDE68A] bg-[#FFFBEB] p-6 shadow-2xs">
      <h2 className="flex items-center gap-2 text-sm font-bold text-[#92400E]">
        <AlertTriangle className="h-4 w-4 text-[#D97706]" aria-hidden="true" />
        {isForbidden ? 'This account is not an administrator' : 'Could not load the report'}
      </h2>
      <p className="mt-2 max-w-2xl text-xs leading-relaxed text-[#92400E]">
        {isForbidden ? (
          <>
            The analytics endpoints are admin-only, and admin access is granted directly in the
            database rather than through any screen — there is deliberately no way to claim it by
            presenting a token. Ask the Sahayak team to provision this account.
          </>
        ) : (
          <>
            {apiError?.message ?? 'The request failed.'}
            {apiError?.code && (
              <>
                {' '}
                <code className="rounded bg-[#FEF3C7] px-1 py-0.5 font-mono text-xs font-bold text-[#92400E]">
                  {apiError.code}
                </code>
              </>
            )}
            {apiError?.requestId && (
              <span className="block pt-1 text-[#B45309]">
                Request id {apiError.requestId} — quote this when reporting it.
              </span>
            )}
          </>
        )}
      </p>
      <Link
        to="/owner"
        className="mt-4 inline-flex items-center gap-1.5 text-xs font-semibold text-[#92400E] underline hover:text-[#78350F]"
      >
        <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
        Back to the app
      </Link>
    </div>
  );
};

export default AdminConsole;
