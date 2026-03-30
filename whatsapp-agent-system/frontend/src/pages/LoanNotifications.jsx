// src/pages/LoanNotifications.jsx
import React, { useState, useEffect } from 'react';
import API from '../lib/api';
import { useAuth } from '../store/AuthContext';
import {
  RefreshCw, Send, CheckCircle, XCircle, Clock,
  AlertTriangle, Pause, Play, DollarSign, Users, FileText, Save,
} from 'lucide-react';
import clsx from 'clsx';

export default function LoanNotifications() {
  const { user }       = useAuth();
  const isAdmin        = user?.role === 'admin';
  const [tab, setTab]  = useState('pending');

  const [pending,  setPending]  = useState([]);
  const [log,      setLog]      = useState([]);
  const [stats,    setStats]    = useState(null);
  const [paused,   setPaused]   = useState(false);
  const [selected, setSelected] = useState(new Set());

  const [loading,  setLoading]  = useState(false);
  const [sending,  setSending]  = useState(false);
  const [result,   setResult]   = useState(null);

  // ─── Plantilla ─────────────────────────────────────────────────────────────
  const [template,         setTemplate]         = useState('');
  const [templateOriginal, setTemplateOriginal] = useState('');
  const [templateLoading,  setTemplateLoading]  = useState(false);
  const [templateSaving,   setTemplateSaving]   = useState(false);
  const [templateStatus,   setTemplateStatus]   = useState(null);

  async function loadPending() {
    setLoading(true);
    setResult(null);
    try {
      const { data } = await API.get('/loans/pending');
      setPending(data.pending || []);
      setPaused(data.paused  || false);
      setSelected(new Set());
    } catch(err) {
      setResult({ ok: false, error: err.response?.data?.error || 'Error al cargar pendientes' });
    } finally { setLoading(false); }
  }

  async function loadLog() {
    try {
      const [logRes, statsRes] = await Promise.all([
        API.get('/loans/log'),
        API.get('/loans/stats'),
      ]);
      setLog(logRes.data);
      setStats(statsRes.data);
    } catch(err) {
      console.error('Error cargando historial:', err.message);
    }
  }

  async function loadTemplate() {
    setTemplateLoading(true);
    try {
      const { data } = await API.get('/loans/template');
      setTemplate(data.template || '');
      setTemplateOriginal(data.template || '');
    } catch(err) {
      setTemplateStatus({ ok: false, msg: err.response?.data?.error || 'Error al cargar plantilla' });
    } finally { setTemplateLoading(false); }
  }

  async function handleSaveTemplate() {
    setTemplateSaving(true);
    setTemplateStatus(null);
    try {
      await API.put('/loans/template', { template });
      setTemplateOriginal(template);
      setTemplateStatus({ ok: true, msg: 'Plantilla guardada. Se usará en el próximo envío.' });
    } catch(err) {
      setTemplateStatus({ ok: false, msg: err.response?.data?.error || 'Error al guardar' });
    } finally { setTemplateSaving(false); }
  }

  useEffect(() => {
    loadPending();
    loadLog();
    loadTemplate();
  }, []);

  async function handleSendAll() {
    if (!window.confirm(`¿Enviar notificación a los ${pending.length} préstamos pendientes?`)) return;
    setSending(true); setResult(null);
    try {
      const { data } = await API.post('/loans/sync-and-send');
      setResult({ ok: true, ...data });
      await loadPending();
      await loadLog();
    } catch(err) {
      setResult({ ok: false, error: err.response?.data?.error || 'Error al enviar' });
    } finally { setSending(false); }
  }

  async function handleSendSelected() {
    const ids = Array.from(selected);
    if (!ids.length) return;
    if (!window.confirm(`¿Enviar notificación a ${ids.length} préstamo(s) seleccionado(s)?`)) return;
    setSending(true); setResult(null);
    try {
      const { data } = await API.post('/loans/send-selected', { ids });
      setResult({ ok: true, ...data });
      await loadPending();
      await loadLog();
    } catch(err) {
      setResult({ ok: false, error: err.response?.data?.error || 'Error al enviar' });
    } finally { setSending(false); }
  }

  async function handleTogglePause() {
    try {
      if (paused) {
        await API.post('/loans/resume');
        setPaused(false);
      } else {
        await API.post('/loans/pause');
        setPaused(true);
      }
    } catch(err) {
      setResult({ ok: false, error: err.response?.data?.error || 'Error al cambiar pausa' });
    }
  }

  function toggleSelect(loanId) {
    setSelected(prev => {
      const next = new Set(prev);
      if (next.has(loanId)) next.delete(loanId); else next.add(loanId);
      return next;
    });
  }

  function toggleSelectAll() {
    if (selected.size === pending.length) {
      setSelected(new Set());
    } else {
      setSelected(new Set(pending.map(l => l.loan_id)));
    }
  }

  return (
    <div className="p-6 max-w-5xl mx-auto">

      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <div className="flex items-center gap-3">
            <h1 className="text-xl font-bold text-text-primary">Notificaciones de Préstamos</h1>
            <span className={clsx(
              'inline-flex items-center gap-1 text-xs px-2.5 py-1 rounded-full font-medium border',
              paused
                ? 'bg-red-50 text-red-600 border-red-200'
                : 'bg-lime-50 text-lime-700 border-lime-200'
            )}>
              <span className={clsx('w-1.5 h-1.5 rounded-full', paused ? 'bg-red-500' : 'bg-lime-500 animate-pulse')} />
              {paused ? 'Pausado' : 'Activo'}
            </span>
          </div>
          <p className="text-text-muted text-sm mt-0.5">
            {pending.length} pendiente{pending.length !== 1 ? 's' : ''}
            {stats && ` · ${stats.sent} enviados total · ${stats.today} hoy`}
          </p>
        </div>

        {isAdmin && (
          <div className="flex gap-2">
            <button onClick={loadPending} disabled={loading}
              className="flex items-center gap-2 px-3 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors">
              <RefreshCw className={clsx('w-4 h-4', loading && 'animate-spin')} />
              Sincronizar
            </button>

            <button onClick={handleTogglePause}
              className={clsx(
                'flex items-center gap-2 px-3 py-2 text-sm rounded-xl border transition-colors',
                paused
                  ? 'bg-lime-50 border-lime-200 text-lime-700 hover:bg-lime-100'
                  : 'bg-surface-card border-surface-border text-text-secondary hover:bg-surface-hover'
              )}>
              {paused ? <><Play className="w-4 h-4" /> Reanudar</> : <><Pause className="w-4 h-4" /> Pausar</>}
            </button>

            <button onClick={handleSendSelected}
              disabled={sending || selected.size === 0 || paused}
              className="flex items-center gap-2 px-3 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover disabled:opacity-40 text-text-secondary text-sm rounded-xl transition-colors">
              <Send className="w-4 h-4" />
              Enviar seleccionados ({selected.size})
            </button>

            <button onClick={handleSendAll}
              disabled={sending || pending.length === 0 || paused}
              className="flex items-center gap-2 px-4 py-2 bg-lime-500 hover:bg-lime-600 shadow-sm disabled:opacity-40 text-white text-sm font-medium rounded-xl transition-colors">
              {sending
                ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Enviando...</>
                : <><DollarSign className="w-4 h-4" />Enviar todos</>}
            </button>
          </div>
        )}
      </div>

      {/* Banner pausa */}
      {paused && (
        <div className="bg-red-50 border border-red-200 rounded-2xl p-4 mb-6 flex items-center gap-3">
          <AlertTriangle className="w-5 h-5 text-red-600 flex-shrink-0" />
          <div>
            <p className="font-semibold text-red-600 text-sm">Notificaciones pausadas</p>
            <p className="text-red-500 text-xs mt-0.5">El envío de notificaciones está desactivado. Haz clic en "Reanudar" para activarlo.</p>
          </div>
        </div>
      )}

      {/* Resultado de envío */}
      {result && (
        <div className={clsx('rounded-2xl border p-4 mb-6 flex items-start gap-3',
          result.ok ? 'bg-lime-50 border-lime-200' : 'bg-red-50 border-red-200')}>
          {result.ok
            ? <CheckCircle className="w-5 h-5 text-lime-700 flex-shrink-0 mt-0.5" />
            : <XCircle    className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />}
          <div>
            <p className={clsx('font-medium text-sm', result.ok ? 'text-lime-700' : 'text-red-600')}>
              {result.ok
                ? `✅ Enviados ${result.sent} de ${result.total} préstamo(s)`
                : `❌ ${result.error}`}
            </p>
            {result.ok && result.errors > 0 && (
              <p className="text-text-secondary text-xs mt-1">{result.errors} error(es) al enviar — ver historial para detalles</p>
            )}
            {result.paused && (
              <p className="text-yellow-700 text-xs mt-1">Las notificaciones están pausadas</p>
            )}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 mb-6 bg-surface-card border border-surface-border rounded-xl p-1">
        {[
          { key: 'pending',  label: `Pendientes (${pending.length})`, icon: DollarSign },
          { key: 'log',      label: 'Historial',                      icon: Clock      },
          { key: 'template', label: 'Plantilla',                      icon: FileText   },
        ].map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => setTab(key)}
            className={clsx('flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-colors',
              tab === key ? 'bg-lime-50 text-lime-700 border border-lime-200' : 'text-text-secondary hover:text-text-primary')}>
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* TAB: PENDIENTES */}
      {tab === 'pending' && (
        <div className="bg-surface-card border border-surface-border rounded-2xl shadow-card overflow-hidden">
          {pending.length === 0 ? (
            <div className="text-center py-16 text-text-muted">
              <Users className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p className="font-medium">Sin préstamos pendientes</p>
              <p className="text-sm mt-1">Haz clic en "Sincronizar" para actualizar desde Google Sheets</p>
              <button onClick={loadPending} disabled={loading}
                className="mt-4 flex items-center gap-2 mx-auto px-4 py-2 bg-lime-500 hover:bg-lime-600 shadow-sm text-white text-sm rounded-xl">
                <RefreshCw className={clsx('w-4 h-4', loading && 'animate-spin')} />
                Sincronizar ahora
              </button>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-border">
                  <th className="px-5 py-3 w-10">
                    <input type="checkbox"
                      checked={selected.size === pending.length && pending.length > 0}
                      onChange={toggleSelectAll}
                      className="rounded" />
                  </th>
                  <th className="text-left text-text-muted font-medium px-5 py-3">Nombre</th>
                  <th className="text-left text-text-muted font-medium px-5 py-3 hidden md:table-cell">ID Préstamo</th>
                  <th className="text-left text-text-muted font-medium px-5 py-3 hidden lg:table-cell">Teléfono</th>
                  <th className="text-right text-text-muted font-medium px-5 py-3">Monto</th>
                  <th className="text-right text-text-muted font-medium px-5 py-3 hidden md:table-cell">Plazo</th>
                </tr>
              </thead>
              <tbody>
                {pending.map(loan => (
                  <tr key={loan.loan_id}
                    className={clsx('border-b border-surface-border last:border-0 hover:bg-surface-hover cursor-pointer',
                      selected.has(loan.loan_id) && 'bg-lime-50/40')}
                    onClick={() => toggleSelect(loan.loan_id)}>
                    <td className="px-5 py-3">
                      <input type="checkbox" checked={selected.has(loan.loan_id)} readOnly className="rounded" />
                    </td>
                    <td className="px-5 py-3">
                      <div className="flex items-center gap-2">
                        <div className="w-8 h-8 bg-lime-50 text-lime-700 rounded-full flex items-center justify-center text-xs font-bold flex-shrink-0">
                          {loan.nombre[0]?.toUpperCase()}
                        </div>
                        <p className="font-medium text-text-primary">{loan.nombre}</p>
                      </div>
                    </td>
                    <td className="px-5 py-3 text-text-secondary hidden md:table-cell">{loan.loan_id}</td>
                    <td className="px-5 py-3 text-text-secondary hidden lg:table-cell">{loan.whatsapp}</td>
                    <td className="px-5 py-3 text-right font-medium text-text-primary">
                      {loan.cantidad}
                    </td>
                    <td className="px-5 py-3 text-right text-text-secondary hidden md:table-cell">
                      {loan.plazo} pagos
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB: HISTORIAL */}
      {tab === 'log' && (
        <div className="bg-surface-card border border-surface-border rounded-2xl shadow-card overflow-hidden">
          {/* Stats bar */}
          {stats && (
            <div className="grid grid-cols-4 divide-x divide-surface-border border-b border-surface-border">
              {[
                { label: 'Total enviados', value: stats.sent,   color: 'text-lime-700'       },
                { label: 'Errores',        value: stats.errors, color: 'text-red-600'         },
                { label: 'Hoy',            value: stats.today,  color: 'text-blue-600'        },
                { label: 'Registros',      value: stats.total,  color: 'text-text-secondary'  },
              ].map(s => (
                <div key={s.label} className="px-5 py-3 text-center">
                  <p className={clsx('text-xl font-bold', s.color)}>{s.value}</p>
                  <p className="text-text-muted text-xs">{s.label}</p>
                </div>
              ))}
            </div>
          )}

          {log.length === 0 ? (
            <div className="text-center py-16 text-text-muted">
              <Clock className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p>Sin historial de envíos</p>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-border">
                  <th className="text-left text-text-muted font-medium px-5 py-3">Titular</th>
                  <th className="text-left text-text-muted font-medium px-5 py-3 hidden md:table-cell">ID Préstamo</th>
                  <th className="text-left text-text-muted font-medium px-5 py-3 hidden lg:table-cell">Teléfono</th>
                  <th className="text-center text-text-muted font-medium px-5 py-3">Estado</th>
                  <th className="text-right text-text-muted font-medium px-5 py-3">Fecha</th>
                </tr>
              </thead>
              <tbody>
                {log.map(entry => (
                  <tr key={entry.id} className="border-b border-surface-border last:border-0 hover:bg-surface-hover">
                    <td className="px-5 py-3">
                      <p className="font-medium text-text-primary">{entry.nombre}</p>
                    </td>
                    <td className="px-5 py-3 text-text-secondary hidden md:table-cell">{entry.loan_id}</td>
                    <td className="px-5 py-3 text-text-secondary hidden lg:table-cell">{entry.telefono}</td>
                    <td className="px-5 py-3 text-center">
                      {entry.status === 'sent'
                        ? <span className="inline-flex items-center gap-1 text-xs bg-lime-50 text-lime-700 border border-lime-200 px-2 py-1 rounded-full">
                            <CheckCircle className="w-3 h-3" /> Enviado
                          </span>
                        : <span className="inline-flex items-center gap-1 text-xs bg-red-50 text-red-600 border border-red-200 px-2 py-1 rounded-full"
                            title={entry.error_message || ''}>
                            <XCircle className="w-3 h-3" /> Error
                          </span>}
                    </td>
                    <td className="px-5 py-3 text-right text-text-muted text-xs">
                      {new Date(entry.sent_at.replace(' ', 'T') + 'Z').toLocaleString('es-MX', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', timeZone:'America/Hermosillo' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
      {/* TAB: PLANTILLA */}
      {tab === 'template' && (
        <div className="space-y-5">
          {/* Barra de acciones */}
          <div className="flex items-center justify-between">
            <p className="text-sm text-text-muted">
              Edita el mensaje que se enviará por WhatsApp al autorizar un préstamo.
            </p>
            <div className="flex gap-2">
              {template !== templateOriginal && (
                <button onClick={() => { setTemplate(templateOriginal); setTemplateStatus(null); }}
                  className="px-4 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors">
                  Descartar
                </button>
              )}
              <button onClick={handleSaveTemplate}
                disabled={templateSaving || template === templateOriginal}
                className="flex items-center gap-2 px-4 py-2 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium rounded-xl transition-colors">
                {templateSaving
                  ? <><RefreshCw className="w-4 h-4 animate-spin" /> Guardando...</>
                  : <><Save className="w-4 h-4" /> Guardar plantilla</>}
              </button>
            </div>
          </div>

          {/* Alerta de estado */}
          {templateStatus && (
            <div className={clsx('flex items-start gap-3 rounded-xl p-4 border',
              templateStatus.ok
                ? 'bg-lime-50 border-lime-200 text-lime-700'
                : 'bg-red-50 border-red-200 text-red-700')}>
              {templateStatus.ok
                ? <CheckCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
                : <XCircle    className="w-5 h-5 flex-shrink-0 mt-0.5" />}
              <p className="text-sm">{templateStatus.msg}</p>
            </div>
          )}

          {/* Referencia de variables */}
          <div className="bg-blue-50 border border-blue-200 rounded-xl p-4">
            <p className="text-sm font-medium text-blue-700 mb-2">Variables disponibles</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
              {[
                ['{NOMBRE}',  'Nombre del titular'],
                ['{monto}',   'Monto autorizado'],
                ['{total}',   'Total a pagar'],
                ['{pagos}',   'Número de pagos (plazo)'],
                ['{ID}',      'ID del préstamo'],
                ['{Fondo}',   'Fondo / tipo de préstamo'],
                ['{tabla}',   'Tabla de amortización'],
              ].map(([variable, desc]) => (
                <div key={variable} className="flex items-start gap-2">
                  <code className="text-xs bg-blue-100 text-blue-800 px-1.5 py-0.5 rounded font-mono whitespace-nowrap">{variable}</code>
                  <span className="text-xs text-blue-600">{desc}</span>
                </div>
              ))}
            </div>
          </div>

          {/* Editor */}
          <div className="bg-surface-card border border-surface-border rounded-2xl overflow-hidden">
            <div className="flex items-center justify-between px-5 py-3 border-b border-surface-border bg-surface">
              <span className="text-sm font-medium text-text-secondary">Mensaje plantilla (WhatsApp)</span>
              {template !== templateOriginal && (
                <span className="text-xs text-amber-600 flex items-center gap-1">
                  <span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block" />
                  Cambios sin guardar
                </span>
              )}
            </div>
            {templateLoading ? (
              <div className="flex items-center justify-center py-16">
                <RefreshCw className="w-5 h-5 text-text-muted animate-spin" />
              </div>
            ) : (
              <textarea
                value={template}
                onChange={e => { setTemplate(e.target.value); setTemplateStatus(null); }}
                rows={18}
                className="w-full px-5 py-4 text-sm text-text-primary bg-transparent resize-none focus:outline-none font-mono leading-relaxed"
                placeholder="Escribe aquí la plantilla del mensaje..."
              />
            )}
          </div>
        </div>
      )}
    </div>
  );
}
