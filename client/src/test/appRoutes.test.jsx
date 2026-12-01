import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';

const { authState } = vi.hoisted(() => ({
  authState: {
    user: null,
    profile: null,
    loading: false,
    isAdmin: false,
    isOffice: false,
    logout: vi.fn(),
    updatePhone: vi.fn(),
    loginWithGoogle: vi.fn(),
  }
}));

function makeChain(result = { data: [], error: null }) {
  const proxy = new Proxy(() => {}, {
    get(_target, prop) {
      if (prop === 'then') {
        return (resolve) => resolve(result);
      }
      if (prop === 'maybeSingle' || prop === 'single') {
        return () => Promise.resolve({ data: null, error: null });
      }
      return () => proxy;
    }
  });
  return proxy;
}

vi.mock('../api/supabase', () => ({
  supabase: {
    from: () => makeChain({ data: [], error: null }),
    rpc: () => Promise.resolve({ data: null, error: null }),
    functions: { invoke: () => Promise.resolve({ data: {}, error: null }) },
    auth: {
      getSession: () => Promise.resolve({ data: { session: null }, error: null }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      signInWithPassword: vi.fn(),
      signOut: vi.fn(),
    }
  }
}));

vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }) => <>{children}</>,
  useAuth: () => authState,
}));

import App from '../App';

function setRole(role) {
  if (!role) {
    authState.user = null;
    authState.profile = null;
    authState.isAdmin = false;
    authState.isOffice = false;
    return;
  }
  authState.user = { id: `user-${role}`, email: `${role}@bgs.edu`, user_metadata: { full_name: `Test ${role}` } };
  authState.profile = { id: `user-${role}`, name: `Test ${role}`, email: `${role}@bgs.edu`, role, status: 'approved' };
  authState.isAdmin = role === 'admin';
  authState.isOffice = role === 'office';
}

async function renderRoute(path, role = null) {
  setRole(role);
  const view = render(
    <MemoryRouter initialEntries={[path]}>
      <App />
    </MemoryRouter>
  );
  await waitFor(() => {
    expect(view.container.textContent).not.toContain('Loading modules...');
  }, { timeout: 5000 });
  return view;
}

describe('App route smoke tests across roles', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it.each([
    '/login',
    '/admin-login',
    '/register',
    '/privacy',
    '/terms',
  ])('renders public route %s', async (route) => {
    const view = await renderRoute(route, null);
    expect(view.container.firstChild).toBeTruthy();
  });

  it.each([
    '/dashboard',
    '/student/stu-1',
    '/report',
    '/report/2026-12-05',
    '/attendance',
    '/marks',
    '/meetings',
    '/analytics',
    '/leave',
    '/syllabus',
    '/timetable',
    '/tasks',
    '/students',
    '/settings',
    '/free-teachers',
    '/nonexistent-route',
  ])('renders teacher route %s without crashing', async (route) => {
    const view = await renderRoute(route, 'teacher');
    expect(view.container.firstChild).toBeTruthy();
  });

  it.each([
    '/admin',
    '/admin-portal',
    '/admin/attendance',
    '/students',
    '/personnel',
    '/academic',
    '/admin/export',
    '/admin/timetable',
    '/admin/tasks',
    '/transportation',
    '/alumni',
    '/office',
    '/settings',
    '/free-teachers',
  ])('renders admin route %s without crashing', async (route) => {
    const view = await renderRoute(route, 'admin');
    expect(view.container.firstChild).toBeTruthy();
  });

  it('renders /office route for office role and blocks teacher routes', async () => {
    const officeView = await renderRoute('/office', 'office');
    expect(officeView.container.textContent).toContain('Biometric Attendance Upload');

    const redirectView = await renderRoute('/dashboard', 'office');
    await waitFor(() => {
      expect(redirectView.container.textContent).toContain('Biometric Attendance Upload');
    });
  });
});
