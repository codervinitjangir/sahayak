import React from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { RoadStrip, RoadsideScene } from './HeroCollageEnhancements';
import { useOptionalAuth } from '../../app/AuthProvider';
import { fleetService } from '../../services/fleet.service';

/** One line for fleets (ADR-062), only for a signed-in user while Fleet is switched on. */
export const FleetHeroLine: React.FC = () => {
  const auth = useOptionalAuth();
  return auth?.user ? <FleetHeroLineSignedIn /> : null;
};

const FleetHeroLineSignedIn: React.FC = () => {
  const q = useQuery({ queryKey: ['fleet', 'me'], queryFn: () => fleetService.me(), retry: false, staleTime: 60_000 });
  if (!q.data?.enabled) return null;
  return (
    <p className="hero__fleet">
      Run scooters for deliveries?{' '}
      <Link to="/owner/fleet">Sahayak Fleet</Link> times every breakdown and proves every repair.
    </p>
  );
};

export const Hero: React.FC = () => {
  return (
    <section className="hero" id="top">
      {/* Collage Art Background */}
      <div className="hero__collage">
        {/* Dark road with dashed lane markings */}
        <RoadStrip />

        {/* Cohesive car-and-mechanic illustration along the bottom road */}
        <RoadsideScene />
      </div>

      {/* Foreground Content */}
      <div className="hero__content">
        <h1 className="hero__headline">
          Vehicle breakdown?
          <br />
          <em>We come to you.</em>
        </h1>

        <p className="hero__sub">
          On-demand roadside assistance across Bengaluru.
          Certified mechanics and tow trucks at your doorstep —
          transparent pricing, no hidden charges.
        </p>

        <div style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'center', justifyContent: 'center', gap: '12px', marginTop: '16px' }}>
          <Link to="/owner/request" className="hero__cta">
            Request help
          </Link>
          <Link
            to="/partner/signup"
            style={{
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              padding: '12px 24px',
              borderRadius: '9999px',
              fontWeight: 600,
              fontSize: '14px',
              border: '1.5px solid #1B1712',
              color: '#1B1712',
              textDecoration: 'none',
              transition: 'all 0.15s ease',
            }}
          >
            Become a partner
          </Link>
        </div>
        <FleetHeroLine />
      </div>
    </section>
  );
};

export default Hero;
