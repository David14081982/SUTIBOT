// src/store/SocketContext.jsx
import React, { createContext, useContext, useEffect, useState, useRef } from 'react';
import { io } from 'socket.io-client';

const SocketContext = createContext(null);

export function SocketProvider({ children }) {
  const [socket,    setSocket]    = useState(null);
  const [connected, setConnected] = useState(false);
  const socketRef = useRef(null);
  const tokenRef  = useRef(localStorage.getItem('token'));

  useEffect(() => {
    const BACKEND = process.env.REACT_APP_BACKEND_URL || 'http://187.124.231.196:3001';

    function connect() {
      const token = localStorage.getItem('token');
      if (!token) return;

      // Limpiar socket anterior antes de crear uno nuevo
      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }

      const s = io(BACKEND, {
        withCredentials: true,
        transports: ['websocket', 'polling'],
        auth: { token },
        reconnection: true,
        reconnectionAttempts: Infinity,
        reconnectionDelay: 2000,
        reconnectionDelayMax: 10000,
        timeout: 20000,
      });

      s.on('connect', () => {
        setConnected(true);
        setSocket(s);
      });

      s.on('disconnect', (reason) => {
        setConnected(false);
        // Si el servidor cerró la conexión, socket.io reintenta solo
        // No crear un socket nuevo aquí para evitar duplicados
      });

      s.on('connect_error', () => {
        setConnected(false);
        // socket.io reintenta automáticamente con reconnectionDelay
      });

      socketRef.current = s;
      setSocket(s);
    }

    // Conexión inicial
    connect();

    // Detectar cambios de token entre pestañas (login/logout en otra pestaña)
    function handleStorage(e) {
      if (e.key !== 'token') return;
      if (!e.newValue) {
        // Logout
        if (socketRef.current) {
          socketRef.current.removeAllListeners();
          socketRef.current.disconnect();
          socketRef.current = null;
          setSocket(null);
          setConnected(false);
        }
      } else {
        // Login en otra pestaña
        connect();
      }
    }

    window.addEventListener('storage', handleStorage);

    return () => {
      window.removeEventListener('storage', handleStorage);
      if (socketRef.current) {
        socketRef.current.removeAllListeners();
        socketRef.current.disconnect();
        socketRef.current = null;
      }
    };
  }, []);

  return (
    <SocketContext.Provider value={{ socket, connected }}>
      {children}
    </SocketContext.Provider>
  );
}

export const useSocket = () => useContext(SocketContext);
