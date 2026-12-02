import React from 'react';
import { AccountSection } from './AccountSection';
import { FleetLink } from '../../components/FleetLink';
import { ComingSoonServices, OWNER_COMING_SOON } from '../../components/ComingSoonServices';

/** Profile, data export, account deletion — and what is coming next. */
export const OwnerAccountPage: React.FC = () => (
  <div className="w-full max-w-3xl px-4 sm:px-8 py-6 space-y-10">
    <header className="pb-6 border-b border-line">
      <h1 className="text-2xl sm:text-3xl tracking-tight">Account</h1>
      <p className="mt-2 text-ink-soft">Your profile and your data.</p>
    </header>
    <FleetLink />
    <AccountSection />
    <ComingSoonServices side="owner" items={OWNER_COMING_SOON} note="Not bookable yet" />
  </div>
);
