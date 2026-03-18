// src/store/SocketContext.jsx
import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import { io } from 'socket.io-client';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const [socket,    setSocket]    = useState(null);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef(null);

  // FIX: El socket se crea (o re-crea) cuando cambia el token en localStorage.
  // Esto es necesario porque SocketProvider monta ANTES del login (App.jsx
  // envuelve todo el árbol). En ese primer montaje, si el usuario no tiene
  // sesión activa, localStorage.token = null y el backend rechazaría la conexión.
  // Después del login el token ya existe, pero un useEffect con [] no vuelve a
  // correr. La solución es escuchar el evento 'storage' para detectar el cambio
  // de token (login/logout) y reconectar el socket en consecuencia.

  function createSocket() {
    const BACKEND = process.env.REACT_APP_BACKEND_URL || 'http://localhost:3001';
    const token   = localStorage.getItem('token');

    // Sin token no conectamos — el backend requiere autenticación
    if (!token) return null;

    const s = io(BACKEND, {
      withCredentials: true,
      transports: ['websocket', 'polling'],
      auth: { token },
    });

    s.on('connect',       () => { setConnected(true);  setSocket(s); });
    s.on('disconnect',    () => { setConnected(false); });
    s.on('connect_error', (err) => {
      console.warn('Socket.IO connect_error:', err.message);
      setConnected(false);
    });

    return s;
  }

  useEffect(() => {
    // Intento inicial: recarga de página con sesión ya activa
    const s = createSocket();
    if (s) socketRef.current = s;

    // Escuchar cambios en localStorage para detectar login / logout
    function handleStorage(e) {
      if (e.key !== 'token') return;

      // Desconectar socket anterior
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
        setSocket(null);
        setConnected(false);
      }

      if (e.newValue) {
        // Login: nuevo token disponible → crear socket autenticado
        const ns = createSocket();
        if (ns) socketRef.current = ns;
      }
      // Logout (e.newValue === null): socket ya desconectado arriba
    }

    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('storage', handleStorage);
      if (socketRef.current) {
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return (
    <SocketContext.Provider value={{ socket, connected }}>
      {children}
    </SocketContext.Provider>
  );
}

export const useSocket = () => useContext(SocketContext);
