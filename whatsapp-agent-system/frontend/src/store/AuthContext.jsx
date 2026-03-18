// src/store/AuthContext.jsx
import React, { createContext, useContext, useState, useEffect, useCallback } from 'react';
import API from '../lib/api';

const AuthContext = createContext(null);

export const SYSTEM_SCREENS = [
  { key: 'conversations', label: 'Conversaciones', path: '/'          },
  { key: 'metrics',       label: 'Métricas',       path: '/metrics'   },
  { key: 'faq',          label: 'FAQ',             path: '/faq'       },
  { key: 'birthdays',    label: 'Cumpleaños',      path: '/birthdays' },
  { key: 'whatsapp',     label: 'WhatsApp',        path: '/whatsapp'  },
];

export function AuthProvider({ children }) {
  const [user,        setUser]        = useState(null);
  const [loading,     setLoading]     = useState(true);
  const [screenPerms, setScreenPerms] = useState(null);

  // Carga los permisos del usuario de forma segura e independiente.
  // Si el endpoint falla (no existe o error de red), usa fallback permisivo
  // y NUNCA borra el token ni cierra la sesión.
  const loadScreenPerms = useCallback(async () => {
    try {
      const { data } = await API.get('/screen-permissions/my');
      const map = {};
      (data.screens || []).forEach(s => { map[s.key] = s.allowed; });
      setScreenPerms(map);
    } catch {
      // Fallback: si el endpoint no existe, todo permitido
      const map = {};
      SYSTEM_SCREENS.forEach(s => { map[s.key] = true; });
      setScreenPerms(map);
    }
  }, []);

  // Al montar: verificar sesión existente.
  //
  // CORRECCIÓN DEL BUG CRÍTICO:
  // Antes: Promise.all([/auth/me, /screen-permissions/my]) → si
  //        /screen-permissions/my fallaba (404), el .catch() borraba
  //        el token y el admin quedaba deslogueado.
  //
  // Ahora: Solo /auth/me determina si la sesión es válida.
  //        Los permisos se cargan por separado con loadScreenPerms(),
  //        cuyo fallo es silencioso y nunca afecta la sesión.
  useEffect(() => {
    const token = localStorage.getItem('token');
    if (!token) {
      setLoading(false);
      return;
    }

    API.get('/auth/me')
      .then(({ data }) => {
        setUser(data.user);
        loadScreenPerms(); // fallo aquí no borra token ni cierra sesión
      })
      .catch(() => {
        // Solo borrar token si /auth/me falla (token real inválido/expirado)
        localStorage.removeItem('token');
      })
      .finally(() => setLoading(false));
  }, [loadScreenPerms]);

  async function login(email, password) {
    const { data } = await API.post('/auth/login', { email, password });
    localStorage.setItem('token', data.token);
    setUser(data.user);
    loadScreenPerms(); // fallo aquí es silencioso, no afecta el login
    return data.user;
  }

  function logout() {
    localStorage.removeItem('token');
    setUser(null);
    setScreenPerms(null);
  }

  // Admin → acceso total siempre.
  // Permisos no cargados aún → permisivo (no bloquear).
  // Sin entrada para screenKey → permisivo (por defecto).
  function canAccess(screenKey) {
    if (!user) return false;
    if (user.role === 'admin') return true;
    if (screenPerms === null) return true;
    if (screenPerms[screenKey] === undefined) return true;
    return screenPerms[screenKey] === true;
  }

  return (
    <AuthContext.Provider value={{
      user,
      loading,
      login,
      logout,
      canAccess,
      screenPerms,
      loadScreenPerms,
    }}>
      {children}
    </AuthContext.Provider>
  );
}

export const useAuth = () => useContext(AuthContext);
