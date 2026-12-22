import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
} from 'react';
import type { Session, User } from '@supabase/supabase-js';
import { epostaTemizle } from '../lib/girisHatalari';
import { isSupabaseConfigured, supabase } from '../lib/supabase';
import type { UserProfile } from '../types/auth';

interface SignUpParams {
  email: string;
  password: string;
  fullName: string;
  role: 'student' | 'teacher';
  classroom?: string;
  schoolName?: string;
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: UserProfile | null;
  authLoading: boolean;
  signIn: (email: string, password: string) => Promise<void>;
  signInWithGoogle: () => Promise<void>;
  signUp: (params: SignUpParams) => Promise<void>;
  signOut: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | undefined>(undefined);

export const AuthProvider: React.FC<{ children: React.ReactNode }> = ({
  children,
}) => {
  const [session, setSession] = useState<Session | null>(null);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [authLoading, setAuthLoading] = useState<boolean>(isSupabaseConfigured);
  const loadedUserIdRef = useRef<string | null>(null);
  const currentUserIdRef = useRef<string | null>(null);

  const loadProfile = useCallback(async (userId: string) => {
    if (!supabase) return;
    currentUserIdRef.current = userId;

    // Toplu girişte istek düşebilir; profil gelene veya kullanıcı değişene
    // kadar aralığı açarak yeniden dene.
    for (let attempt = 0; currentUserIdRef.current === userId; attempt++) {
      const { data, error } = await supabase
        .from('profiles')
        .select('id, full_name, role, school_name, grade, classroom')
        .eq('id', userId)
        .single();

      if (currentUserIdRef.current !== userId) return;
      if (!error && data) {
        loadedUserIdRef.current = userId;
        setProfile(data as UserProfile);
        return;
      }
      // Profil zaten ekranda (yenileme isteği): beklemeye gerek yok
      if (loadedUserIdRef.current === userId) return;
      const wait = Math.min(15_000, 1000 * 2 ** attempt);
      await new Promise((resolve) =>
        setTimeout(resolve, wait * (0.5 + Math.random() * 0.5))
      );
    }
  }, []);

  useEffect(() => {
    if (!supabase) {
      setAuthLoading(false);
      return;
    }

    let mounted = true;

    supabase.auth.getSession().then(async ({ data }) => {
      if (!mounted) return;
      setSession(data.session);
      if (data.session?.user) {
        await loadProfile(data.session.user.id);
      }
      setAuthLoading(false);
    });

    const { data: listener } = supabase.auth.onAuthStateChange(
      (event, nextSession) => {
        setSession(nextSession);

        const nextUserId = nextSession?.user?.id ?? null;
        if (!nextUserId) {
          currentUserIdRef.current = null;
          loadedUserIdRef.current = null;
          setProfile(null);
          return;
        }

        // Aynı kullanıcıda sekme dönüşü / token yenilemesinde profili tekrar çekip state'i sarsma
        if (
          event === 'TOKEN_REFRESHED' &&
          loadedUserIdRef.current === nextUserId
        ) {
          return;
        }

        if (loadedUserIdRef.current !== nextUserId) {
          void loadProfile(nextUserId);
        }
      }
    );

    return () => {
      mounted = false;
      listener.subscription.unsubscribe();
    };
  }, [loadProfile]);

const signIn = async (emailOrUsername: string, password: string) => {
    if (!supabase) throw new Error('Supabase bağlantısı yok.');
    const cleaned = epostaTemizle(emailOrUsername);
    const resolvedEmail = cleaned.includes('@')
      ? cleaned
      : `${cleaned}@armalig.com`;

    const { error } = await supabase.auth.signInWithPassword({
      email: resolvedEmail,
      password,
    });
    if (error) throw error;
  };

  // Sayfa Google'a gider; dönüşte oturumu supabase-js adresteki bilgiden kurar.
  // Aynı e-postayla kayıtlı hesap varsa Supabase Google'ı o hesaba bağlar.
  const signInWithGoogle = async () => {
    if (!supabase) throw new Error('Supabase bağlantısı yok.');
    const { error } = await supabase.auth.signInWithOAuth({
      provider: 'google',
      options: {
        redirectTo: `${window.location.origin}/`,
        // Ortak telefonda doğru hesabın seçilebilmesi için her seferinde sorulur
        queryParams: { prompt: 'select_account' },
      },
    });
    if (error) throw error;
  };

  const signUp = async (params: SignUpParams) => {
    if (!supabase) throw new Error('Supabase bağlantısı yok.');
    const { error } = await supabase.auth.signUp({
      email: params.email.trim(),
      password: params.password,
      options: {
        data: {
          full_name: params.fullName.trim(),
          role: params.role,
          classroom: params.classroom?.trim() || '',
          school_name: params.schoolName?.trim() || '',
        },
      },
    });
    if (error) throw error;
  };

  const signOut = async () => {
    if (!supabase) return;
    await supabase.auth.signOut();
    currentUserIdRef.current = null;
    loadedUserIdRef.current = null;
    setProfile(null);
  };

  const refreshProfile = async () => {
    // Ref: kayıt biter bitmez çağrıldığında session state'i henüz eski olabilir
    const userId = currentUserIdRef.current ?? session?.user?.id;
    if (userId) await loadProfile(userId);
  };

  return (
    <AuthContext.Provider
      value={{
        session,
        user: session?.user ?? null,
        profile,
        authLoading,
        signIn,
        signInWithGoogle,
        signUp,
        signOut,
        refreshProfile,
      }}
    >
      {children}
    </AuthContext.Provider>
  );
};

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth yalnızca AuthProvider içinde kullanılabilir.');
  }
  return ctx;
}