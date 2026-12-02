import { createContext, useContext, useState, useEffect, useRef } from 'react';
import { supabase } from '../api/supabase';
import { ensureTeacherProfile, getProfileByUserId, updateProfilePhone } from '../data/profileService';

const AuthContext = createContext(null);

function buildOAuthTeacherFallback(authUser) {
  const email = authUser.email || '';
  const name =
    authUser.user_metadata?.full_name ||
    authUser.user_metadata?.name ||
    email.split('@')[0] ||
    'Teacher';

  return {
    id: authUser.id,
    name,
    email,
    role: email.toLowerCase() === 'admin@bgs.edu' ? 'admin' : 'teacher',
    status: 'approved',
    department: null,
    subject: authUser.user_metadata?.subject || null,
    staff_type: authUser.user_metadata?.staff_type || 'teaching',
    phone: authUser.phone || null
  };
}

export function AuthProvider({ children }) {
  const [user, setUser] = useState(null);
  const [profile, setProfile] = useState(null);
  const [loading, setLoading] = useState(true);
  const authGenerationRef = useRef(0);
  const loadedUserIdRef = useRef(null);

  function prefetchAppShell() {
    if (import.meta.env.MODE === 'test') return;
    void import('../components/Layout');
    void import('../pages/DashboardPage');
  }

  useEffect(() => {
    // 1. Check current session on load
    supabase.auth.getSession().then(({ data: { session } }) => {
      const authUser = session?.user ?? null;
      setUser(authUser);
      if (authUser) {
        loadedUserIdRef.current = authUser.id;
        prefetchAppShell();
        fetchProfile(authUser);
      } else {
        authGenerationRef.current += 1;
        loadedUserIdRef.current = null;
        setLoading(false);
      }
    });

    // 2. Listen for auth changes (login, logout, token refresh)
    const { data: { subscription } } = supabase.auth.onAuthStateChange(async (event, session) => {
      const authUser = session?.user ?? null;
      setUser(authUser);

      if (authUser) {
        // Avoid duplicate profile fetch when Supabase fires INITIAL_SESSION right after getSession()
        if (event === 'INITIAL_SESSION' && loadedUserIdRef.current === authUser.id) {
          return;
        }
        if (event === 'TOKEN_REFRESHED' && loadedUserIdRef.current === authUser.id) {
          return;
        }
        loadedUserIdRef.current = authUser.id;
        prefetchAppShell();
        await fetchProfile(authUser);
      } else {
        authGenerationRef.current += 1;
        loadedUserIdRef.current = null;
        setProfile(null);
        setLoading(false);
      }
    });

    return () => {
      subscription?.unsubscribe();
    };
  }, []);

  async function fetchProfile(authUser) {
    const currentGen = ++authGenerationRef.current;
    try {
      let data = await getProfileByUserId(authUser.id);
      if (authGenerationRef.current !== currentGen) return;
      if (!data) {
        data = await ensureTeacherProfile(authUser);
        if (authGenerationRef.current !== currentGen) return;
      }
      if (data) {
        setProfile(data);
      } else {
        // No profile found in DB — auto-provision approved teacher fallback for OAuth users
        console.warn('No profile found in database, using approved teacher OAuth fallback');
        setProfile((prev) => (prev && prev.id === authUser.id ? prev : buildOAuthTeacherFallback(authUser)));
      }
    } catch (err) {
      if (authGenerationRef.current !== currentGen) return;
      console.error('Profile fetch failed, using approved teacher OAuth fallback:', err);
      setProfile((prev) => (prev && prev.id === authUser.id ? prev : buildOAuthTeacherFallback(authUser)));
    } finally {
      if (authGenerationRef.current === currentGen) {
        setLoading(false);
      }
    }
  }

  async function refreshProfile() {
    if (user) {
      await fetchProfile(user);
    }
  }

  function loginWithGoogle() {
    supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/dashboard`,
        queryParams: {
          prompt: 'select_account',
        },
      },
    });
  }

  async function logout() {
    authGenerationRef.current += 1;
    setLoading(true);
    await supabase.auth.signOut();
    authGenerationRef.current += 1;
    setUser(null);
    setProfile(null);
    setLoading(false);
  }

  async function updatePhone(phone) {
    if (!user) return;
    await updateProfilePhone(user.id, phone);
    setProfile((prev) => (prev ? { ...prev, phone } : null));
  }

  const isAdmin = profile?.role === 'admin';
  const isOffice = profile?.role === 'office';

  return (
    <AuthContext.Provider
      value={{
        user,
        profile,
        loading,
        loginWithGoogle,
        logout,
        updatePhone,
        isAdmin,
        isOffice,
        refreshProfile,
        fetchProfile: () => user ? fetchProfile(user) : null,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside an AuthProvider');
  return ctx;
}
