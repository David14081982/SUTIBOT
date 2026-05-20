// src/pages/Conversations.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import { useSocket } from '../store/SocketContext';
import { useAuth }   from '../store/AuthContext';
import API from '../lib/api';
import clsx from 'clsx';
import {
  Send, Bot, UserCheck, CheckCheck, AlertTriangle,
  Search, ChevronRight, Inbox, Trash2, X, Table2,
} from 'lucide-react';
import { format, isToday } from 'date-fns';
import { es } from 'date-fns/locale';

const STATUS = {
  bot:      { label: 'Bot',       dot: 'bg-blue-400',   pill: 'bg-blue-50 text-blue-700 border-blue-200' },
  waiting:  { label: 'Esperando', dot: 'bg-yellow-400', pill: 'bg-yellow-50 text-yellow-700 border-yellow-200' },
  active:   { label: 'Activa',    dot: 'bg-lime-500',   pill: 'bg-lime-50 text-lime-700 border-lime-200' },
  resolved: { label: 'Resuelta',  dot: 'bg-gray-300',   pill: 'bg-gray-50 text-gray-500 border-gray-200' },
};

// ─── Imagen autenticada via ?token= en la URL ────────────────────────────────
// Más simple y fiable que blob URLs: el backend acepta el token como query param.
const API_BASE = (process.env.REACT_APP_API_URL || 'http://187.124.231.196:3001/api')
  .replace(/\/api\/?$/, '');

function AuthImage({ src, onExpand }) {
  const [error, setError] = useState(false);
  const token = localStorage.getItem('token');

  if (!src || !token || error) return (
    <div className="bg-gray-100 rounded-xl w-48 h-24 flex items-center justify-center border border-gray-200">
      <span className="text-gray-400 text-xs">Sin imagen</span>
    </div>
  );

  const imgUrl = `${API_BASE}${src}?token=${encodeURIComponent(token)}`;

  return (
    <img
      src={imgUrl}
      alt="Imagen"
      onError={() => setError(true)}
      onClick={() => onExpand && onExpand(imgUrl)}
      className="max-w-[220px] max-h-64 object-cover rounded-xl cursor-zoom-in hover:opacity-90 transition-opacity shadow-sm border border-gray-100"
    />
  );
}

// ─── Lightbox ─────────────────────────────────────────────────────────────────
function ImageLightbox({ src, onClose }) {
  useEffect(() => {
    const onKey = e => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/85 backdrop-blur-sm"
      onClick={onClose}
    >
      <button
        onClick={onClose}
        className="absolute top-5 right-5 w-9 h-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center transition-colors"
      >
        <X className="w-5 h-5 text-white" />
      </button>
      <img
        src={src}
        alt="Imagen ampliada"
        onClick={e => e.stopPropagation()}
        className="max-w-[92vw] max-h-[92vh] object-contain rounded-xl shadow-2xl"
      />
    </div>
  );
}

// ─── Item de conversación en la lista ─────────────────────────────────────────
function ConvItem({ conv, selected, onClick }) {
  const s = STATUS[conv.status] || STATUS.bot;
  const time = (() => {
    if (!conv.last_message_time) return '';
    // SQLite datetime('now') retorna UTC sin indicador de zona ("2026-03-26 14:32:05").
    // Convertir a ISO 8601 UTC explícito para que JS lo interprete correctamente.
    const raw = conv.last_message_time;
    const d = new Date(raw.includes('T') ? raw : raw.replace(' ', 'T') + 'Z');
    if (isNaN(d.getTime())) return '';
    if (isToday(d)) return d.toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Hermosillo' });
    return d.toLocaleDateString('es-MX', { weekday: 'short', hour: '2-digit', minute: '2-digit', timeZone: 'America/Hermosillo' }).replace(/\./g, '');
  })();
  return (
    <button onClick={onClick}
      className={clsx(
        'w-full text-left px-4 py-3.5 border-b border-surface-border hover:bg-surface-hover transition-colors',
        selected && 'bg-lime-50 border-l-2 border-l-lime-500'
      )}>
      <div className="flex items-start justify-between gap-2 mb-1">
        <div className="flex items-center gap-2 min-w-0">
          {conv.disconform === 1 && <AlertTriangle className="w-3.5 h-3.5 text-red-500 flex-shrink-0" />}
          <span className="font-semibold text-text-primary text-sm truncate">
            {conv.contact_name || conv.phone}
          </span>
        </div>
        <span className="text-text-muted text-xs flex-shrink-0">{time}</span>
      </div>
      <p className="text-text-secondary text-xs truncate mb-2">{conv.last_message || '—'}</p>
      <div className="flex items-center justify-between">
        <span className={clsx('inline-flex items-center gap-1.5 text-xs px-2 py-0.5 rounded-full border font-medium', s.pill)}>
          <span className={clsx('w-1.5 h-1.5 rounded-full', s.dot)} />{s.label}
        </span>
        {conv.department_name && (
          <span className="text-xs px-2 py-0.5 rounded-full font-medium"
            style={{ background: (conv.department_color || '#84cc16') + '20', color: conv.department_color || '#65a30d' }}>
            {conv.department_name}
          </span>
        )}
      </div>
    </button>
  );
}

// ─── Burbuja de mensaje ────────────────────────────────────────────────────────
function MsgBubble({ msg, onImageClick }) {
  const isUser   = msg.sender_type === 'user';
  const isBot    = msg.sender_type === 'bot';
  const isAgent  = msg.sender_type === 'agent';
  const hasImage = msg.media_url && msg.media_type === 'image';
  // Ocultar el texto placeholder cuando ya hay imagen y no hay caption real
  const showText = msg.content && msg.content !== '🖼️ Imagen';
  return (
    <div className={clsx('flex mb-3', isUser ? 'justify-start' : 'justify-end')}>
      {isUser && (
        <div className="w-7 h-7 rounded-full bg-gray-200 flex items-center justify-center mr-2 flex-shrink-0 mt-1">
          <span className="text-gray-600 text-xs font-semibold">U</span>
        </div>
      )}
      <div className={clsx(
        'max-w-xs lg:max-w-md rounded-2xl px-4 py-2.5 text-sm shadow-card',
        isUser  && 'bg-white border border-surface-border text-text-primary rounded-tl-sm',
        isBot   && 'bg-blue-50 border border-blue-100 text-text-primary rounded-tr-sm',
        isAgent && 'bg-lime-50 border border-lime-200 text-text-primary rounded-tr-sm',
      )}>
        {!isUser && (
          <p className={clsx('text-xs font-semibold mb-1', isBot ? 'text-blue-600' : 'text-lime-700')}>
            {isBot ? '🤖 Bot' : `👤 ${msg.agent_name || 'Agente'}`}
          </p>
        )}
        {hasImage && (
          <div className="mb-1.5">
            <AuthImage src={msg.media_url} onExpand={onImageClick} />
          </div>
        )}
        {showText && (
          <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
        )}
        <p className="text-text-muted text-xs mt-1 text-right">
          {new Date(typeof msg.timestamp === 'string' && !msg.timestamp.includes('T') ? msg.timestamp.replace(' ', 'T') + 'Z' : msg.timestamp).toLocaleTimeString('es-MX', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Hermosillo' })}
        </p>
      </div>
    </div>
  );
}

// ─── Modal de confirmación de borrado ─────────────────────────────────────────
function DeleteConfirmModal({ conv, onConfirm, onCancel, deleting }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-surface-card border border-surface-border rounded-2xl shadow-2xl w-full max-w-sm animate-fade-in">
        {/* Header */}
        <div className="flex items-center justify-between p-5 border-b border-surface-border">
          <div className="flex items-center gap-2">
            <div className="w-8 h-8 bg-red-100 rounded-lg flex items-center justify-center">
              <Trash2 className="w-4 h-4 text-red-600" />
            </div>
            <h3 className="font-semibold text-text-primary">Borrar conversación</h3>
          </div>
          <button onClick={onCancel} disabled={deleting}
            className="text-text-muted hover:text-text-primary transition-colors">
            <X className="w-5 h-5" />
          </button>
        </div>

        {/* Body */}
        <div className="p-5 space-y-4">
          <div className="bg-red-50 border border-red-200 rounded-xl p-4">
            <p className="text-red-700 text-sm font-semibold mb-1">⚠️ Esta acción no se puede deshacer</p>
            <p className="text-red-600 text-xs leading-relaxed">
              Se eliminarán permanentemente <strong>todos los mensajes</strong> de la conversación
              con <strong>{conv.contact_name || conv.phone}</strong>, incluyendo el historial completo.
            </p>
          </div>

          <div className="bg-surface-input border border-surface-border rounded-xl px-4 py-3 space-y-1">
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-muted">Contacto</span>
              <span className="text-text-primary font-medium">{conv.contact_name || conv.phone}</span>
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-muted">Teléfono</span>
              {conv.is_unresolved_lid
                ? <span className="text-amber-600 font-medium">Sin identificar (ID interno WA)</span>
                : <span className="text-text-primary">+{conv.phone}</span>
              }
            </div>
            <div className="flex items-center justify-between text-xs">
              <span className="text-text-muted">Estado</span>
              <span className="text-text-primary capitalize">{conv.status}</span>
            </div>
            {conv.department_name && (
              <div className="flex items-center justify-between text-xs">
                <span className="text-text-muted">Área</span>
                <span className="font-medium" style={{ color: conv.department_color || '#84cc16' }}>
                  {conv.department_name}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex gap-3 px-5 pb-5">
          <button onClick={onCancel} disabled={deleting}
            className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary hover:bg-surface-hover transition-colors disabled:opacity-50">
            Cancelar
          </button>
          <button onClick={onConfirm} disabled={deleting}
            className="flex-1 py-2.5 bg-red-500 hover:bg-red-600 disabled:opacity-50 text-white rounded-xl text-sm font-semibold transition-colors flex items-center justify-center gap-2">
            {deleting
              ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Borrando...</>
              : <><Trash2 className="w-4 h-4" />Sí, borrar todo</>}
          </button>
        </div>
      </div>
    </div>
  );
}

// ─── Componente principal ─────────────────────────────────────────────────────
export default function Conversations() {
  const { user }   = useAuth();
  const { socket } = useSocket();

  const [conversations, setConvs]     = useState([]);
  const [selected,      setSelected]  = useState(null);
  const [messages,      setMessages]  = useState([]);
  const [reply,         setReply]     = useState('');
  const [filter,        setFilter]    = useState('all');
  const [search,        setSearch]    = useState('');
  const [sending,       setSending]   = useState(false);
  const [sendingAmort,  setSendingAmort] = useState(false);
  // Estado del modal de borrado
  const [deleteTarget,  setDeleteTarget] = useState(null); // conv a borrar
  const [deleting,      setDeleting]     = useState(false);
  // Lightbox de imagen
  const [lightboxSrc,   setLightboxSrc]  = useState(null);

  const endRef    = useRef(null);
  const isAdmin   = user?.role === 'admin';

  // ── Carga de datos ───────────────────────────────────────────────────────────
  const loadConvs = useCallback(async () => {
    const { data } = await API.get('/conversations');
    // Deduplicar por contact_id: el backend retorna ordenado por updated_at DESC,
    // por lo que el primer registro de cada contacto es siempre el más reciente.
    const seen = new Set();
    const deduped = data.filter(conv => {
      if (seen.has(conv.contact_id)) return false;
      seen.add(conv.contact_id);
      return true;
    });
    setConvs(deduped);
    // Sincronizar selected con datos frescos — solo actualizar si hay cambio real
    // para no disparar efectos dependientes de selected innecesariamente.
    setSelected(prev => {
      if (!prev) return null;
      const fresh = deduped.find(c => c.id === prev.id);
      if (!fresh) return prev;
      // Comparar por campos clave para evitar re-render por nuevo objeto con mismos datos
      if (
        fresh.status        === prev.status &&
        fresh.assigned_to   === prev.assigned_to &&
        fresh.department_id === prev.department_id &&
        fresh.summary       === prev.summary &&
        fresh.disconform    === prev.disconform &&
        fresh.updated_at    === prev.updated_at
      ) return prev;
      return fresh;
    });
  }, []);

  const loadMsgs = useCallback(async id => {
    const { data } = await API.get(`/conversations/${id}/messages`);
    setMessages(data);
  }, []);

  useEffect(() => { loadConvs(); }, [loadConvs]);
  useEffect(() => { if (selected) loadMsgs(selected.id); }, [selected, loadMsgs]);
  useEffect(() => { endRef.current?.scrollIntoView({ behavior: 'smooth' }); }, [messages]);

  // ── Socket.IO ────────────────────────────────────────────────────────────────
  // Ref para acceder al selected más reciente sin que sea dependencia del efecto,
  // evitando que el efecto se destruya/re-cree en cada cambio de selected.
  const selectedRef = useRef(selected);
  useEffect(() => { selectedRef.current = selected; }, [selected]);

  useEffect(() => {
    if (!socket) return;

    function onMessageNew({ conversationId, message }) {
      if (selectedRef.current?.id === conversationId) setMessages(m => [...m, message]);
      loadConvs();
    }
    function onConvUpdated()  { loadConvs(); }
    function onConvEscalated() { loadConvs(); }
    function onConvDeleted({ conversationId }) {
      loadConvs();
      setSelected(prev => prev?.id === conversationId ? null : prev);
    }

    socket.on('message:new',            onMessageNew);
    socket.on('conversation:updated',   onConvUpdated);
    socket.on('conversation:escalated', onConvEscalated);
    socket.on('conversation:deleted',   onConvDeleted);

    return () => {
      socket.off('message:new',            onMessageNew);
      socket.off('conversation:updated',   onConvUpdated);
      socket.off('conversation:escalated', onConvEscalated);
      socket.off('conversation:deleted',   onConvDeleted);
    };
  }, [socket, loadConvs]);

  // ── Acciones de conversación ─────────────────────────────────────────────────
  async function handleSend(e) {
    e.preventDefault();
    if (!reply.trim() || !selected) return;
    setSending(true);
    try {
      const { data } = await API.post(`/conversations/${selected.id}/messages`, { content: reply });
      setReply('');
    } finally { setSending(false); }
  }

  async function handleTake() {
    const { data } = await API.post(`/conversations/${selected.id}/take`);
    setSelected(data); loadConvs();
  }
  async function handleReturnToBot() {
    const { data } = await API.post(`/conversations/${selected.id}/return-to-bot`);
    setSelected(data); loadConvs();
  }
  async function handleResolve() {
    const { data } = await API.post(`/conversations/${selected.id}/resolve`);
    setSelected(data); loadConvs();
  }

  async function handleSendAmortization() {
    if (sendingAmort) return;
    setSendingAmort(true);
    try {
      await API.post(`/conversations/${selected.id}/send-amortization`);
    } catch (e) {
      alert(e.response?.data?.error || 'Error al enviar amortización');
    } finally {
      setSendingAmort(false);
    }
  }

  // ── Borrar conversación ──────────────────────────────────────────────────────
  function requestDelete(conv, e) {
    e.stopPropagation(); // evitar que seleccione la conv al hacer clic en el botón
    setDeleteTarget(conv);
  }

  async function confirmDelete() {
    if (!deleteTarget) return;
    setDeleting(true);
    try {
      await API.delete(`/conversations/${deleteTarget.id}`);
      // Si era la conversación abierta, cerrarla
      if (selected?.id === deleteTarget.id) {
        setSelected(null);
        setMessages([]);
      }
      setDeleteTarget(null);
      await loadConvs();
    } catch(err) {
      alert(err.response?.data?.error || 'Error al borrar la conversación');
    } finally {
      setDeleting(false);
    }
  }

  // ── Filtros y contadores ─────────────────────────────────────────────────────
  const counts = {
    all:      conversations.length,
    waiting:  conversations.filter(c => c.status === 'waiting').length,
    active:   conversations.filter(c => c.status === 'active').length,
    bot:      conversations.filter(c => c.status === 'bot').length,
    resolved: conversations.filter(c => c.status === 'resolved').length,
  };

  const filtered = conversations.filter(c => {
    const mf = filter === 'all' || c.status === filter;
    const ms = !search || (c.contact_name || c.phone).toLowerCase().includes(search.toLowerCase());
    return mf && ms;
  });

  // ── Render ───────────────────────────────────────────────────────────────────
  return (
    <div className="flex h-full">

      {/* ── Panel izquierdo: lista de conversaciones ── */}
      <div className="w-80 flex flex-col border-r border-surface-border bg-surface-card flex-shrink-0">

        {/* Buscador */}
        <div className="p-4 border-b border-surface-border">
          <div className="relative">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
            <input
              type="text"
              placeholder="Buscar..."
              value={search}
              onChange={e => setSearch(e.target.value)}
              className="w-full bg-surface-input border border-surface-border rounded-xl pl-9 pr-4 py-2 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100"
            />
          </div>
        </div>

        {/* Filtros */}
        <div className="flex gap-1 px-3 py-2 border-b border-surface-border overflow-x-auto scrollbar-none">
          {[
            { k: 'all',      l: 'Todas'    },
            { k: 'waiting',  l: 'Espera'   },
            { k: 'active',   l: 'Activas'  },
            { k: 'bot',      l: 'Bot'      },
            { k: 'resolved', l: 'Resueltas'},
          ].map(f => (
            <button key={f.k} onClick={() => setFilter(f.k)}
              className={clsx(
                'flex-none flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-xs font-medium transition-colors border whitespace-nowrap',
                filter === f.k
                  ? 'bg-lime-50 text-lime-700 border-lime-200'
                  : 'bg-surface-input border-surface-border text-text-secondary hover:text-text-primary'
              )}>
              {f.l}
              <span className={clsx(
                'px-1 py-0.5 rounded-full text-xs leading-none',
                filter === f.k ? 'bg-lime-100 text-lime-700' : 'bg-gray-100 text-text-muted'
              )}>
                {counts[f.k]}
              </span>
            </button>
          ))}
        </div>

        {/* Lista */}
        <div className="flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="flex flex-col items-center justify-center h-full text-text-muted p-8">
              <Inbox className="w-10 h-10 mb-3 opacity-30" />
              <p className="text-sm">Sin conversaciones</p>
            </div>
          ) : (
            filtered.map(c => (
              <div key={c.id} className="relative group">
                <ConvItem
                  conv={c}
                  selected={selected?.id === c.id}
                  onClick={() => setSelected(c)}
                />
                {/* Botón borrar — solo visible para admin, aparece al hacer hover */}
                {isAdmin && (
                  <button
                    onClick={e => requestDelete(c, e)}
                    title="Borrar conversación"
                    className={clsx(
                      'absolute top-3 right-3 p-1.5 rounded-lg transition-all duration-150',
                      'opacity-0 group-hover:opacity-100',
                      'bg-white border border-red-200 text-red-400 hover:bg-red-50 hover:text-red-600',
                      'shadow-sm z-10'
                    )}
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            ))
          )}
        </div>
      </div>

      {/* ── Panel derecho: chat ── */}
      {selected ? (
        <div className="flex-1 flex flex-col bg-surface">

          {/* Header del chat */}
          <div className="flex items-center justify-between px-6 py-3.5 border-b border-surface-border bg-surface-card shadow-card">
            <div className="flex items-center gap-3">
              <div className="w-9 h-9 rounded-full bg-lime-100 flex items-center justify-center">
                <span className="text-lime-700 font-bold text-sm">
                  {(selected.contact_name || selected.phone)[0]?.toUpperCase()}
                </span>
              </div>
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="font-semibold text-text-primary text-sm">
                    {selected.contact_name || selected.phone}
                  </h2>
                  {selected.disconform === 1 && (
                    <span className="inline-flex items-center gap-1 text-xs bg-red-50 text-red-600 border border-red-200 px-2 py-0.5 rounded-full">
                      <AlertTriangle className="w-3 h-3" /> Inconforme
                    </span>
                  )}
                </div>
                <p className="text-text-muted text-xs">
                  {selected.is_unresolved_lid ? 'Sin identificar (ID interno WA)' : `+${selected.phone}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {/* Resumen IA */}
              {selected.summary && (
                <div className="hidden lg:block max-w-xs bg-yellow-50 border border-yellow-200 rounded-xl px-3 py-2">
                  <p className="text-yellow-700 text-xs font-semibold mb-0.5">📋 Resumen IA</p>
                  <p className="text-text-secondary text-xs leading-relaxed">{selected.summary}</p>
                </div>
              )}

              {/* Acciones de estado */}
              {selected.status === 'waiting' && (
                <button onClick={handleTake}
                  className="flex items-center gap-1.5 bg-lime-500 hover:bg-lime-600 text-white text-xs font-semibold px-3 py-2 rounded-xl transition-colors shadow-sm">
                  <UserCheck className="w-3.5 h-3.5" /> Tomar
                </button>
              )}
              {selected.status === 'active' && (
                <>
                  <button onClick={handleReturnToBot}
                    className="flex items-center gap-1.5 bg-blue-50 hover:bg-blue-100 text-blue-700 border border-blue-200 text-xs font-semibold px-3 py-2 rounded-xl transition-colors">
                    <Bot className="w-3.5 h-3.5" /> Devolver al bot
                  </button>
                  <button onClick={handleResolve}
                    className="flex items-center gap-1.5 bg-gray-100 hover:bg-gray-200 text-text-secondary text-xs font-semibold px-3 py-2 rounded-xl transition-colors">
                    <CheckCheck className="w-3.5 h-3.5" /> Resolver
                  </button>
                </>
              )}

              {/* Botón amortización — visible en todos los estados */}
              <button
                onClick={handleSendAmortization}
                disabled={sendingAmort}
                title="Enviar tabla de amortización de préstamos activos"
                className="flex items-center gap-1.5 bg-amber-50 hover:bg-amber-100 text-amber-700 border border-amber-200 text-xs font-semibold px-3 py-2 rounded-xl transition-colors disabled:opacity-50"
              >
                <Table2 className="w-3.5 h-3.5" />
                {sendingAmort ? 'Enviando…' : 'Amortización'}
              </button>

              {/* Botón borrar en el header del chat (solo admin) */}
              {isAdmin && (
                <button
                  onClick={e => requestDelete(selected, e)}
                  title="Borrar esta conversación"
                  className="flex items-center gap-1.5 bg-red-50 hover:bg-red-100 text-red-600 border border-red-200 text-xs font-semibold px-3 py-2 rounded-xl transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">Borrar</span>
                </button>
              )}
            </div>
          </div>

          {/* Mensajes */}
          <div className="flex-1 overflow-y-auto p-6 space-y-1">
            {messages.length === 0 ? (
              <div className="flex items-center justify-center h-full text-text-muted">
                <p className="text-sm">Sin mensajes aún</p>
              </div>
            ) : (
              messages.map(m => <MsgBubble key={m.id} msg={m} onImageClick={setLightboxSrc} />)
            )}
            <div ref={endRef} />
          </div>

          {/* Input de respuesta */}
          {(selected.status === 'active' && (selected.assigned_to === user?.id || selected.assigned_to === null)) || isAdmin
            ? (
              <form onSubmit={handleSend}
                className="flex items-end gap-3 p-4 border-t border-surface-border bg-surface-card">
                <textarea
                  value={reply}
                  onChange={e => setReply(e.target.value)}
                  onKeyDown={e => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); handleSend(e); }}}
                  placeholder="Escribe tu respuesta... (Enter para enviar)"
                  rows={2}
                  className="flex-1 bg-surface-input border border-surface-border rounded-xl px-4 py-3 text-sm text-text-primary placeholder-text-muted resize-none focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100"
                />
                <button type="submit" disabled={!reply.trim() || sending}
                  className="p-3 bg-lime-500 hover:bg-lime-600 disabled:opacity-40 text-white rounded-xl transition-colors shadow-sm">
                  <Send className="w-4 h-4" />
                </button>
              </form>
            ) : selected.status !== 'resolved' && (
              <div className="p-4 border-t border-surface-border bg-surface-card">
                <p className="text-center text-text-muted text-xs">
                  {selected.status === 'waiting' ? '⚠️ Toma la conversación para responder' :
                   selected.status === 'bot'     ? '🤖 El bot está manejando esta conversación' :
                   `Asignada a ${selected.agent_name}`}
                </p>
              </div>
            )
          }
        </div>
      ) : (
        <div className="flex-1 flex flex-col items-center justify-center bg-surface text-text-muted">
          <div className="w-16 h-16 bg-surface-card border border-surface-border rounded-2xl flex items-center justify-center mb-4 shadow-card">
            <ChevronRight className="w-8 h-8 opacity-30" />
          </div>
          <p className="font-semibold text-text-secondary">Selecciona una conversación</p>
          <p className="text-sm mt-1">para ver los mensajes</p>
        </div>
      )}

      {/* ── Modal de confirmación de borrado ── */}
      {deleteTarget && (
        <DeleteConfirmModal
          conv={deleteTarget}
          onConfirm={confirmDelete}
          onCancel={() => !deleting && setDeleteTarget(null)}
          deleting={deleting}
        />
      )}

      {/* ── Lightbox de imagen ── */}
      {lightboxSrc && (
        <ImageLightbox src={lightboxSrc} onClose={() => setLightboxSrc(null)} />
      )}
    </div>
  );
}
