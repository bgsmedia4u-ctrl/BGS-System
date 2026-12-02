import { describe, it, expect, vi, beforeEach } from 'vitest';
import { render, waitFor } from '@testing-library/react';
import { AuthProvider, useAuth } from '../context/AuthContext';

const mockState = vi.hoisted(() => ({
  sessionUser: null,
  rpcResult: { data: null, error: null },
  rpcCalls: [],
  signInWithOAuthCalls: [],
}));

vi.mock('../api/supabase', () => ({
  supabase: {
    from: () => ({
      select: () => ({
        eq: () => ({
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
        }),
        limit: () => ({
          maybeSingle: () => Promise.resolve({ data: null, error: null }),
        }),
      }),
    }),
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
});
