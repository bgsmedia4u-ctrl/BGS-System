import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router-dom';
import axe from 'axe-core';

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
  },
}));

function makeChain(result = { data: [], error: null }) {
  const proxy = new Proxy(() => {}, {
    get(_target, prop) {
      if (prop === 'then') return (resolve) => resolve(result);
      if (prop === 'maybeSingle' || prop === 'single') {
        return () => Promise.resolve({ data: null, error: null });
      }
      return () => proxy;
    },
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
    },
  },
}));

vi.mock('../context/AuthContext', () => ({
  AuthProvider: ({ children }) => <>{children}</>,
  useAuth: () => authState,
}));

import LoginPage from '../pages/LoginPage';
import DashboardPage from '../pages/DashboardPage';
import AttendancePage from '../pages/AttendancePage';
import MarksPage from '../pages/MarksPage';
import StudentManagementPage from '../pages/StudentManagementPage';
import AdminPortalPage from '../pages/AdminPortalPage';
import TasksPage from '../pages/TasksPage';

function setMockRole(role) {
  if (!role) {
    authState.user = null;
    authState.profile = null;
    authState.isAdmin = false;
    authState.isOffice = false;
    return;
  }
  authState.user = { id: `u-${role}`, email: `${role}@bgs.edu`, user_metadata: { full_name: `Test ${role}` } };
  authState.profile = { id: `u-${role}`, name: `Test ${role}`, email: `${role}@bgs.edu`, role, status: 'approved' };
  authState.isAdmin = role === 'admin';
  authState.isOffice = role === 'office';
}

async function runAxeAudit(ui, route, role) {
  setMockRole(role);
  const { container } = render(<MemoryRouter initialEntries={[route]}>{ui}</MemoryRouter>);
  await waitFor(() => {
    expect(container.firstChild).toBeTruthy();
  });

  // Note: jsdom does not implement HTMLCanvasElement or CSS pixel painting,
  // so color-contrast is disabled here and verified programmatically in CSS/tokens.
  const results = await axe.run(container, {
    rules: {
      'color-contrast': { enabled: false },
    },
  });

  const severe = results.violations.filter(
    (v) => v.impact === 'critical' || v.impact === 'serious'
  );
  if (severe.length > 0) {
    console.error(
      `[axe-core ${route}] severe violations:`,
      severe.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.map((n) => n.html) }))
    );
  }
  expect(severe).toEqual([]);
}

describe('axe-core accessibility audits on key pages', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('LoginPage (/login) has 0 critical/serious axe violations', async () => {
    await runAxeAudit(<LoginPage />, '/login', null);
  });

  it('DashboardPage (/dashboard) has 0 critical/serious axe violations', async () => {
    await runAxeAudit(<DashboardPage />, '/dashboard', 'teacher');
  });

  it('AttendancePage (/attendance) has 0 critical/serious axe violations', async () => {
    await runAxeAudit(<AttendancePage />, '/attendance', 'teacher');
  });

  it('MarksPage (/marks) has 0 critical/serious axe violations', async () => {
    await runAxeAudit(<MarksPage />, '/marks', 'teacher');
  });

  it('StudentManagementPage (/students) has 0 critical/serious axe violations', async () => {
    await runAxeAudit(<StudentManagementPage />, '/students', 'admin');
  });

  it('AdminPortalPage (/admin) has 0 critical/serious axe violations', async () => {
    await runAxeAudit(<AdminPortalPage />, '/admin', 'admin');
  });

  it('TasksPage (/tasks) has 0 critical/serious axe violations', async () => {
    await runAxeAudit(<TasksPage />, '/tasks', 'teacher');
  });
});
