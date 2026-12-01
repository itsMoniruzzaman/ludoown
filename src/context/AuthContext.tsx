import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { formatServerError } from '../lib/errorMessages';
import { isSupabaseConfigured, supabase, usernameToAuthEmail } from '../lib/supabase';
import type { AuthorizedProfile } from '../types/game';

interface AuthContextValue {
  profile: AuthorizedProfile | null;
  loading: boolean;
  authError: string | null;
  isConfigured: boolean;
  signIn: (username: string, password: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  clearError: () => void;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<AuthorizedProfile | null>(null);
  const [loading, setLoading] = useState<boolean>(true);
  const [authError, setAuthError] = useState<string | null>(null);

  const verifyAuthorizedProfile = useCallback(async (): Promise<AuthorizedProfile | null> => {
    const { data, error } = await supabase.rpc('get_my_profile');
    if (error || !data || !Array.isArray(data) || data.length === 0) {
      await supabase.auth.signOut();
      setProfile(null);
      if (error) {
        setAuthError(formatServerError(error));
      } else {
        setAuthError('This account is not on the 4-player private allowlist.');
      }
      return null;
    }

    const row = data[0] as AuthorizedProfile;
    setProfile(row);
    setAuthError(null);
    return row;
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) {
      setLoading(false);
      return;
    }

    let mounted = true;

    const init = async () => {
      try {
        const {
          data: { session },
        } = await supabase.auth.getSession();

        if (!mounted) return;
        if (session?.user) {
          await verifyAuthorizedProfile();
        } else {
          setProfile(null);
        }
      } catch (err) {
        if (mounted) {
          setAuthError(formatServerError(err));
          setProfile(null);
        }
      } finally {
        if (mounted) setLoading(false);
      }
    };

    void init();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, session) => {
      if (!mounted) return;
      if (event === 'SIGNED_OUT' || !session?.user) {
        setProfile(null);
        return;
      }
      if (event === 'SIGNED_IN' || event === 'TOKEN_REFRESHED') {
        void verifyAuthorizedProfile();
      }
    });

    return () => {
      mounted = false;
      subscription.unsubscribe();
    };
  }, [verifyAuthorizedProfile]);

  const signIn = useCallback(
    async (username: string, password: string): Promise<boolean> => {
      setAuthError(null);
      const trimmedUsername = username.trim().toLowerCase();
      if (!trimmedUsername || !password) {
        setAuthError('Please enter both your username and password.');
        return false;
      }

      const email = usernameToAuthEmail(trimmedUsername);
      const { error } = await supabase.auth.signInWithPassword({
        email,
        password,
      });

      if (error) {
        setAuthError(formatServerError(error));
        return false;
      }

      const verified = await verifyAuthorizedProfile();
      return Boolean(verified);
    },
    [verifyAuthorizedProfile]
  );

  const signOut = useCallback(async () => {
    await supabase.auth.signOut();
    setProfile(null);
    setAuthError(null);
  }, []);

  const clearError = useCallback(() => setAuthError(null), []);

  return (
    <AuthContext.Provider
      value={{
        profile,
        loading,
        authError,
        isConfigured: isSupabaseConfigured,
        signIn,
        signOut,
        clearError,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
