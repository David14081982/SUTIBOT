// src/store/AuthContext.jsx
import React, { createContext, useContext, useState, useEffect, useCallback, useRef } from 'react';
import API from '../lib/api';

const AuthContext = createContext(null);

export const SYSTEM_SCREENS = [
  { key: 'conversations',      label: 'Conversaciones',       path: '/'                   },
  { key: 'metrics',            label: 'Métricas',             path: '/metrics'            },
  { key: 'agents',             label: 'Agentes',              path: '/agents'             },
  { key: 'faq',                label: 'FAQ',                  path: '/faq'                },
  { key: 'prestamos',          label: '$ Préstamos',          path: '/prestamos'          },
  { key: 'loan-notifications', label: 'Notif. Préstamos',     path: '/loan-notifications' },
  { key: 'birthdays',          label: 'Cumpleaños',           path: '/birthdays'          },
  { key: 'whatsapp',           label: 'WhatsApp',             path: '/whatsapp'           },
  { key: 'knowledge-base',     label: 'Base de Conocimiento', path: '/knowledge-base'     },
  { key: 'prompt-ia',          label: 'Prompt IA',            path: '/prompt-ia'          },
  { key: 'settings',           label: 'Configuración',        path: '/settings'           },
];

export function AuthProvider({ children }) {
  const [user,        setUser]        = useState(null);
  const [loading,     setLoading]     = useState(true);
  const [screenPerms, setScreenPerms] = useState(null);
  const sessionCheckRef = useRef(null);

  const loadScreenPerms = useCallback(async () => {
    try {
      const { data } = await API.get('/screen-permissions/my');
      const map = {};
      (data.screens || []).forEach(s => { map[s.key] = s.allowed; });
      setScreenPerms(map);
    } catch {
      const map = {};
      SYSTEM_SCREENS.forEach(s => { map[s.key] = true; });
      setScreenPerms(map);
    }
  }, []);

  const verifySession = useCallback(async () => {
    const token = localStorage.getItem('token');
    if (!token) { setLoading(false); return; }

    const MAX_RETRIES = 5;
    const DELAY_MS    = 3000;

    for (let i = 0; i < MAX_RETRIES; i++) {
      try {
        const { data } = await API.get('/auth/me');
        setUser(data.user);
        loadScreenPerms();
        setLoading(false);
        return;
      } catch (err) {
        const status = err.response?.status;
        if (status === 401) {
          // Token realmente inválido — solo aquí se borra
          localStorage.removeItem('token');
          setUser(null);
          setLoading(false);
          return;
        }
        // Error de red, timeout, rate limit → esperar y reintentar
        if (i < MAX_RETRIES - 1) {
          await new Promise(r => setTimeout(r, DELAY_MS));
        }
      }
    }
    // Agotados reintentos sin 401 → mantener sesión, el backend volverá
    setLoading(false);
  }, [loadScreenPerms]);

  // Verificación periódica silenciosa cada 5 minutos
  // Renueva el estado del usuario sin cerrar sesión ante errores de red
  const startSessionWatch = useCallback(() => {
    if (sessionCheckRef.current) clearInterval(sessionCheckRef.current);
    sessionCheckRef.current = setInterval(async () => {
      const token = localStorage.getItem('token');
      if (!token) return;
      try {
        const { data } = await API.get('/auth/me');
        setUser(data.user);
      } catch (err) {
        // Solo cerrar sesión si el servidor confirma 401
        if (err.response?.status === 401) {
          localStorage.removeItem('token');
          setUser(null);
          if (sessionCheckRef.current) clearInterval(sessionCheckRef.current);
        }
        // Cualquier otro error (red, timeout) → ignorar, mantener sesión
      }
    }, 5 * 60 * 1000);
  }, []);

  useEffect(() => {
    verifySession().then(() => {
      if (localStorage.getItem('token')) startSessionWatch();
    });
    return () => {
      if (sessionCheckRef.current) clearInterval(sessionCheckRef.current);
    };
  }, [verifySession, startSessionWatch]);

  async function login(email, password) {
    const { data } = await API.post('/auth/login', { email, password });
    localStorage.setItem('token', data.token);
    setUser(data.user);
    loadScreenPerms();
    startSessionWatch();
    return data.user;
  }

  function logout() {
    if (sessionCheckRef.current) clearInterval(sessionCheckRef.current);
    localStorage.removeItem('token');
    setUser(null);
    setScreenPerms(null);
  }

  function canAccess(screenKey) {
    if (!user) return false;
    if (user.role === 'admin') return true;
    if (screenPerms === null) return true;
    if (screenPerms[screenKey] === undefined) return true;
    return screenPerms[screenKey] === true;
  }

  return (
    <AuthContext.Provider value={{
      user, loading, login, logout, canAccess, screenPerms, loadScreenPerms,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
