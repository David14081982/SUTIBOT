// src/pages/WhatsApp.jsx
import React, { useState, useEffect, useCallback, useRef } from 'react';
import API from '../lib/api';
import { useSocket } from '../store/SocketContext';
import { WifiOff, RefreshCw, Smartphone, CheckCircle, LogOut, AlertCircle } from 'lucide-react';
import clsx from 'clsx';

// Helper: llamada segura — nunca lanza excepción, retorna data o null
async function safeGet(url) {
  try { const r = await API.get(url); return r.data; }
  catch(e) { return null; }
}
async function safePost(url) {
  try { const r = await API.post(url); return r.data; }
  catch(e) { return null; }
}

export default function WhatsApp() {
  const { socket } = useSocket();

  const [status,       setStatus]       = useState('disconnected');
  const [qr,           setQr]           = useState(null);
  const [phone,        setPhone]        = useState(null);   // número vinculado
  const [countdown,    setCountdown]    = useState(0);
  const [closing,      setClosing]      = useState(false);
  const [reconnecting, setReconnecting] = useState(false);
  const [qrExpired,    setQrExpired]    = useState(false);

  const countdownRef = useRef(null);
  const pollRef      = useRef(null);
  const mainPollRef  = useRef(null);

  // ─── Limpiar todos los timers ──────────────────────────────────────────────
  const clearAll = useCallback(() => {
    [countdownRef, pollRef, mainPollRef].forEach(r => {
      if (r.current) { clearInterval(r.current); r.current = null; }
    });
  }, []);

  // ─── Cuenta regresiva del QR ───────────────────────────────────────────────
  const startCountdown = useCallback((seconds = 55) => {
    if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null; }
    setCountdown(seconds);
    setQrExpired(false);
    countdownRef.current = setInterval(() => {
      setCountdown(c => {
        if (c <= 1) {
          clearInterval(countdownRef.current);
          countdownRef.current = null;
          setQrExpired(true);
          setQr(null);
          return 0;
        }
        return c - 1;
      });
    }, 1000);
  }, []);

  // ─── Aplicar respuesta del backend ────────────────────────────────────────
  const applyStatus = useCallback((data) => {
    if (!data) return;
    setStatus(data.status);
    if (data.phone) setPhone(data.phone);
    if (data.qr) {
      setQr(data.qr);
      setQrExpired(false);
      setReconnecting(false);
      startCountdown(55);
    } else if (data.status === 'connected') {
      setQr(null);
      setQrExpired(false);
      setReconnecting(false);
      setCountdown(0);
      if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null; }
    }
  }, [startCountdown]);

  // ─── Consultar estado ─────────────────────────────────────────────────────
  const fetchStatus = useCallback(async () => {
    const data = await safeGet('/whatsapp/status');
    applyStatus(data);
  }, [applyStatus]);

  // ─── Polling principal cada 4s ────────────────────────────────────────────
  useEffect(() => {
    fetchStatus();
    mainPollRef.current = setInterval(() => {
      setStatus(prev => {
        if (prev !== 'connected') fetchStatus();
        return prev;
      });
    }, 4000);
    return () => clearAll();
  }, [fetchStatus, clearAll]);

  // ─── Socket.IO ────────────────────────────────────────────────────────────
  useEffect(() => {
    if (!socket) return;

    socket.on('whatsapp:qr', ({ qr: newQr }) => {
      if (pollRef.current) { clearInterval(pollRef.current); pollRef.current = null; }
      setQr(newQr);
      setStatus('qr');
      setQrExpired(false);
      setReconnecting(false);
      startCountdown(55);
    });

    socket.on('whatsapp:connected', ({ phone: connectedPhone } = {}) => {
      if (pollRef.current)      { clearInterval(pollRef.current);      pollRef.current = null; }
      if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null; }
      setStatus('connected');
      setQr(null);
      setQrExpired(false);
      setReconnecting(false);
      setCountdown(0);
      if (connectedPhone) setPhone(connectedPhone);
    });

    socket.on('whatsapp:disconnected', () => {
      setStatus(prev => prev === 'connected' ? 'disconnected' : prev);
      setPhone(null);
    });

    return () => {
      socket.off('whatsapp:qr');
      socket.off('whatsapp:connected');
      socket.off('whatsapp:disconnected');
    };
  }, [socket, startCountdown]);

  // ─── Botón: Generar nuevo QR ──────────────────────────────────────────────
  // FIX PRINCIPAL: usa /whatsapp/request-qr (accesible para todos los roles)
  // en lugar de /whatsapp/logout (solo admin). Esto resuelve el bug donde
  // los usuarios con rol "agent" nunca podían generar el QR.
  const handleRequestNewQR = useCallback(async () => {
    setReconnecting(true);
    setQrExpired(false);
    setQr(null);
    if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null; }
    if (pollRef.current)      { clearInterval(pollRef.current);      pollRef.current = null; }

    await safePost('/whatsapp/request-qr');

    // Poll cada 2s esperando nuevo QR
    let attempts = 0;
    pollRef.current = setInterval(async () => {
      attempts++;
      if (attempts > 20) { // 40 segundos máximo
        clearInterval(pollRef.current);
        pollRef.current = null;
        setReconnecting(false);
        return;
      }
      const data = await safeGet('/whatsapp/status');
      if (!data) return;
      if (data.qr) {
        clearInterval(pollRef.current);
        pollRef.current = null;
        setReconnecting(false);
        setQr(data.qr);
        setStatus('qr');
        startCountdown(55);
      } else if (data.status === 'connected') {
        clearInterval(pollRef.current);
        pollRef.current = null;
        setReconnecting(false);
        setStatus('connected');
        if (data.phone) setPhone(data.phone);
      }
    }, 2000);
  }, [startCountdown]);

  // ─── Cerrar sesión (solo admin) ───────────────────────────────────────────
  // Usa /whatsapp/logout que borra credenciales — acción destructiva.
  const handleLogout = async () => {
    if (!window.confirm('¿Seguro que quieres cerrar la sesión de WhatsApp? Se borrarán las credenciales guardadas.')) return;
    setClosing(true);
    await safePost('/whatsapp/logout');
    setStatus('disconnected');
    setQr(null);
    setPhone(null);
    setQrExpired(false);
    setCountdown(0);
    if (countdownRef.current) { clearInterval(countdownRef.current); countdownRef.current = null; }
    setClosing(false);
    // Iniciar polling para capturar el nuevo QR que generará el backend
    setReconnecting(true);
    let attempts = 0;
    pollRef.current = setInterval(async () => {
      attempts++;
      if (attempts > 20) {
        clearInterval(pollRef.current);
        pollRef.current = null;
        setReconnecting(false);
        return;
      }
      const data = await safeGet('/whatsapp/status');
      if (!data) return;
      if (data.qr) {
        clearInterval(pollRef.current);
        pollRef.current = null;
        setReconnecting(false);
        setQr(data.qr);
        setStatus('qr');
        startCountdown(55);
      }
    }, 2000);
  };

  // ─── Render ───────────────────────────────────────────────────────────────
  const banners = {
    connected:    { bg: 'bg-lime-50 border-lime-200',     iconBg: 'bg-lime-100',   color: 'text-lime-700',   title: '✅ WhatsApp conectado',         sub: phone ? `Número: +${phone}` : 'El bot está activo y recibiendo mensajes' },
    qr:           { bg: 'bg-blue-50 border-blue-200',     iconBg: 'bg-blue-100',   color: 'text-blue-700',   title: '📱 Escanea el código QR ahora', sub: `Tienes ${countdown} segundos para escanearlo` },
    disconnected: { bg: 'bg-yellow-50 border-yellow-200', iconBg: 'bg-yellow-100', color: 'text-yellow-700', title: '⚠️ WhatsApp desconectado',      sub: 'Genera un nuevo QR para reconectar el bot' },
  };
  const b = banners[status] || banners.disconnected;

  return (
    <div className="p-6 max-w-2xl mx-auto">

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-text-primary">Conexión WhatsApp</h1>
          <p className="text-text-muted text-sm mt-0.5">Gestiona la sesión del bot</p>
        </div>
        <div className="flex items-center gap-2">
          {status === 'connected' && (
            <button onClick={handleLogout} disabled={closing}
              className="flex items-center gap-2 px-4 py-2 bg-red-50 border border-red-200 hover:bg-red-100 text-red-600 text-sm rounded-xl transition-colors shadow-card">
              <LogOut className="w-4 h-4" />
              {closing ? 'Cerrando...' : 'Cerrar sesión'}
            </button>
          )}
          <button onClick={fetchStatus}
            className="flex items-center gap-2 px-4 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors shadow-card">
            <RefreshCw className="w-4 h-4" /> Actualizar
          </button>
        </div>
      </div>

      {/* Banner estado */}
      <div className={clsx('rounded-2xl border p-5 mb-6 flex items-center gap-4 shadow-card', b.bg)}>
        <div className={clsx('w-12 h-12 rounded-xl flex items-center justify-center flex-shrink-0', b.iconBg)}>
          {status === 'connected'
            ? <CheckCircle className={clsx('w-6 h-6', b.color)} />
            : <WifiOff     className={clsx('w-6 h-6', b.color)} />}
        </div>
        <div>
          <p className={clsx('font-bold text-lg', b.color)}>{b.title}</p>
          <p className="text-text-secondary text-sm mt-0.5">{b.sub}</p>
        </div>
      </div>

      {/* QR activo */}
      {qr && !qrExpired && (
        <div className="bg-surface-card border-4 border-lime-400 rounded-2xl p-8 text-center mb-6 shadow-card-lg">
          <p className="text-text-primary font-bold text-base mb-4">📱 ESCANEA CON WHATSAPP</p>
          <img src={qr} alt="QR Code" style={{ width: 260, height: 260, margin: '0 auto', display: 'block' }} />
          <div className="mt-4">
            <p className="text-text-muted text-sm">Tiempo restante:</p>
            <p className={clsx('text-3xl font-bold mt-1', countdown > 20 ? 'text-lime-600' : 'text-red-500')}>
              {countdown}s
            </p>
          </div>
        </div>
      )}

      {/* QR expirado */}
      {qrExpired && !reconnecting && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-6 text-center mb-6 shadow-card">
          <AlertCircle className="w-10 h-10 text-red-400 mx-auto mb-3" />
          <p className="text-red-700 font-semibold mb-1">El código QR expiró</p>
          <p className="text-text-secondary text-sm mb-4">No fue escaneado a tiempo. Genera uno nuevo para continuar.</p>
          <button onClick={handleRequestNewQR}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-lime-500 hover:bg-lime-600 text-white text-sm font-medium rounded-xl transition-colors shadow-sm">
            <RefreshCw className="w-4 h-4" /> Generar nuevo QR
          </button>
        </div>
      )}

      {/* Desconectado — botón conectar */}
      {!qr && !qrExpired && status === 'disconnected' && !reconnecting && (
        <div className="bg-surface-card border border-surface-border rounded-2xl p-6 text-center mb-6 shadow-card">
          <WifiOff className="w-10 h-10 text-text-muted mx-auto mb-3 opacity-40" />
          <p className="text-text-secondary text-sm mb-4">WhatsApp no está conectado.</p>
          <button onClick={handleRequestNewQR}
            className="inline-flex items-center gap-2 px-6 py-2.5 bg-lime-500 hover:bg-lime-600 text-white text-sm font-medium rounded-xl transition-colors shadow-sm">
            <RefreshCw className="w-4 h-4" /> Conectar WhatsApp
          </button>
        </div>
      )}

      {/* Reconectando */}
      {reconnecting && (
        <div className="bg-surface-card border border-surface-border rounded-2xl p-6 text-center mb-6 shadow-card">
          <div className="w-10 h-10 border-2 border-lime-200 border-t-lime-500 rounded-full animate-spin mx-auto mb-3" />
          <p className="text-text-secondary text-sm">Generando nuevo QR...</p>
        </div>
      )}

      {/* Esperando QR del backend */}
      {!qr && !qrExpired && status === 'qr' && !reconnecting && (
        <div className="bg-surface-card border border-surface-border rounded-2xl p-6 text-center mb-6 shadow-card">
          <div className="w-10 h-10 border-2 border-lime-200 border-t-lime-500 rounded-full animate-spin mx-auto mb-3" />
          <p className="text-text-secondary text-sm">Generando QR...</p>
        </div>
      )}

      {/* Instrucciones */}
      <div className="bg-surface-card border border-surface-border rounded-2xl p-5 shadow-card">
        <div className="flex items-center gap-2 mb-4">
          <Smartphone className="w-4 h-4 text-blue-600" />
          <h3 className="font-semibold text-text-primary text-sm">Cómo conectar WhatsApp</h3>
        </div>
        <ol className="space-y-3 text-sm text-text-secondary">
          {[
            'Abre WhatsApp en tu teléfono',
            'Toca los 3 puntos arriba a la derecha (Android) o Configuración (iPhone)',
            'Selecciona "Dispositivos vinculados"',
            'Toca "Vincular un dispositivo"',
            'Apunta la cámara al código QR de arriba',
            'El estado cambiará a "Conectado" automáticamente',
          ].map((s, i) => (
            <li key={i} className="flex items-start gap-3">
              <span className="flex-shrink-0 w-5 h-5 rounded-full bg-blue-100 text-blue-600 text-xs flex items-center justify-center font-bold mt-0.5">
                {i + 1}
              </span>
              <span>{s}</span>
            </li>
          ))}
        </ol>
      </div>

    </div>
  );
}
