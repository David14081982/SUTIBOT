// src/pages/Settings.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import API from '../lib/api';
import { useAuth, SYSTEM_SCREENS } from '../store/AuthContext';
import {
  Save, Upload, X, Bot, Monitor, User,
  CheckCircle, RefreshCw, Lock, Users,
  ChevronDown, ChevronUp,
} from 'lucide-react';
import clsx from 'clsx';

const API_BASE = process.env.REACT_APP_API_URL || 'http://localhost:3001/api';

// ─── Toggle Switch ────────────────────────────────────────────────────────────
function Toggle({ checked, onChange, disabled = false }) {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => !disabled && onChange(!checked)}
      aria-checked={checked}
      role="switch"
      className={clsx(
        'relative inline-flex h-6 w-11 flex-shrink-0 items-center rounded-full transition-colors duration-200',
        checked  ? 'bg-lime-500' : 'bg-gray-300',
        disabled ? 'opacity-40 cursor-not-allowed' : 'cursor-pointer'
      )}
    >
      <span className={clsx(
        'inline-block h-4 w-4 transform rounded-full bg-white shadow transition-transform duration-200',
        checked ? 'translate-x-6' : 'translate-x-1'
      )} />
    </button>
  );
}

// ─── Sección: Permisos de Pantallas para Agentes ─────────────────────────────
function ScreenPermissionsSection() {
  const [agents,       setAgents]       = useState([]);
  const [selectedId,   setSelectedId]   = useState('');
  const [screens,      setScreens]      = useState([]);   // [{ key, label, allowed }]
  const [loadingPerms, setLoadingPerms] = useState(false);
  const [saving,       setSaving]       = useState(false);
  const [saved,        setSaved]        = useState(false);
  const [error,        setError]        = useState('');
  const [open,         setOpen]         = useState(true);  // sección expandida por defecto

  // Cargar agentes activos (no admins)
  useEffect(() => {
    API.get('/agents')
      .then(({ data }) => setAgents(data.filter(a => a.role !== 'admin' && a.active)))
      .catch(() => setError('No se pudo cargar la lista de agentes'));
  }, []);

  // Cargar permisos del agente seleccionado
  const loadPerms = useCallback(async (userId) => {
    if (!userId) return;
    setLoadingPerms(true);
    setError('');
    setSaved(false);
    try {
      const { data } = await API.get(`/screen-permissions/${userId}`);
      setScreens(data.screens || []);
    } catch(err) {
      setError(err.response?.data?.error || 'Error al cargar permisos');
      setScreens([]);
    } finally {
      setLoadingPerms(false);
    }
  }, []);

  function handleSelectAgent(e) {
    const id = e.target.value;
    setSelectedId(id);
    setScreens([]);
    setSaved(false);
    setError('');
    if (id) loadPerms(id);
  }

  function toggleScreen(key) {
    setScreens(prev => prev.map(s => s.key === key ? { ...s, allowed: !s.allowed } : s));
    setSaved(false);
  }

  function selectAll(allowed) {
    setScreens(prev => prev.map(s => ({ ...s, allowed })));
    setSaved(false);
  }

  async function handleSave() {
    if (!selectedId || screens.length === 0) return;
    setSaving(true);
    setError('');
    setSaved(false);
    try {
      await API.put(`/screen-permissions/${selectedId}`, { screens });
      setSaved(true);
      setTimeout(() => setSaved(false), 3500);
    } catch(err) {
      setError(err.response?.data?.error || 'Error al guardar los permisos');
    } finally {
      setSaving(false);
    }
  }

  const selectedAgent = agents.find(a => String(a.id) === String(selectedId));
  const allowedCount  = screens.filter(s => s.allowed).length;
  const hasAgents     = agents.length > 0;

  return (
    <div className="bg-surface-card border border-surface-border rounded-2xl shadow-card overflow-hidden">

      {/* Header colapsable */}
      <button
        type="button"
        onClick={() => setOpen(o => !o)}
        className="w-full flex items-center justify-between p-6 hover:bg-surface-hover transition-colors text-left"
      >
        <div className="flex items-center gap-3">
          <div className="w-8 h-8 bg-violet-100 rounded-lg flex items-center justify-center flex-shrink-0">
            <Lock className="w-4 h-4 text-violet-600" />
          </div>
          <div>
            <h2 className="font-semibold text-text-primary">Permisos de Pantallas para Agentes</h2>
            <p className="text-text-muted text-xs mt-0.5">
              Controla qué módulos ve cada agente en su panel
            </p>
          </div>
        </div>
        {open
          ? <ChevronUp   className="w-4 h-4 text-text-muted flex-shrink-0" />
          : <ChevronDown className="w-4 h-4 text-text-muted flex-shrink-0" />}
      </button>

      {open && (
        <div className="border-t border-surface-border px-6 pb-6 pt-5 space-y-5">

          {/* Sin agentes */}
          {!hasAgents && (
            <div className="text-center py-8 text-text-muted">
              <Users className="w-10 h-10 mx-auto mb-3 opacity-25" />
              <p className="text-sm font-medium">No hay agentes registrados</p>
              <p className="text-xs mt-1">Crea agentes desde el módulo Agentes para configurar sus permisos</p>
            </div>
          )}

          {hasAgents && (
            <>
              {/* Selector de agente */}
              <div>
                <label className="block text-sm font-medium text-text-primary mb-2">
                  Seleccionar agente
                </label>
                <div className="flex gap-2">
                  <select
                    value={selectedId}
                    onChange={handleSelectAgent}
                    className="flex-1 bg-surface-input border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100 transition-colors"
                  >
                    <option value="">— Elige un agente —</option>
                    {agents.map(a => (
                      <option key={a.id} value={a.id}>
                        {a.name}
                        {a.department_name ? ` · ${a.department_name}` : ''}
                      </option>
                    ))}
                  </select>

                  {selectedId && (
                    <button
                      type="button"
                      onClick={() => loadPerms(selectedId)}
                      disabled={loadingPerms}
                      title="Recargar permisos"
                      className="p-2.5 bg-surface-input border border-surface-border rounded-xl hover:bg-surface-hover text-text-muted hover:text-text-primary transition-colors disabled:opacity-40"
                    >
                      <RefreshCw className={clsx('w-4 h-4', loadingPerms && 'animate-spin')} />
                    </button>
                  )}
                </div>
              </div>

              {/* Placeholder sin agente seleccionado */}
              {!selectedId && (
                <div className="text-center py-8 text-text-muted border border-dashed border-surface-border rounded-xl">
                  <Lock className="w-8 h-8 mx-auto mb-2 opacity-20" />
                  <p className="text-sm">Selecciona un agente para ver y editar sus permisos</p>
                  <p className="text-xs mt-1">Los administradores siempre tienen acceso total</p>
                </div>
              )}

              {/* Contenido del agente seleccionado */}
              {selectedId && (
                <>
                  {/* Resumen del agente */}
                  {selectedAgent && (
                    <div className="flex items-center gap-3 bg-violet-50 border border-violet-200 rounded-xl px-4 py-3">
                      <div className="w-9 h-9 rounded-full bg-violet-100 flex items-center justify-center flex-shrink-0">
                        <span className="text-violet-700 text-sm font-bold">
                          {selectedAgent.name[0]?.toUpperCase()}
                        </span>
                      </div>
                      <div className="flex-1 min-w-0">
                        <p className="text-violet-800 font-semibold text-sm truncate">{selectedAgent.name}</p>
                        <p className="text-violet-500 text-xs">
                          {selectedAgent.department_name || 'Sin área'} ·{' '}
                          {screens.length > 0
                            ? `${allowedCount} de ${screens.length} pantallas permitidas`
                            : 'Cargando…'}
                        </p>
                      </div>
                      {/* Acciones rápidas */}
                      {screens.length > 0 && (
                        <div className="flex gap-1.5 flex-shrink-0">
                          <button
                            type="button"
                            onClick={() => selectAll(true)}
                            className="text-xs px-2.5 py-1.5 bg-lime-50 border border-lime-200 text-lime-700 rounded-lg hover:bg-lime-100 transition-colors font-medium"
                          >
                            Todo
                          </button>
                          <button
                            type="button"
                            onClick={() => selectAll(false)}
                            className="text-xs px-2.5 py-1.5 bg-red-50 border border-red-200 text-red-600 rounded-lg hover:bg-red-100 transition-colors font-medium"
                          >
                            Ninguno
                          </button>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Spinner de carga */}
                  {loadingPerms && (
                    <div className="flex items-center justify-center py-8">
                      <div className="w-6 h-6 border-2 border-lime-200 border-t-lime-500 rounded-full animate-spin" />
                    </div>
                  )}

                  {/* Lista de pantallas */}
                  {!loadingPerms && screens.length > 0 && (
                    <div className="space-y-2">
                      {screens.map(screen => (
                        <div
                          key={screen.key}
                          className={clsx(
                            'flex items-center justify-between rounded-xl px-4 py-3 border transition-all duration-150',
                            screen.allowed
                              ? 'bg-lime-50 border-lime-200'
                              : 'bg-surface-input border-surface-border'
                          )}
                        >
                          <div className="flex items-center gap-3 min-w-0">
                            {/* Indicador de estado */}
                            <span className={clsx(
                              'w-2 h-2 rounded-full flex-shrink-0',
                              screen.allowed ? 'bg-lime-500' : 'bg-gray-300'
                            )} />
                            <div className="min-w-0">
                              <p className={clsx(
                                'text-sm font-medium truncate',
                                screen.allowed ? 'text-lime-700' : 'text-text-secondary'
                              )}>
                                {screen.label}
                              </p>
                              <p className="text-xs text-text-muted">
                                {screen.allowed ? 'Visible en el menú · accesible' : 'Oculto · bloqueado por URL'}
                              </p>
                            </div>
                          </div>
                          <Toggle
                            checked={screen.allowed}
                            onChange={() => toggleScreen(screen.key)}
                          />
                        </div>
                      ))}
                    </div>
                  )}

                  {/* Feedback */}
                  {error && (
                    <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">
                      {error}
                    </div>
                  )}
                  {saved && (
                    <div className="bg-lime-50 border border-lime-200 rounded-xl p-3 text-sm text-lime-700 flex items-center gap-2">
                      <CheckCircle className="w-4 h-4 flex-shrink-0" />
                      Permisos guardados. El agente verá los cambios en su próxima sesión.
                    </div>
                  )}

                  {/* Botón guardar */}
                  {screens.length > 0 && (
                    <button
                      type="button"
                      onClick={handleSave}
                      disabled={saving || loadingPerms}
                      className="w-full py-2.5 bg-violet-500 hover:bg-violet-600 disabled:opacity-50 text-white font-semibold rounded-xl text-sm transition-colors shadow-sm flex items-center justify-center gap-2"
                    >
                      {saving
                        ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Guardando…</>
                        : <><Save className="w-4 h-4" />Guardar permisos</>}
                    </button>
                  )}
                </>
              )}
            </>
          )}
        </div>
      )}
    </div>
  );
}

// ─── Página principal de Configuración ───────────────────────────────────────
export default function Settings() {
  const { user } = useAuth();
  const isAdmin  = user?.role === 'admin';

  const [form, setForm]               = useState({});
  const [iconFile, setIconFile]       = useState(null);
  const [iconPreview, setIconPreview] = useState(null);
  const [saving, setSaving]           = useState(false);
  const [saved, setSaved]             = useState(false);
  const [error, setError]             = useState('');
  const fileRef = useRef();

  async function load() {
    const { data } = await API.get('/config');
    setForm({
      platform_name:    data.platform_name    || 'WA Agent',
      bot_name:         data.bot_name         || 'Centro de Ayuda',
      browser_title:    data.browser_title    || 'SUTIBOT WHATSAPP',
      transfer_message: data.transfer_message || 'Para darte una mejor solución, te voy a conectar con un asesor especializado.',
    });
    if (data.platform_icon) setIconPreview(data.platform_icon);
  }

  useEffect(() => { load(); }, []);

  useEffect(() => {
    if (form.browser_title) document.title = form.browser_title;
  }, [form.browser_title]);

  function handleIconChange(e) {
    const f = e.target.files[0];
    if (!f) return;
    setIconFile(f);
    const reader = new FileReader();
    reader.onload = ev => setIconPreview(ev.target.result);
    reader.readAsDataURL(f);
  }

  async function handleSave(e) {
    e.preventDefault();
    setSaving(true); setError(''); setSaved(false);
    try {
      if (iconFile) {
        const fd = new FormData();
        fd.append('icon', iconFile);
        await API.post('/config/icon', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
        setIconFile(null);
      }
      await API.put('/config', form);
      document.title = form.browser_title || 'SUTIBOT WHATSAPP';
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
      await load();
    } catch(err) {
      setError(err.response?.data?.error || 'Error al guardar');
    } finally { setSaving(false); }
  }

  async function removeIcon() {
    await API.delete('/config/icon');
    setIconPreview(null);
    setIconFile(null);
    if (fileRef.current) fileRef.current.value = '';
    load();
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">

      {/* Header */}
      <div className="mb-6">
        <h1 className="text-xl font-bold text-text-primary">Configuración</h1>
        <p className="text-text-muted text-sm mt-0.5">Personaliza la identidad del sistema y los permisos de acceso</p>
      </div>

      <div className="space-y-6">

        {/* ── Formulario de configuración general ───────────────────────── */}
        <form onSubmit={handleSave} className="space-y-6">

          {/* Identidad de la plataforma */}
          <div className="bg-surface-card border border-surface-border rounded-2xl p-6 shadow-card">
            <div className="flex items-center gap-2 mb-5">
              <div className="w-8 h-8 bg-lime-100 rounded-lg flex items-center justify-center">
                <Monitor className="w-4 h-4 text-lime-600" />
              </div>
              <h2 className="font-semibold text-text-primary">Identidad de la plataforma</h2>
            </div>

            <div className="space-y-5">
              {/* Ícono */}
              <div>
                <label className="block text-sm font-medium text-text-primary mb-3">Ícono o logotipo</label>
                <div className="flex items-center gap-4">
                  <div className="w-16 h-16 rounded-2xl border-2 border-surface-border bg-surface-input flex items-center justify-center overflow-hidden flex-shrink-0">
                    {iconPreview
                      ? <img src={iconPreview.startsWith('data:') ? iconPreview : `${API_BASE}${iconPreview.replace('/api','')}`}
                          alt="Logo" className="w-full h-full object-cover" />
                      : <Bot className="w-8 h-8 text-lime-500" />}
                  </div>
                  <div className="flex-1">
                    <div className="flex gap-2">
                      <button type="button" onClick={() => fileRef.current?.click()}
                        className="flex items-center gap-2 px-4 py-2 bg-surface-input border border-surface-border hover:bg-surface-hover rounded-xl text-sm text-text-secondary transition-colors">
                        <Upload className="w-4 h-4" /> Subir imagen
                      </button>
                      {iconPreview && (
                        <button type="button" onClick={removeIcon}
                          className="flex items-center gap-2 px-4 py-2 bg-red-50 border border-red-200 hover:bg-red-100 rounded-xl text-sm text-red-600 transition-colors">
                          <X className="w-4 h-4" /> Quitar
                        </button>
                      )}
                    </div>
                    <p className="text-text-muted text-xs mt-2">PNG, JPG o SVG · Máximo 2MB · Recomendado: 64×64px</p>
                  </div>
                </div>
                <input ref={fileRef} type="file" accept="image/png,image/jpeg,image/jpg,image/svg+xml,image/webp"
                  onChange={handleIconChange} className="hidden" />
              </div>

              {/* Nombre */}
              <div>
                <label className="block text-sm font-medium text-text-primary mb-2">Nombre de la plataforma</label>
                <input type="text" value={form.platform_name || ''}
                  onChange={e => setForm(f => ({ ...f, platform_name: e.target.value }))}
                  placeholder="WA Agent"
                  className="w-full bg-surface-input border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
                <p className="text-text-muted text-xs mt-1">Aparece en el sidebar del dashboard</p>
              </div>

              {/* Título pestaña */}
              <div>
                <label className="block text-sm font-medium text-text-primary mb-2">Título de la pestaña del navegador</label>
                <input type="text" value={form.browser_title || ''}
                  onChange={e => setForm(f => ({ ...f, browser_title: e.target.value }))}
                  placeholder="SUTIBOT WHATSAPP"
                  className="w-full bg-surface-input border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
                <p className="text-text-muted text-xs mt-1">
                  Vista previa: <span className="font-medium text-text-primary">{form.browser_title || 'SUTIBOT WHATSAPP'}</span>
                </p>
              </div>
            </div>
          </div>

          {/* Identidad del bot */}
          <div className="bg-surface-card border border-surface-border rounded-2xl p-6 shadow-card">
            <div className="flex items-center gap-2 mb-5">
              <div className="w-8 h-8 bg-blue-100 rounded-lg flex items-center justify-center">
                <Bot className="w-4 h-4 text-blue-600" />
              </div>
              <h2 className="font-semibold text-text-primary">Identidad del asistente automático</h2>
            </div>
            <div>
              <label className="block text-sm font-medium text-text-primary mb-2">Nombre del asistente (bot)</label>
              <input type="text" value={form.bot_name || ''}
                onChange={e => setForm(f => ({ ...f, bot_name: e.target.value }))}
                placeholder="Centro de Ayuda"
                className="w-full bg-surface-input border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
              <p className="text-text-muted text-xs mt-1">Nombre con el que el bot se identifica ante los clientes</p>
            </div>
            <div className="mt-4 bg-blue-50 border border-blue-100 rounded-xl p-4">
              <p className="text-blue-600 text-xs font-semibold mb-2">Vista previa — Mensaje del bot</p>
              <div className="bg-white rounded-xl px-4 py-2.5 border border-blue-100 inline-block">
                <p className="text-blue-600 text-xs font-semibold mb-1">🤖 {form.bot_name || 'Centro de Ayuda'}</p>
                <p className="text-text-primary text-sm">Hola, ¿en qué puedo ayudarte?</p>
              </div>
            </div>
          </div>

          {/* Escalamiento */}
          <div className="bg-surface-card border border-surface-border rounded-2xl p-6 shadow-card">
            <div className="flex items-center gap-2 mb-5">
              <div className="w-8 h-8 bg-purple-100 rounded-lg flex items-center justify-center">
                <User className="w-4 h-4 text-purple-600" />
              </div>
              <h2 className="font-semibold text-text-primary">Escalamiento a agente humano</h2>
            </div>
            <div>
              <label className="block text-sm font-medium text-text-primary mb-2">Mensaje de transferencia</label>
              <textarea value={form.transfer_message || ''}
                onChange={e => setForm(f => ({ ...f, transfer_message: e.target.value }))}
                rows={3}
                placeholder="Para darte una mejor solución, te voy a conectar con un asesor especializado."
                className="w-full bg-surface-input border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted resize-none focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
              <p className="text-text-muted text-xs mt-1">Se envía automáticamente cuando el bot escala a un agente</p>
            </div>
            {/* Flujo */}
            <div className="mt-4 space-y-2">
              <p className="text-text-muted text-xs font-semibold uppercase tracking-wide">Flujo de atención</p>
              <div className="flex items-start gap-3 p-3 bg-blue-50 border border-blue-100 rounded-xl">
                <div className="w-7 h-7 bg-blue-100 rounded-full flex items-center justify-center flex-shrink-0">
                  <Bot className="w-3.5 h-3.5 text-blue-600" />
                </div>
                <div>
                  <p className="text-blue-700 text-xs font-semibold">{form.bot_name || 'Centro de Ayuda'} (Bot automático)</p>
                  <p className="text-text-secondary text-xs mt-0.5">Responde preguntas del FAQ automáticamente</p>
                </div>
              </div>
              <div className="flex items-center gap-2 px-3">
                <div className="flex-1 h-px bg-surface-border" /><span className="text-text-muted text-xs">escala</span><div className="flex-1 h-px bg-surface-border" />
              </div>
              <div className="p-3 bg-yellow-50 border border-yellow-100 rounded-xl">
                <p className="text-yellow-700 text-xs font-semibold mb-1">Mensaje automático de transferencia:</p>
                <p className="text-text-primary text-xs italic">"{form.transfer_message || 'Para darte una mejor solución...'}"</p>
              </div>
              <div className="flex items-center gap-2 px-3">
                <div className="flex-1 h-px bg-surface-border" /><span className="text-text-muted text-xs">luego</span><div className="flex-1 h-px bg-surface-border" />
              </div>
              <div className="flex items-start gap-3 p-3 bg-lime-50 border border-lime-100 rounded-xl">
                <div className="w-7 h-7 bg-lime-100 rounded-full flex items-center justify-center flex-shrink-0">
                  <User className="w-3.5 h-3.5 text-lime-600" />
                </div>
                <div>
                  <p className="text-lime-700 text-xs font-semibold">Agente · Atención al Cliente</p>
                  <p className="text-text-secondary text-xs mt-0.5">El agente continúa la conversación con su nombre y área</p>
                </div>
              </div>
            </div>
          </div>

          {/* Feedback general */}
          {error && (
            <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">{error}</div>
          )}
          {saved && (
            <div className="bg-lime-50 border border-lime-200 rounded-xl p-3 text-sm text-lime-700 flex items-center gap-2">
              <CheckCircle className="w-4 h-4" /> Configuración guardada correctamente
            </div>
          )}

          {/* Guardar */}
          {isAdmin && (
            <button type="submit" disabled={saving}
              className="w-full py-3 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white font-semibold rounded-xl text-sm transition-colors shadow-sm flex items-center justify-center gap-2">
              {saving
                ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Guardando…</>
                : <><Save className="w-4 h-4" />Guardar configuración</>}
            </button>
          )}
        </form>

        {/* ── Permisos de Pantallas (solo admin) ────────────────────────── */}
        {isAdmin && <ScreenPermissionsSection />}

      </div>
    </div>
  );
}
