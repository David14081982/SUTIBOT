// src/components/layout/Layout.jsx
import React, { useState, useEffect } from 'react';
import { NavLink, Outlet, useNavigate } from 'react-router-dom';
import { useAuth } from '../../store/AuthContext';
import { useSocket } from '../../store/SocketContext';
import API from '../../lib/api';
const API_BASE = process.env.REACT_APP_API_URL || 'http://localhost:3001/api';
import {
  MessageSquare, BarChart2, Users, BookOpen, Cpu,
  LogOut, Wifi, WifiOff, QrCode, Bell, Gift,
  Bot, ChevronLeft, ChevronRight, Settings, DollarSign,
  Database, BellRing, ReceiptText, History, ShieldAlert,
} from 'lucide-react';
import clsx from 'clsx';

/**
 * Definición del menú lateral.
 * - adminOnly: true  → solo visible para admins
 * - screenKey        → clave usada en canAccess() para agentes
 */
const NAV = [
  { to: '/',               icon: MessageSquare, label: 'Conversaciones', exact: true,  screenKey: 'conversations' },
  { to: '/metrics',        icon: BarChart2,     label: 'Métricas',                     screenKey: 'metrics'       },
  { to: '/agents',              icon: Users,      label: 'Agentes',              screenKey: 'agents'             },
  { to: '/faq',                 icon: BookOpen,   label: 'FAQ',                  screenKey: 'faq'                },
  { to: '/prestamos',           icon: DollarSign, label: 'Préstamos',            screenKey: 'prestamos'          },
  { to: '/loan-notifications',  icon: BellRing,     label: 'Notif. Préstamos',     screenKey: 'loan-notifications' },
  { to: '/historial-prestamos', icon: History,      label: 'Historial de Préstamos', screenKey: 'historial-prestamos' },
  { to: '/auditoria-prestamos', icon: ShieldAlert,  label: 'Auditoría Préstamos',    screenKey: 'historial-prestamos' },
  { to: '/account-state',       icon: ReceiptText,  label: 'Estado de Cuenta',     screenKey: 'account-state'      },
  { to: '/birthdays',           icon: Gift,         label: 'Cumpleaños',           screenKey: 'birthdays'          },
  { to: '/whatsapp',            icon: QrCode,     label: 'WhatsApp',             screenKey: 'whatsapp'           },
  { to: '/knowledge-base',      icon: Database,   label: 'Base de Conocimiento', screenKey: 'knowledge-base'     },
  { to: '/prompt-ia',           icon: Cpu,        label: 'Prompt IA',            screenKey: 'prompt-ia'          },
  { to: '/settings',            icon: Settings,   label: 'Configuración',        screenKey: 'settings'           },
];

export default function Layout() {
  const { user, logout, canAccess }        = useAuth();
  const { socket, connected }              = useSocket();
  const navigate                           = useNavigate();
  const [waStatus, setWaStatus]            = useState('disconnected');
  const [platformConfig, setPlatformConfig]= useState({ platform_name: 'WA Agent', platform_logo: '' });
  const [notifications, setNotifs]         = useState([]);
  const [collapsed, setCollapsed]          = useState(false);
  const [showNotifs, setShowNotifs]        = useState(false);

  useEffect(() => {
    API.get('/whatsapp/status').then(({ data }) => setWaStatus(data.status));
    API.get('/config').then(({ data }) => {
      setPlatformConfig(data);
      if (data.platform_name) document.title = data.platform_name;
    }).catch(() => {});
  }, []);

  useEffect(() => {
    if (!socket) return;
    socket.on('whatsapp:connected',    () => setWaStatus('connected'));
    socket.on('whatsapp:disconnected', () => setWaStatus('disconnected'));
    socket.on('whatsapp:qr',           () => setWaStatus('qr'));
    socket.on('config:updated', (config) => {
      setPlatformConfig(config);
      if (config.platform_name) document.title = config.platform_name;
    });
    socket.on('conversation:escalated', ({ conversation }) => {
      setNotifs(n => [{
        id: Date.now(),
        text: `${conversation.contact_name || conversation.phone} necesita un agente`,
        time: new Date().toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit' }),
      }, ...n.slice(0, 4)]);
    });
    return () => {
      socket.off('whatsapp:connected');
      socket.off('whatsapp:disconnected');
      socket.off('whatsapp:qr');
      socket.off('conversation:escalated');
      socket.off('config:updated');
    };
  }, [socket]);

  // Filtrar items del menú:
  //   1. adminOnly y el usuario NO es admin → ocultar
  //   2. Tiene screenKey y el agente no tiene permiso → ocultar
  const navItems = NAV.filter(item => {
    if (item.adminOnly) return user?.role === 'admin';
    if (item.screenKey) return user?.role === 'admin' || canAccess(item.screenKey);
    return true;
  });

  const waColor = waStatus === 'connected' ? 'text-lime-500' :
                  waStatus === 'qr'        ? 'text-accent-yellow' : 'text-accent-red';
  const waBg    = waStatus === 'connected' ? 'bg-lime-50 border-lime-200' :
                  waStatus === 'qr'        ? 'bg-yellow-50 border-yellow-200' : 'bg-red-50 border-red-200';

  return (
    <div className="flex h-screen bg-surface overflow-hidden font-display">

      {/* ── Sidebar ─────────────────────────────────────────────────────── */}
      <aside className={clsx(
        'flex flex-col bg-surface-card border-r border-surface-border transition-all duration-300 z-20 shadow-card',
        collapsed ? 'w-16' : 'w-56'
      )}>
        {/* Logo / nombre de plataforma */}
        <div className="flex items-center justify-between px-4 py-4 border-b border-surface-border">
          {!collapsed && (
            <div className="flex items-center gap-2.5">
              <div className="w-8 h-8 bg-lime-500 rounded-lg flex items-center justify-center shadow-sm overflow-hidden flex-shrink-0">
                {platformConfig.platform_logo
                  ? <img src={`${API_BASE}/uploads/${platformConfig.platform_logo.split('/').pop()}`} alt="logo" className="w-full h-full object-cover" />
                  : <Bot className="w-4 h-4 text-white" />}
              </div>
              <div>
                <p className="font-semibold text-text-primary text-sm leading-tight truncate max-w-[120px]">
                  {platformConfig.platform_name || 'WA Agent'}
                </p>
                <p className="text-text-muted text-xs leading-tight">Dashboard</p>
              </div>
            </div>
          )}
          {collapsed && (
            <div className="w-8 h-8 bg-lime-500 rounded-lg flex items-center justify-center mx-auto overflow-hidden">
              {platformConfig.platform_logo
                ? <img src={`${API_BASE}/uploads/${platformConfig.platform_logo.split('/').pop()}`} alt="logo" className="w-full h-full object-cover" />
                : <Bot className="w-4 h-4 text-white" />}
            </div>
          )}
          {!collapsed && (
            <button onClick={() => setCollapsed(true)}
              className="p-1 rounded-lg hover:bg-surface text-text-muted hover:text-text-primary transition-colors">
              <ChevronLeft className="w-4 h-4" />
            </button>
          )}
        </div>

        {/* Nav — filtrado por permisos */}
        <nav className="flex-1 p-2.5 space-y-0.5 overflow-y-auto">
          {navItems.map(({ to, icon: Icon, label, exact }) => (
            <NavLink key={to} to={to} end={exact}
              className={({ isActive }) => clsx(
                'flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all',
                isActive
                  ? 'bg-lime-50 text-lime-700 border border-lime-200 shadow-sm'
                  : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
              )}>
              <Icon className="w-4 h-4 flex-shrink-0" />
              {!collapsed && <span className="truncate">{label}</span>}
            </NavLink>
          ))}
        </nav>

        {/* Footer del sidebar */}
        <div className="p-2.5 border-t border-surface-border space-y-1">
          {/* Estado WhatsApp */}
          <div className={clsx(
            'flex items-center gap-2 px-3 py-2 rounded-xl border text-xs transition-colors',
            waBg, waColor
          )}>
            {waStatus === 'connected'
              ? <Wifi    className="w-3.5 h-3.5 flex-shrink-0" />
              : <WifiOff className="w-3.5 h-3.5 flex-shrink-0" />}
            {!collapsed && (
              <span className="font-medium">
                {waStatus === 'connected' ? 'WhatsApp OK' :
                 waStatus === 'qr'        ? 'Escanea QR' : 'Desconectado'}
              </span>
            )}
          </div>

          {/* Usuario y botón logout */}
          <div className="flex items-center gap-2 px-3 py-2">
            <div className="w-7 h-7 bg-lime-100 rounded-full flex items-center justify-center flex-shrink-0">
              <span className="text-lime-700 text-xs font-bold">{user?.name?.[0]?.toUpperCase()}</span>
            </div>
            {!collapsed && (
              <div className="flex-1 min-w-0">
                <p className="text-text-primary text-xs font-semibold truncate">{user?.name}</p>
                <p className="text-text-muted text-xs capitalize">{user?.role}</p>
              </div>
            )}
            <button onClick={() => { logout(); navigate('/login'); }}
              className="p-1 rounded-lg hover:bg-red-50 text-text-muted hover:text-accent-red transition-colors"
              title="Cerrar sesión">
              <LogOut className="w-3.5 h-3.5" />
            </button>
          </div>

          {/* Botón expandir (solo cuando colapsado) */}
          {collapsed && (
            <button onClick={() => setCollapsed(false)}
              className="w-full flex items-center justify-center py-1.5 text-text-muted hover:text-text-primary hover:bg-surface-hover rounded-xl transition-colors">
              <ChevronRight className="w-4 h-4" />
            </button>
          )}
        </div>
      </aside>

      {/* ── Main ─────────────────────────────────────────────────────────── */}
      <main className="flex-1 flex flex-col overflow-hidden">
        {/* Top bar */}
        <header className="flex items-center justify-between px-6 py-3 bg-surface-card border-b border-surface-border shadow-card">
          <div className="flex items-center gap-3">
            <span className={clsx(
              'inline-flex items-center gap-1.5 text-xs px-2.5 py-1 rounded-full font-medium border',
              connected
                ? 'bg-lime-50 text-lime-700 border-lime-200'
                : 'bg-red-50 text-red-600 border-red-200'
            )}>
              <span className={clsx('w-1.5 h-1.5 rounded-full', connected ? 'bg-lime-500 animate-pulse' : 'bg-red-500')} />
              {connected ? 'En línea' : 'Sin conexión'}
            </span>
          </div>

          {/* Notificaciones */}
          <div className="relative">
            <button onClick={() => setShowNotifs(s => !s)}
              className="relative p-2 rounded-xl hover:bg-surface text-text-muted hover:text-text-primary transition-colors">
              <Bell className="w-4 h-4" />
              {notifications.length > 0 && (
                <span className="absolute top-1.5 right-1.5 w-2 h-2 bg-accent-red rounded-full" />
              )}
            </button>
            {showNotifs && notifications.length > 0 && (
              <div className="absolute right-0 top-full mt-2 w-72 bg-surface-card border border-surface-border rounded-2xl shadow-card-lg z-50 animate-fade-in">
                <div className="flex items-center justify-between p-3 border-b border-surface-border">
                  <p className="text-xs font-semibold text-text-primary">Notificaciones</p>
                  <button onClick={() => setNotifs([])} className="text-xs text-text-muted hover:text-accent-red">Limpiar</button>
                </div>
                {notifications.map(n => (
                  <div key={n.id} className="p-3 hover:bg-surface-hover border-b border-surface-border last:border-0">
                    <p className="text-xs text-text-primary">{n.text}</p>
                    <p className="text-xs text-text-muted mt-0.5">{n.time}</p>
                  </div>
                ))}
              </div>
            )}
          </div>
        </header>

        {/* Contenido de la página */}
        <div className="flex-1 overflow-auto">
          <Outlet />
        </div>
      </main>
    </div>
  );
}
