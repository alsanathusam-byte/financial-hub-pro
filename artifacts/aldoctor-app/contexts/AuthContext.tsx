import React, { createContext, useContext, useEffect, useState } from 'react';
import { User, logout as logoutRequest, setAuthTokenGetter } from '@workspace/api-client-react';
import { deleteStoredValue, getStoredValue, setStoredValue } from '@/lib/storage';
import { useQueryClient } from '@tanstack/react-query';

interface AuthContextData {
  user: User | null;
  token: string | null;
  isLoading: boolean;
  login: (user: User, token: string) => Promise<void>;
  logout: () => Promise<void>;
  updateUser: (user: User) => Promise<void>;
}

const AuthContext = createContext<AuthContextData>({} as AuthContextData);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const [user, setUser] = useState<User | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(true);

  useEffect(() => {
    // Setup API client token getter
    setAuthTokenGetter(async () => {
      return getStoredValue('auth_token');
    });

    // Load initial state
    const loadAuth = async () => {
      try {
        const storedToken = await getStoredValue('auth_token');
        const storedUser = await getStoredValue('auth_user');
        
        if (storedToken && storedUser) {
          setToken(storedToken);
          setUser(JSON.parse(storedUser));
        }
      } catch (e) {
        console.error('Failed to load auth state', e);
      } finally {
        setIsLoading(false);
      }
    };

    loadAuth();
  }, []);

  const login = async (newUser: User, newToken: string) => {
    // Never reuse another account's cached financial data.
    await queryClient.cancelQueries();
    queryClient.clear();
    await setStoredValue('auth_token', newToken);
    await setStoredValue('auth_user', JSON.stringify(newUser));
    setToken(newToken);
    setUser(newUser);
  };

  const logout = async () => {
    // End the session on the server too; never block signing out on the network.
    await Promise.race([
      logoutRequest().catch(() => undefined),
      new Promise((resolve) => setTimeout(resolve, 3000)),
    ]);
    await queryClient.cancelQueries();
    queryClient.clear();
    await deleteStoredValue('auth_token');
    await deleteStoredValue('auth_user');
    await deleteStoredValue('remember_me_credentials');
    setToken(null);
    setUser(null);
  };

  const updateUser = async (updatedUser: User) => {
    await setStoredValue('auth_user', JSON.stringify(updatedUser));
    setUser(updatedUser);
  };

  return (
    <AuthContext.Provider value={{ user, token, isLoading, login, logout, updateUser }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
