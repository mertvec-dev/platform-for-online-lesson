import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  getStoredAccessToken,
  registerAuthExpiredHandler,
  setStoredAccessToken,
} from '../api/client';
import { authApi, usersApi } from '../api/endpoints';
import type { TokenPair, UserRead } from '../types/api';

interface AuthContextValue {
  user: UserRead | null;
  loading: boolean;
  completeAuth: (tokens: TokenPair) => Promise<void>;
  refreshUser: () => Promise<void>;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<UserRead | null>(null);
  const [loading, setLoading] = useState(true);

  const loadMe = useCallback(async () => {
    try {
      const me = await usersApi.me();
      setUser(me);
    } catch {
      setStoredAccessToken(null);
      setUser(null);
    }
  }, []);

  useEffect(() => {
    registerAuthExpiredHandler(() => {
      setUser(null);
    });

    (async () => {
      if (getStoredAccessToken()) {
        await loadMe();
      }
      setLoading(false);
    })();
  }, [loadMe]);

  const completeAuth = useCallback(
    async (tokens: TokenPair) => {
      setStoredAccessToken(tokens.access_token);
      await loadMe();
    },
    [loadMe],
  );

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Даже если сервер недоступен, локальную сессию сбрасываем.
    } finally {
      setStoredAccessToken(null);
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, completeAuth, refreshUser: loadMe, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth должен использоваться внутри AuthProvider');
  }
  return ctx;
}
