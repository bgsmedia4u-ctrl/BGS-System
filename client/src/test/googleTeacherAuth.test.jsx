import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../context/AuthContext';
import { saveReport } from '../api/reportService';
import { ErrorBanner } from '../components/StateViews';

const mockState = vi.hoisted(() => ({
  sessionUser: null,
  rpcResult: { data: null, error: null },
  rpcCalls: [],
  signInWithOAuthCalls: [],
  reportUpsertResults: [],
  reportUpsertCalls: [],
}));

vi.mock('../api/supabase', () => ({
  supabase: {
    from: (table) => {
      if (table === 'weekly_reports') {
        return {
          upsert: (payload, opts) => {
            mockState.reportUpsertCalls.push({ payload, opts });
            const nextResult = mockState.reportUpsertResults.shift() || { data: { id: 'rep-1' }, error: null };
            return {
              select: () => ({
                single: () => Promise.resolve(nextResult),
              }),
            };
          },
        };
      }
      return {
        select: () => ({
          eq: () => ({
            maybeSingle: () => Promise.resolve({ data: null, error: null }),
          }),
          order: () => ({
            order: () => Promise.resolve({ data: [], error: null }),
          }),
          limit: () => ({
            maybeSingle: () => Promise.resolve({ data: null, error: null }),
          }),
        }),
      };
    },
    rpc: (fnName, params) => {
      mockState.rpcCalls.push({ fnName, params });
      return Promise.resolve(mockState.rpcResult);
    },
    auth: {
      getSession: () =>
        Promise.resolve({
          data: { session: mockState.sessionUser ? { user: mockState.sessionUser } : null },
          error: null,
        }),
      onAuthStateChange: () => ({ data: { subscription: { unsubscribe: vi.fn() } } }),
      signInWithOAuth: (opts) => {
        mockState.signInWithOAuthCalls.push(opts);
        return Promise.resolve({ data: {}, error: null });
      },
      signOut: vi.fn(),
    },
  },
}));

function AuthProbe() {
  const { profile, loading } = useAuth();
  if (loading) return <div>loading</div>;
  return (
    <div data-testid="probe">
      {profile ? `${profile.role}:${profile.status}:${profile.name}` : 'none'}
    </div>
  );
}

describe('Google OAuth teacher provisioning', () => {
  beforeEach(() => {
    mockState.sessionUser = null;
    mockState.rpcResult = { data: null, error: null };
    mockState.rpcCalls = [];
    mockState.signInWithOAuthCalls = [];
    mockState.reportUpsertResults = [];
    mockState.reportUpsertCalls = [];
  });

  it('calls ensure_teacher_profile RPC and sets approved teacher role when DB profile is initially absent', async () => {
    mockState.sessionUser = {
      id: 'google-user-1',
      email: 'someone@gmail.com',
      user_metadata: { name: 'Any Google Teacher' },
    };
    mockState.rpcResult = {
      data: {
        id: 'google-user-1',
        name: 'Any Google Teacher',
        email: 'someone@gmail.com',
        role: 'teacher',
        status: 'approved',
      },
      error: null,
    };

    const { getByTestId } = render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(getByTestId('probe').textContent).toBe('teacher:approved:Any Google Teacher');
    });
    expect(mockState.rpcCalls.some((c) => c.fnName === 'ensure_teacher_profile')).toBe(true);
  });

  it('falls back to approved teacher role even if RPC returns null', async () => {
    mockState.sessionUser = {
      id: 'google-user-2',
      email: 'newteacher@gmail.com',
      user_metadata: { full_name: 'Fallback Teacher' },
    };
    mockState.rpcResult = { data: null, error: { message: 'RPC unavailable' } };

    const { getByTestId } = render(
      <AuthProvider>
        <AuthProbe />
      </AuthProvider>
    );

    await waitFor(() => {
      expect(getByTestId('probe').textContent).toBe('teacher:approved:Fallback Teacher');
    });
  });

  it('saveReport uses upsert on user_id,report_date and auto-provisions profile on 23503 FK error', async () => {
    mockState.reportUpsertResults = [
      { data: null, error: { code: '23503', message: 'violates foreign key constraint' } },
      { data: { id: 'report-123' }, error: null },
    ];

    const saved = await saveReport({
      user_id: 'google-user-3',
      report_date: '2026-12-02',
      subject: 'Physics',
      status: 'submitted',
    });

    expect(saved).toEqual({ id: 'report-123' });
    expect(mockState.rpcCalls.some((c) => c.fnName === 'ensure_teacher_profile')).toBe(true);
    expect(mockState.reportUpsertCalls).toHaveLength(2);
    expect(mockState.reportUpsertCalls[0].opts).toEqual({ onConflict: 'user_id,report_date' });
  });

  it('ErrorBanner renders nothing when message is empty and renders alert when message is present', () => {
    const empty = render(<ErrorBanner message="" onRetry={vi.fn()} />);
    expect(empty.container.firstChild).toBeNull();

    const active = render(<ErrorBanner message="Network error" onRetry={vi.fn()} />);
    expect(active.container.textContent).toContain('Network error');
    expect(active.container.textContent).toContain('Retry');
  });
});
