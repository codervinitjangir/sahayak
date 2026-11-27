import { beforeEach, describe, it, expect, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const logout = vi.fn();
vi.mock('../../src/app/AuthProvider', () => ({
  useAuth: () => ({ user: { name: 'Asha Rao', phone: '+91 90000 00901', role: 'owner' }, logout }),
}));

import { OwnerSidebar } from '../../src/components/OwnerSidebar';

const renderAt = (path: string) =>
  render(
    <MemoryRouter initialEntries={[path]}>
      <OwnerSidebar />
    </MemoryRouter>
  );

describe('OwnerSidebar', () => {
  beforeEach(() => window.localStorage.clear());

  it('links to every owner page', () => {
    renderAt('/owner');
    const hrefs = ['Home', 'Request help', 'Vehicles', 'Account'].map((name) =>
      screen.getByRole('link', { name }).getAttribute('href')
    );
    expect(hrefs).toEqual(['/owner', '/owner/request', '/owner/vehicles', '/owner/account']);
  });

  it('marks only the current page active (Home does not stay lit on sub-pages)', () => {
    renderAt('/owner/vehicles');
    expect(screen.getByRole('link', { name: 'Vehicles' })).toHaveAttribute('aria-current', 'page');
    expect(screen.getByRole('link', { name: 'Home' })).not.toHaveAttribute('aria-current');
  });

  it('shows who is signed in and signs out', () => {
    renderAt('/owner');
    expect(screen.getByText('Asha Rao')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(logout).toHaveBeenCalledTimes(1);
  });

  it('collapses to an icon rail, keeps link names for screen readers, and remembers it', () => {
    const { unmount } = renderAt('/owner');
    fireEvent.click(screen.getByRole('button', { name: 'Collapse sidebar' }));

    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.queryByText('Asha Rao')).not.toBeInTheDocument();
    // Visible label is gone, accessible name is not.
    expect(screen.getByRole('link', { name: 'Vehicles' })).toBeInTheDocument();
    expect(screen.getByText('Vehicles')).toHaveClass('sr-only');

    unmount();
    renderAt('/owner');
    expect(screen.getByRole('button', { name: 'Expand sidebar' })).toBeInTheDocument();
  });
});
