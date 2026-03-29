// src/pages/Birthdays.jsx
import React, { useState, useEffect, useRef } from 'react';
import API from '../lib/api';
import { useAuth } from '../store/AuthContext';
import {
  RefreshCw, Send, Clock, Users, Gift, CheckCircle,
  XCircle, Image, Film, FileText, X, Upload, Calendar,
  AlertTriangle, ChevronRight
} from 'lucide-react';
import clsx from 'clsx';

const API_BASE = process.env.REACT_APP_API_URL || 'http://localhost:3001/api';
const MONTHS   = ['Enero','Febrero','Marzo','Abril','Mayo','Junio','Julio','Agosto','Septiembre','Octubre','Noviembre','Diciembre'];

function MediaIcon({ type, className }) {
  if (type === 'image')    return <Image    className={className} />;
  if (type === 'video')    return <Film     className={className} />;
  if (type === 'document') return <FileText className={className} />;
  return null;
}

// ─── Sección Plantilla ────────────────────────────────────────────────────────
function TemplateSection({ template, onSaved, isAdmin }) {
  const [form, setForm]     = useState(null);
  const [file, setFile]     = useState(null);
  const [preview, setPreview] = useState(null);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved]   = useState(false);
  const [error, setError]   = useState('');
  const fileRef             = useRef();

  useEffect(() => {
    if (template) setForm({
      name:          template.name          || 'Plantilla principal',
      message:       template.message       || '',
      send_hour:     template.send_hour     ?? 9,
      send_minute:   template.send_minute   ?? 0,
      media_caption: template.media_caption || '',
    });
  }, [template]);

  if (!form) return <div className="text-text-muted text-sm">Cargando plantilla...</div>;

  function handleFile(e) {
    const f = e.target.files[0];
    if (!f) return;
    setFile(f);
    if (f.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = ev => setPreview(ev.target.result);
      reader.readAsDataURL(f);
    } else setPreview(null);
    if (!form.media_caption) setForm(p => ({ ...p, media_caption: f.name }));
  }

  function clearFile() { setFile(null); setPreview(null); if (fileRef.current) fileRef.current.value = ''; }

  async function handleSave(e) {
    e.preventDefault();
    if (!form.message.trim()) return setError('El mensaje es requerido');
    setSaving(true); setError('');
    try {
      const fd = new FormData();
      Object.entries(form).forEach(([k, v]) => fd.append(k, v));
      if (file) fd.append('media', file);
      await API.put('/birthdays/template', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setSaved(true); setTimeout(() => setSaved(false), 3000);
      onSaved();
    } catch(err) { setError(err.response?.data?.error || 'Error al guardar'); }
    finally { setSaving(false); }
  }

  async function removeMedia() {
    await API.delete('/birthdays/template/media');
    onSaved();
  }

  const HOURS   = Array.from({ length: 24 }, (_, i) => i);
  const MINUTES = [0, 15, 30, 45];

  const VARIABLES = ['{nombre}', '{cargo}', '{ciudad}'];

  return (
    <form onSubmit={handleSave} className="space-y-5">
      {/* Vista previa del mensaje */}
      <div className="bg-surface border border-surface-border rounded-2xl p-4">
        <p className="text-text-muted text-xs mb-2 font-medium">Vista previa del mensaje</p>
        <div className="bg-lime-50 border border-lime-200 rounded-xl p-3 text-sm text-text-primary whitespace-pre-wrap leading-relaxed">
          {form.message
            .replace(/\{nombre\}/gi,  'Juan Pérez')
            .replace(/\{cargo\}/gi,   'Gerente')
            .replace(/\{ciudad\}/gi,  'Monterrey')
            || <span className="text-text-muted italic">Escribe tu mensaje abajo...</span>}
        </div>
      </div>

      {/* Mensaje */}
      <div>
        <div className="flex items-center justify-between mb-2">
          <label className="text-sm font-medium text-text-secondary">Mensaje</label>
          <div className="flex gap-1">
            {VARIABLES.map(v => (
              <button key={v} type="button"
                onClick={() => setForm(p => ({ ...p, message: p.message + v }))}
                className="text-xs px-2 py-1 bg-blue-50 text-blue-600 border border-blue-200 rounded-lg hover:bg-blue-100 transition-colors">
                {v}
              </button>
            ))}
          </div>
        </div>
        <textarea
          value={form.message}
          onChange={e => setForm(p => ({ ...p, message: e.target.value }))}
          rows={5}
          placeholder="🎉 *¡Feliz cumpleaños {nombre}!*&#10;&#10;Te deseamos un excelente día..."
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-3 text-sm text-text-primary placeholder-text-muted resize-none focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100"
        />
        <p className="text-text-muted text-xs mt-1">Usa los botones para insertar variables. Puedes usar *texto* para negrita en WhatsApp.</p>
      </div>

      {/* Hora de envío */}
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">
          <Clock className="w-3.5 h-3.5 inline mr-1" />
          Hora de envío automático
        </label>
        <div className="flex items-center gap-3">
          <select value={form.send_hour} onChange={e => setForm(p => ({ ...p, send_hour: parseInt(e.target.value) }))}
            className="bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100">
            {HOURS.map(h => <option key={h} value={h}>{String(h).padStart(2,'0')}:00</option>)}
          </select>
          <span className="text-text-muted">:</span>
          <select value={form.send_minute} onChange={e => setForm(p => ({ ...p, send_minute: parseInt(e.target.value) }))}
            className="bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100">
            {MINUTES.map(m => <option key={m} value={m}>{String(m).padStart(2,'0')}</option>)}
          </select>
          <span className="text-text-muted text-sm">hora México</span>
        </div>
      </div>

      {/* Archivo adjunto */}
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">
          Imagen o video adjunto (opcional)
        </label>

        {/* Media actual */}
        {template?.media_url && !file && (
          <div className="flex items-center gap-3 bg-surface border border-surface-border rounded-xl p-3 mb-3">
            {template.media_type === 'image' ? (
              <img src={`${API_BASE}/uploads/${template.media_url.split('/').pop()}`}
                alt="preview" className="w-14 h-14 rounded-lg object-cover" />
            ) : (
              <div className="w-12 h-12 bg-blue-50 rounded-lg flex items-center justify-center">
                <MediaIcon type={template.media_type} className="w-6 h-6 text-blue-600" />
              </div>
            )}
            <div className="flex-1">
              <p className="text-text-primary text-sm font-medium">{template.media_caption || 'Archivo adjunto'}</p>
              <p className="text-text-muted text-xs capitalize">{template.media_type} actual</p>
            </div>
            {isAdmin && (
              <button type="button" onClick={removeMedia}
                className="text-text-muted hover:text-red-600 transition-colors" title="Quitar archivo">
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}

        {/* Preview nuevo archivo */}
        {file && (
          <div className="mb-3">
            {preview
              ? <div className="relative inline-block">
                  <img src={preview} alt="preview" className="max-h-32 rounded-xl border border-surface-border" />
                  <button type="button" onClick={clearFile} className="absolute top-1 right-1 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center">
                    <X className="w-3 h-3 text-white" />
                  </button>
                </div>
              : <div className="flex items-center gap-3 bg-surface border border-surface-border rounded-xl p-3">
                  <MediaIcon type={file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'document'}
                    className="w-5 h-5 text-blue-600" />
                  <div className="flex-1 min-w-0">
                    <p className="text-text-primary text-sm truncate">{file.name}</p>
                    <p className="text-text-muted text-xs">{(file.size/1024/1024).toFixed(2)} MB</p>
                  </div>
                  <button type="button" onClick={clearFile} className="text-text-muted hover:text-red-600"><X className="w-4 h-4" /></button>
                </div>
            }
          </div>
        )}

        {!file && !template?.media_url && (
          <button type="button" onClick={() => fileRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 border-2 border-dashed border-surface-border hover:border-lime-400 rounded-xl py-4 text-text-muted hover:text-lime-700 transition-colors">
            <Upload className="w-5 h-5" />
            <span className="text-sm">Subir imagen o video</span>
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*,video/mp4" onChange={handleFile} className="hidden" />

        {(file || template?.media_url) && (
          <input type="text" value={form.media_caption}
            onChange={e => setForm(p => ({ ...p, media_caption: e.target.value }))}
            placeholder="Descripción del archivo"
            className="mt-2 w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
        )}
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">{error}</div>}

      {saved && <div className="bg-lime-50 border border-lime-200 rounded-xl p-3 text-sm text-lime-700 flex items-center gap-2">
        <CheckCircle className="w-4 h-4" /> Plantilla guardada y cron actualizado
      </div>}

      {isAdmin && (
        <button type="submit" disabled={saving}
          className="w-full py-3 bg-lime-500 hover:bg-lime-600 shadow-sm disabled:opacity-50 text-white rounded-xl text-sm font-medium transition-colors flex items-center justify-center gap-2">
          {saving ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Guardando...</> : 'Guardar plantilla'}
        </button>
      )}
    </form>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────
export default function Birthdays() {
  const { user }      = useAuth();
  const isAdmin       = user?.role === 'admin';
  const [tab, setTab] = useState('template');
  const [template, setTemplate]     = useState(null);
  const [contacts, setContacts]     = useState([]);
  const [thisMonth, setThisMonth]   = useState([]);
  const [log, setLog]               = useState([]);
  const [syncing, setSyncing]       = useState(false);
  const [testing, setTesting]       = useState(false);
  const [sending, setSending]       = useState(false);
  const [testResult, setTestResult] = useState(null);
  const today = new Date();

  async function load() {
    const [tplRes, contactsRes, monthRes, logRes] = await Promise.all([
      API.get('/birthdays/template'),
      API.get('/birthdays/contacts'),
      API.get('/birthdays/this-month'),
      API.get('/birthdays/log'),
    ]);
    setTemplate(tplRes.data);
    setContacts(contactsRes.data);
    setThisMonth(monthRes.data);
    setLog(logRes.data);
  }

  useEffect(() => { load(); }, []);

  async function handleSync() {
    setSyncing(true);
    try { await API.post('/birthdays/sync'); await load(); }
    finally { setSyncing(false); }
  }

  async function handleTest() {
    setTesting(true); setTestResult(null);
    try {
      const { data } = await API.post('/birthdays/test');
      setTestResult({ ok: true, ...data });
    } catch(err) {
      setTestResult({ ok: false, error: err.response?.data?.error || 'Error' });
    } finally { setTesting(false); }
  }

  async function handleSendToday() {
    setSending(true); setTestResult(null);
    try {
      const { data } = await API.post('/birthdays/send-today');
      setTestResult({ ok: true, ...data, today: true });
      await load();
    } catch(err) {
      setTestResult({ ok: false, error: err.response?.data?.error || 'Error' });
    } finally { setSending(false); }
  }

  const todayBirthdays = thisMonth.filter(c => c.day === today.getDate());

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-text-primary">Cumpleaños</h1>
          <p className="text-text-muted text-sm mt-0.5">
            {contacts.length} contactos · {thisMonth.length} cumpleaños este mes
            {template && ` · Envío a las ${String(template.send_hour).padStart(2,'0')}:${String(template.send_minute).padStart(2,'0')}`}
          </p>
        </div>
        <div className="flex gap-2">
          {isAdmin && (
            <>
              <button onClick={handleSync} disabled={syncing}
                className="flex items-center gap-2 px-3 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors">
                <RefreshCw className={clsx('w-4 h-4', syncing && 'animate-spin')} />
                Sync Sheets
              </button>
              <button onClick={handleTest} disabled={testing}
                className="flex items-center gap-2 px-3 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors">
                <Send className={clsx('w-4 h-4', testing && 'animate-pulse')} />
                Prueba
              </button>
              <button onClick={handleSendToday} disabled={sending}
                className="flex items-center gap-2 px-4 py-2 bg-lime-500 hover:bg-lime-600 shadow-sm disabled:opacity-50 text-white text-sm font-medium rounded-xl transition-colors">
                <Gift className="w-4 h-4" />
                Enviar hoy
              </button>
            </>
          )}
        </div>
      </div>

      {/* Resultado de prueba/envío */}
      {testResult && (
        <div className={clsx('rounded-2xl border p-4 mb-6 flex items-start gap-3',
          testResult.ok ? 'bg-lime-50 border-lime-200' : 'bg-red-50 border-red-200')}>
          {testResult.ok
            ? <CheckCircle className="w-5 h-5 text-lime-700 flex-shrink-0 mt-0.5" />
            : <XCircle    className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />}
          <div>
            <p className={clsx('font-medium text-sm', testResult.ok ? 'text-lime-700' : 'text-red-600')}>
              {testResult.ok
                ? testResult.today
                  ? `✅ Enviados ${testResult.sent} de ${testResult.total} mensajes de hoy`
                  : `✅ Prueba enviada (${testResult.sent} mensaje${testResult.sent !== 1 ? 's' : ''})`
                : `❌ ${testResult.error}`}
            </p>
            {testResult.ok && testResult.errors > 0 && (
              <p className="text-text-secondary text-xs mt-1">{testResult.errors} error(es) al enviar</p>
            )}
          </div>
        </div>
      )}

      {/* Cumpleaños de hoy */}
      {todayBirthdays.length > 0 && (
        <div className="bg-yellow-50 border border-yellow-200 rounded-2xl p-4 mb-6">
          <div className="flex items-center gap-2 mb-3">
            <Gift className="w-5 h-5 text-yellow-700" />
            <p className="font-semibold text-yellow-700">🎂 Cumpleaños de hoy ({todayBirthdays.length})</p>
          </div>
          <div className="flex flex-wrap gap-2">
            {todayBirthdays.map(c => (
              <div key={c.id} className="flex items-center gap-2 bg-yellow-50 border border-yellow-200 rounded-xl px-3 py-2">
                <div className="w-7 h-7 bg-yellow-100 rounded-full flex items-center justify-center text-yellow-700 font-bold text-xs">
                  {c.name[0]}
                </div>
                <div>
                  <p className="text-text-primary text-sm font-medium">{c.name}</p>
                  <p className="text-text-muted text-xs">{c.position || c.city || c.phone}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {/* Tabs */}
      <div className="flex gap-1 mb-6 bg-surface-card border border-surface-border rounded-xl p-1">
        {[
          { key: 'template', label: 'Plantilla', icon: Send },
          { key: 'contacts', label: `Contactos (${contacts.length})`, icon: Users },
          { key: 'calendar', label: `Este mes (${thisMonth.length})`, icon: Calendar },
          { key: 'log',      label: 'Historial',  icon: Clock },
        ].map(({ key, label, icon: Icon }) => (
          <button key={key} onClick={() => setTab(key)}
            className={clsx('flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-xs font-medium transition-colors',
              tab === key ? 'bg-lime-50 text-lime-700 border border-lime-200' : 'text-text-secondary hover:text-text-primary')}>
            <Icon className="w-3.5 h-3.5" />
            {label}
          </button>
        ))}
      </div>

      {/* TAB: PLANTILLA */}
      {tab === 'template' && (
        <div className="bg-surface-card border border-surface-border rounded-2xl shadow-card p-6">
          <TemplateSection template={template} onSaved={load} isAdmin={isAdmin} />
        </div>
      )}

      {/* TAB: CONTACTOS */}
      {tab === 'contacts' && (
        <div className="bg-surface-card border border-surface-border rounded-2xl shadow-card overflow-hidden">
          {contacts.length === 0 ? (
            <div className="text-center py-16 text-text-muted">
              <Users className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p className="font-medium">Sin contactos</p>
              <p className="text-sm mt-1">Sincroniza desde Google Sheets</p>
              <button onClick={handleSync} disabled={syncing}
                className="mt-4 flex items-center gap-2 mx-auto px-4 py-2 bg-lime-500 hover:bg-lime-600 shadow-sm text-white text-sm rounded-xl">
                <RefreshCw className={clsx('w-4 h-4', syncing && 'animate-spin')} />
                Sincronizar ahora
              </button>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-border">
                  <th className="text-left text-text-muted font-medium px-5 py-3">Nombre</th>
                  <th className="text-left text-text-muted font-medium px-5 py-3 hidden md:table-cell">Teléfono</th>
                  <th className="text-left text-text-muted font-medium px-5 py-3 hidden md:table-cell">Ciudad</th>
                  <th className="text-left text-text-muted font-medium px-5 py-3 hidden lg:table-cell">Cargo</th>
                  <th className="text-center text-text-muted font-medium px-5 py-3">Cumpleaños</th>
                </tr>
              </thead>
              <tbody>
                {contacts.map(c => {
                  const isToday = c.day === today.getDate() && thisMonth.find(t => t.id === c.id);
                  return (
                    <tr key={c.id} className={clsx('border-b border-surface-border last:border-0 hover:bg-surface-hover',
                      isToday && 'bg-yellow-50/50')}>
                      <td className="px-5 py-3">
                        <div className="flex items-center gap-2">
                          <div className={clsx('w-8 h-8 rounded-full flex items-center justify-center text-xs font-bold',
                            isToday ? 'bg-yellow-100 text-yellow-700' : 'bg-purple-50 text-purple-700')}>
                            {c.name[0]?.toUpperCase()}
                          </div>
                          <div>
                            <p className="font-medium text-text-primary">{c.name}</p>
                            {isToday && <p className="text-yellow-700 text-xs">🎂 Hoy</p>}
                          </div>
                        </div>
                      </td>
                      <td className="px-5 py-3 text-text-secondary hidden md:table-cell">{c.phone}</td>
                      <td className="px-5 py-3 text-text-secondary hidden md:table-cell">{c.city || '—'}</td>
                      <td className="px-5 py-3 text-text-secondary hidden lg:table-cell">{c.position || '—'}</td>
                      <td className="px-5 py-3 text-center">
                        <span className="text-text-primary font-medium">{c.birthday}</span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          )}
        </div>
      )}

      {/* TAB: CALENDARIO DEL MES */}
      {tab === 'calendar' && (
        <div className="bg-surface-card border border-surface-border rounded-2xl shadow-card p-5">
          <h3 className="font-semibold text-text-primary mb-4">
            🗓️ {MONTHS[today.getMonth()]} {today.getFullYear()}
          </h3>
          {thisMonth.length === 0 ? (
            <p className="text-text-muted text-sm text-center py-8">Sin cumpleaños este mes</p>
          ) : (
            <div className="space-y-2">
              {thisMonth.map(c => {
                const isToday = c.day === today.getDate();
                const isPast  = c.day < today.getDate();
                return (
                  <div key={c.id} className={clsx('flex items-center gap-4 p-3 rounded-xl border transition-colors',
                    isToday ? 'bg-yellow-50 border-yellow-200' :
                    isPast  ? 'bg-surface border-surface-border opacity-60' :
                              'bg-surface border-surface-border')}>
                    <div className={clsx('w-10 h-10 rounded-xl flex items-center justify-center font-bold text-sm flex-shrink-0',
                      isToday ? 'bg-yellow-100 text-yellow-700' :
                      isPast  ? 'bg-surface-card text-text-muted' :
                                'bg-purple-50 text-purple-700')}>
                      {c.day}
                    </div>
                    <div className="flex-1 min-w-0">
                      <p className="font-medium text-text-primary text-sm">{c.name}</p>
                      <p className="text-text-muted text-xs">
                        {[c.position, c.city].filter(Boolean).join(' · ') || c.phone}
                      </p>
                    </div>
                    {isToday  && <span className="text-xs bg-yellow-100 text-yellow-700 px-2 py-1 rounded-full">Hoy 🎂</span>}
                    {!isToday && !isPast && (
                      <span className="text-xs text-text-muted">en {c.day - today.getDate()} días</span>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* TAB: HISTORIAL */}
      {tab === 'log' && (
        <div className="bg-surface-card border border-surface-border rounded-2xl shadow-card overflow-hidden">
          {log.length === 0 ? (
            <div className="text-center py-16 text-text-muted">
              <Clock className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p>Sin historial de envíos</p>
            </div>
          ) : (
            <table className="w-full text-sm">
              <thead>
                <tr className="border-b border-surface-border">
                  <th className="text-left text-text-muted font-medium px-5 py-3">Contacto</th>
                  <th className="text-left text-text-muted font-medium px-5 py-3 hidden md:table-cell">Ciudad / Cargo</th>
                  <th className="text-center text-text-muted font-medium px-5 py-3">Estado</th>
                  <th className="text-right text-text-muted font-medium px-5 py-3">Fecha</th>
                </tr>
              </thead>
              <tbody>
                {log.map(entry => (
                  <tr key={entry.id} className="border-b border-surface-border last:border-0 hover:bg-surface-hover">
                    <td className="px-5 py-3">
                      <p className="font-medium text-text-primary">{entry.contact_name}</p>
                      <p className="text-text-muted text-xs">{entry.phone}</p>
                    </td>
                    <td className="px-5 py-3 text-text-secondary text-xs hidden md:table-cell">
                      {[entry.position, entry.city].filter(Boolean).join(' · ') || '—'}
                    </td>
                    <td className="px-5 py-3 text-center">
                      {entry.status === 'sent'
                        ? <span className="inline-flex items-center gap-1 text-xs bg-lime-50 text-lime-700 border border-lime-200 px-2 py-1 rounded-full">
                            <CheckCircle className="w-3 h-3" /> Enviado
                          </span>
                        : <span className="inline-flex items-center gap-1 text-xs bg-red-50 text-red-600 border border-red-200 px-2 py-1 rounded-full">
                            <XCircle className="w-3 h-3" /> Error
                          </span>}
                    </td>
                    <td className="px-5 py-3 text-right text-text-muted text-xs">
                      {new Date(entry.sent_at + 'Z').toLocaleString('es-MX', { day:'2-digit', month:'short', hour:'2-digit', minute:'2-digit', timeZone:'America/Hermosillo' })}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      )}
    </div>
  );
}
