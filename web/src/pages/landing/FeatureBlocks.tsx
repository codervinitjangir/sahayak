import React from 'react';
import { Link } from 'react-router-dom';
import {
  MapPin, Navigation, ShieldCheck, BadgeCheck, Truck, Wallet, ArrowRight,
} from 'lucide-react';

interface Row {
  icon: React.ReactNode;
  title: string;
  sub: string;
}

const ownerSteps: Row[] = [
  { icon: <MapPin size={18} />, title: 'Location pinpointed', sub: 'Share your GPS spot and describe the issue' },
  { icon: <Navigation size={18} />, title: 'Partner dispatched & en route', sub: 'Watch them move on the map with a live ETA' },
  { icon: <ShieldCheck size={18} />, title: 'Fixed on-site', sub: 'Status updates from dispatch to completion' },
];

const partnerChecks: Row[] = [
  { icon: <BadgeCheck size={18} />, title: 'KYC-verified identity', sub: 'Aadhaar, PAN & driving licence checks' },
  { icon: <Truck size={18} />, title: 'Vehicle & equipment verified', sub: 'Tow trucks, repair vans & tools' },
  { icon: <Wallet size={18} />, title: 'Transparent settlement', sub: 'Final price confirmed when the job is completed' },
];

const RowList: React.FC<{ title: string; rows: Row[]; children?: React.ReactNode }> = ({ title, rows, children }) => (
  <div className="feature-block__visual">
    <div className="feature-list__title">{title}</div>
    <div className="feature-list">
      {rows.map((r) => (
        <div key={r.title} className="feature-list__row">
          <span className="feature-list__icon">{r.icon}</span>
          <div>
            <div className="feature-list__name">{r.title}</div>
            <div className="feature-list__sub">{r.sub}</div>
          </div>
        </div>
      ))}
    </div>
    {children}
  </div>
);

export const FeatureBlocks: React.FC = () => {
  return (
    <section id="for-partners" className="feature-blocks">
      {/* ── For vehicle owners: request + live tracking ── */}
      <div className="feature-block">
        <div>
          <p className="feature-block__eyebrow">FOR VEHICLE OWNERS</p>
          <h3 className="feature-block__heading">
            Request help. Track your mechanic live.
          </h3>
          <p className="feature-block__body">
            Share your location and describe the issue. We match the best certified
            mechanic or tow truck near you, and you follow them on the map until the
            job is done. No waiting on hold.
          </p>
          <div className="feature-block__actions">
            <Link to="/owner/request" className="feature-block__cta">
              Request help <ArrowRight size={16} aria-hidden="true" />
            </Link>
            <a href="#how-it-works" className="feature-block__cta feature-block__cta--ghost">
              See how it works
            </a>
          </div>
        </div>
        <RowList title="Live dispatch" rows={ownerSteps} />
      </div>

      {/* ── For partners: join + trust & verification ── */}
      <div className="feature-block feature-block--reverse">
        <div>
          <p className="feature-block__eyebrow">FOR PARTNERS</p>
          <h3 className="feature-block__heading">
            Join a verified network. Get matched to nearby jobs.
          </h3>
          <p className="feature-block__body">
            Mechanics and tow operators get jobs in their area and accept with one tap.
            Every partner is KYC-verified, so customers trust who shows up.
          </p>
          <div className="feature-block__actions">
            <Link to="/partner/signup" className="feature-block__cta">
              Become a partner <ArrowRight size={16} aria-hidden="true" />
            </Link>
          </div>
        </div>
        <RowList title="Verification & trust" rows={partnerChecks}>
          <div className="cohort-badges">
            <span className="cohort-badge">Certified mechanics</span>
            <span className="cohort-badge">Tow operators</span>
            <span className="cohort-badge">Tyre specialists</span>
            <span className="cohort-badge">Battery specialists</span>
          </div>
        </RowList>
      </div>
    </section>
  );
};
