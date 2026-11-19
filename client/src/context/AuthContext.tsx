import React, { createContext, useContext, useEffect, useState } from 'react';
import { loginApi, registerApi, changePasswordApi, deleteAccount as deleteAccountApi } from '../lib/api';

export interface UserAccount {
  id: string;
  username: string;
  email: string;
}

interface AuthContextType {
  user: UserAccount | null;
  loading: boolean;
  isConfigured: boolean;
  currentProfile: string;
  login: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  register: (username: string, password: string) => Promise<{ success: boolean; error?: string }>;
  changePassword: (newPassword: string) => Promise<{ success: boolean; error?: string }>;
  signOut: () => Promise<void>;
  deleteCurrentAccount: () => Promise<void>;
  // Backward compatibility helpers
  signInWithPassword: (username: string, password: string) => boolean;
  signInWithMasterKey: (username: string, key: string) => boolean;
  addProfile: (name: string, password?: string) => Promise<void>;
  removeProfile: (profileId: string) => Promise<void>;
  updateProfilePassword: (newPassword: string) => Promise<void>;
  profiles: { id: string; name: string }[];
}

const AuthContext = createContext<AuthContextType>({
  user: null,
  loading: true,
  isConfigured: true,
  currentProfile: '',
  login: async () => ({ success: false }),
  register: async () => ({ success: false }),
  changePassword: async () => ({ success: false }),
  signOut: async () => {},
  deleteCurrentAccount: async () => {},
  signInWithPassword: () => false,
  signInWithMasterKey: () => false,
  addProfile: async () => {},
  removeProfile: async () => {},
  updateProfilePassword: async () => {},
  profiles: [],
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserAccount | null>(null);
  const [loading, setLoading] = useState(true);

  // Restore session from active login
  useEffect(() => {
    const savedUser = localStorage.getItem('auth_username') || localStorage.getItem('app_current_profile');
    const isAuth = localStorage.getItem('app_master_auth') === 'true';

    if (savedUser && isAuth) {
      setUser({
        id: savedUser,
        username: savedUser,
        email: `${savedUser.toLowerCase()}@portfolio.local`,
      });
    }
    setLoading(false);
  }, []);

  const login = async (username: string, password: string): Promise<{ success: boolean; error?: string }> => {
    const cleanUser = username.trim();
    if (!cleanUser) return { success: false, error: 'Username is required.' };

    try {
      const res = await loginApi(cleanUser, password);
      if (res.success && res.user) {
        const authedUser: UserAccount = {
          id: res.user.id,
          username: res.user.username,
          email: `${res.user.username.toLowerCase()}@portfolio.local`,
        };
        setUser(authedUser);
        localStorage.setItem('auth_username', authedUser.username);
        localStorage.setItem('app_current_profile', authedUser.username);
        localStorage.setItem('app_master_auth', 'true');
        return { success: true };
      }
      return { success: false, error: 'Login failed.' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  };

  const register = async (username: string, password: string): Promise<{ success: boolean; error?: string }> => {
    const cleanUser = username.trim();
    if (!cleanUser) return { success: false, error: 'Username is required.' };

    try {
      const res = await registerApi(cleanUser, password);
      if (res.success && res.user) {
        const authedUser: UserAccount = {
          id: res.user.id,
          username: res.user.username,
          email: `${res.user.username.toLowerCase()}@portfolio.local`,
        };
        setUser(authedUser);
        localStorage.setItem('auth_username', authedUser.username);
        localStorage.setItem('app_current_profile', authedUser.username);
        localStorage.setItem('app_master_auth', 'true');
        return { success: true };
      }
      return { success: false, error: 'Registration failed.' };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  };

  const changePassword = async (newPassword: string): Promise<{ success: boolean; error?: string }> => {
    try {
      await changePasswordApi(newPassword);
      return { success: true };
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : String(err);
      return { success: false, error: msg };
    }
  };

  const signOut = async () => {
    localStorage.removeItem('auth_username');
    localStorage.removeItem('app_current_profile');
    localStorage.removeItem('app_master_auth');
    setUser(null);
  };

  const deleteCurrentAccount = async () => {
    await deleteAccountApi();
    await signOut();
  };

  // Backward compatibility methods
  const signInWithPassword = (_username: string, _password: string) => false;
  const signInWithMasterKey = (_username: string, _key: string) => false;
  const addProfile = async (name: string, password?: string) => {
    await register(name, password || '');
  };
  const removeProfile = async (_profileId: string) => {
    await deleteCurrentAccount();
  };
  const updateProfilePassword = async (newPassword: string) => {
    await changePassword(newPassword);
  };

  return (
    <AuthContext.Provider
      value={{
        user,
        loading,
        isConfigured: true,
        currentProfile: user?.username || '',
        login,
        register,
        changePassword,
        signOut,
        deleteCurrentAccount,
        signInWithPassword,
        signInWithMasterKey,
        addProfile,
        removeProfile,
        updateProfilePassword,
        profiles: user ? [{ id: user.username, name: `${user.username} Portfolio` }] : [],
      }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
