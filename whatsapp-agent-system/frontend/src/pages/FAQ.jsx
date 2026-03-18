// src/pages/FAQ.jsx
import React, { useState, useEffect, useRef } from 'react';
import API from '../lib/api';
import {
  Plus, Edit2, Trash2, RefreshCw, Upload, BookOpen,
  Search, XCircle, Tag, Image, FileText, Film, X, Paperclip,
  FileUp, CheckCircle, AlertCircle
} from 'lucide-react';
import clsx from 'clsx';
import { useAuth } from '../store/AuthContext';

const API_BASE = process.env.REACT_APP_API_URL || 'http://localhost:3001/api';

function Modal({ title, onClose, children, wide }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className={clsx(
        "bg-surface-card border border-surface-border rounded-2xl shadow-2xl animate-fade-in max-h-[90vh] overflow-y-auto w-full",
        wide ? "max-w-2xl" : "max-w-lg"
      )}>
        <div className="flex items-center justify-between p-5 border-b border-surface-border sticky top-0 bg-surface-card">
          <h3 className="font-semibold text-text-primary">{title}</h3>
          <button onClick={onClose} className="text-text-muted hover:text-text-primary"><XCircle className="w-5 h-5" /></button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

function MediaIcon({ type, className }) {
  if (type === 'image')    return <Image    className={className} />;
  if (type === 'video')    return <Film     className={className} />;
  if (type === 'document') return <FileText className={className} />;
  return <Paperclip className={className} />;
}

// ─── Formulario de Área ───────────────────────────────────────────────────────
function DeptForm({ initial, onSave, onClose }) {
  const [form, setForm] = useState({
    name:        initial?.name        || '',
    description: initial?.description || '',
    color:       initial?.color       || '#3b82f6',
  });
  const [error, setError]     = useState('');
  const [loading, setLoading] = useState(false);
  const COLORS = ['#22c55e','#3b82f6','#f59e0b','#a855f7','#ef4444','#06b6d4','#f97316','#ec4899'];

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim()) return setError('El nombre es requerido');
    setLoading(true);
    try {
      if (initial) await API.put(`/departments/${initial.id}`, form);
      else         await API.post('/departments', form);
      onSave();
    } catch(err) {
      setError(err.response?.data?.error || 'Error al guardar');
    } finally { setLoading(false); }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Nombre del área</label>
        <input type="text" value={form.name} onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
          placeholder="Ej: Ventas, Soporte, Facturación..."
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Descripción (opcional)</label>
        <input type="text" value={form.description} onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
          placeholder="Qué tipo de consultas atiende esta área"
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Color identificador</label>
        <div className="flex gap-2 flex-wrap">
          {COLORS.map(c => (
            <button key={c} type="button" onClick={() => setForm(f => ({ ...f, color: c }))}
              className={clsx('w-8 h-8 rounded-full border-2 transition-transform hover:scale-110',
                form.color === c ? 'border-white scale-110 shadow-md' : 'border-transparent')}
              style={{ background: c }} />
          ))}
        </div>
      </div>
      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">{error}</div>}
      <div className="flex gap-3 pt-2">
        <button type="button" onClick={onClose}
          className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary">Cancelar</button>
        <button type="submit" disabled={loading}
          className="flex-1 py-2.5 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white rounded-xl text-sm font-medium">
          {loading ? 'Guardando...' : (initial ? 'Guardar cambios' : 'Crear área')}
        </button>
      </div>
    </form>
  );
}

// ─── Formulario de FAQ individual ─────────────────────────────────────────────
function FAQForm({ initial, topics, departments, onSave, onClose }) {
  const [form, setForm] = useState({
    topic:         initial?.topic         || '',
    question:      initial?.question      || '',
    answer:        initial?.answer        || '',
    department_id: initial?.department_id || '',
    media_caption: initial?.media_caption || '',
  });
  const [newTopic, setNewTopic]   = useState('');
  const [file, setFile]           = useState(null);
  const [preview, setPreview]     = useState(null);
  const [keepMedia, setKeepMedia] = useState(!!initial?.media_url);
  const [error, setError]         = useState('');
  const [loading, setLoading]     = useState(false);
  const fileRef                   = useRef();

  const effectiveTopic = form.topic === '__new__' ? newTopic : form.topic;
  const selectedDept   = departments.find(d => String(d.id) === String(form.department_id));

  function handleFileChange(e) {
    const f = e.target.files[0];
    if (!f) return;
    setFile(f);
    if (f.type.startsWith('image/')) {
      const reader = new FileReader();
      reader.onload = ev => setPreview(ev.target.result);
      reader.readAsDataURL(f);
    } else { setPreview(null); }
    if (!form.media_caption) setForm(f2 => ({ ...f2, media_caption: f.name }));
  }

  function clearFile() {
    setFile(null); setPreview(null); setKeepMedia(false);
    if (fileRef.current) fileRef.current.value = '';
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!effectiveTopic.trim() || !form.question.trim() || !form.answer.trim())
      return setError('Tema, pregunta y respuesta son requeridos');
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append('topic',         effectiveTopic.trim());
      fd.append('question',      form.question.trim());
      fd.append('answer',        form.answer.trim());
      fd.append('department_id', form.department_id || '');
      fd.append('media_caption', form.media_caption || '');
      if (file) fd.append('media', file);
      if (initial?.media_url && !keepMedia && !file) fd.append('remove_media', '1');
      if (initial) await API.put(`/faq/${initial.id}`, fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      else         await API.post('/faq', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      onSave();
    } catch(err) {
      setError(err.response?.data?.error || 'Error al guardar');
    } finally { setLoading(false); }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Área responsable</label>
        <select value={form.department_id} onChange={e => setForm(f => ({ ...f, department_id: e.target.value }))}
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100">
          <option value="">Sin área (pregunta general)</option>
          {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
        {selectedDept && (
          <p className="text-xs text-text-muted mt-1.5 flex items-center gap-1">
            <span className="w-2 h-2 rounded-full" style={{ background: selectedDept.color }} />
            Irá a la cola de <strong style={{ color: selectedDept.color }}>{selectedDept.name}</strong> cuando escale
          </p>
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Tema</label>
        <select value={form.topic} onChange={e => setForm(f => ({ ...f, topic: e.target.value }))}
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100">
          <option value="">Selecciona un tema...</option>
          {topics.map(t => <option key={t} value={t}>{t}</option>)}
          <option value="__new__">+ Nuevo tema</option>
        </select>
        {form.topic === '__new__' && (
          <input type="text" value={newTopic} onChange={e => setNewTopic(e.target.value)}
            placeholder="Nombre del nuevo tema"
            className="mt-2 w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
        )}
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Pregunta</label>
        <input type="text" value={form.question} onChange={e => setForm(f => ({ ...f, question: e.target.value }))}
          placeholder="¿Cómo puedo pagar?"
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Respuesta del bot</label>
        <textarea value={form.answer} onChange={e => setForm(f => ({ ...f, answer: e.target.value }))}
          placeholder="Puedes pagar con transferencia o efectivo..." rows={3}
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted resize-none focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Archivo adjunto (opcional)</label>
        {initial?.media_url && keepMedia && !file && (
          <div className="flex items-center gap-3 bg-surface border border-surface-border rounded-xl p-3 mb-3">
            <MediaIcon type={initial.media_type} className="w-5 h-5 text-blue-600 flex-shrink-0" />
            <div className="flex-1 min-w-0">
              <p className="text-text-primary text-sm truncate">{initial.media_caption || 'Archivo adjunto'}</p>
              <p className="text-text-muted text-xs capitalize">{initial.media_type} actual</p>
            </div>
            <button type="button" onClick={clearFile} className="text-text-muted hover:text-red-600 transition-colors"><X className="w-4 h-4" /></button>
          </div>
        )}
        {file && (
          <div className="mb-3">
            {preview ? (
              <div className="relative inline-block">
                <img src={preview} alt="preview" className="max-h-32 rounded-xl border border-surface-border" />
                <button type="button" onClick={clearFile} className="absolute top-1 right-1 w-5 h-5 bg-red-500 rounded-full flex items-center justify-center">
                  <X className="w-3 h-3 text-white" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-3 bg-surface border border-surface-border rounded-xl p-3">
                <MediaIcon type={file.type.startsWith('image/') ? 'image' : file.type.startsWith('video/') ? 'video' : 'document'} className="w-5 h-5 text-blue-600" />
                <div className="flex-1 min-w-0">
                  <p className="text-text-primary text-sm truncate">{file.name}</p>
                  <p className="text-text-muted text-xs">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
                </div>
                <button type="button" onClick={clearFile} className="text-text-muted hover:text-red-600"><X className="w-4 h-4" /></button>
              </div>
            )}
          </div>
        )}
        {!file && !(initial?.media_url && keepMedia) && (
          <button type="button" onClick={() => fileRef.current?.click()}
            className="w-full flex items-center justify-center gap-2 border-2 border-dashed border-surface-border hover:border-lime-400 rounded-xl py-4 text-text-muted hover:text-lime-700 transition-colors">
            <Upload className="w-5 h-5" /><span className="text-sm">Subir imagen, video o PDF</span>
          </button>
        )}
        <input ref={fileRef} type="file" accept="image/*,video/mp4,.pdf" onChange={handleFileChange} className="hidden" />
        {(file || (initial?.media_url && keepMedia)) && (
          <input type="text" value={form.media_caption} onChange={e => setForm(f => ({ ...f, media_caption: e.target.value }))}
            placeholder="Descripción del archivo (opcional)"
            className="mt-2 w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
        )}
        <p className="text-text-muted text-xs mt-1.5">Máximo 50MB · JPG, PNG, MP4, PDF</p>
      </div>
      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">{error}</div>}
      <div className="flex gap-3 pt-2">
        <button type="button" onClick={onClose}
          className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary hover:text-text-primary">Cancelar</button>
        <button type="submit" disabled={loading}
          className="flex-1 py-2.5 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white rounded-xl text-sm font-medium">
          {loading ? 'Guardando...' : (initial ? 'Guardar cambios' : 'Agregar')}
        </button>
      </div>
    </form>
  );
}

// ─── Parser de texto ──────────────────────────────────────────────────────────
// Soporta:
//   TEMA EN MAYÚSCULAS (separador de tema)
//   Question / Answer en líneas separadas
//   Q: pregunta / A: respuesta
//   P: pregunta / R: respuesta
function parseText(raw) {
  const items = [];
  const lines  = raw.split('\n').map(l => l.trim());

  let currentTopic     = 'General';
  let currentQuestion  = null;
  let collectingAnswer = false;
  let answerLines      = [];

  function flush() {
    if (currentQuestion && answerLines.length > 0) {
      items.push({
        topic:    currentTopic,
        question: currentQuestion.trim(),
        answer:   answerLines.join('\n').trim(),
      });
    }
    currentQuestion  = null;
    answerLines      = [];
    collectingAnswer = false;
  }

  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    if (!line) continue;

    // Encabezado de tema: línea en MAYÚSCULAS, corta, sin signos de pregunta
    const isHeading =
      line === line.toUpperCase() &&
      line.length > 2 && line.length < 60 &&
      !line.startsWith('Q:') && !line.startsWith('A:') &&
      !line.startsWith('P:') && !line.startsWith('R:') &&
      line.toLowerCase() !== 'question' &&
      line.toLowerCase() !== 'answer';

    if (isHeading) {
      flush();
      currentTopic = line.charAt(0).toUpperCase() + line.slice(1).toLowerCase();
      continue;
    }

    if (line.toLowerCase() === 'question') {
      flush();
      for (let j = i + 1; j < lines.length; j++) {
        if (lines[j]) { currentQuestion = lines[j]; i = j; break; }
      }
      collectingAnswer = false;
      continue;
    }

    if (line.toLowerCase() === 'answer') {
      collectingAnswer = true;
      answerLines = [];
      continue;
    }

    if (line.startsWith('Q:') || line.startsWith('P:')) {
      flush();
      currentQuestion  = line.slice(2).trim();
      collectingAnswer = false;
      continue;
    }

    if (line.startsWith('A:') || line.startsWith('R:')) {
      collectingAnswer = true;
      answerLines = [line.slice(2).trim()];
      continue;
    }

    if (collectingAnswer) {
      answerLines.push(line);
    }
  }
  flush();
  return items;
}

// ─── Modal de importación masiva ──────────────────────────────────────────────
function ImportModal({ departments, onSave, onClose }) {
  const [mode, setMode]       = useState('text');
  const [rawText, setRawText] = useState('');
  const [deptId, setDeptId]   = useState('');
  const [parsed, setParsed]   = useState(null);
  const [result, setResult]   = useState(null);
  const [loading, setLoading] = useState(false);
  const [error, setError]     = useState('');
  const fileRef               = useRef();

  function handleFile(e) {
    const f = e.target.files[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = ev => { setRawText(ev.target.result); setMode('text'); };
    reader.readAsText(f, 'utf-8');
  }

  function handlePreview() {
    setError('');
    const items = parseText(rawText);
    if (items.length === 0) {
      setError('No se detectaron preguntas. Revisa el formato del texto.');
      return;
    }
    setParsed(items.map(it => ({ ...it, department_id: deptId || null })));
  }

  async function handleImport() {
    if (!parsed || parsed.length === 0) return;
    setLoading(true);
    try {
      const res = await API.post('/faq/import', { items: parsed });
      setResult(res.data);
      if (res.data.created > 0) onSave();
    } catch(err) {
      setError(err.response?.data?.error || 'Error al importar');
    } finally { setLoading(false); }
  }

  function reset() { setRawText(''); setParsed(null); setResult(null); setError(''); }

  // Pantalla resultado
  if (result) {
    return (
      <div className="space-y-4">
        <div className={clsx('rounded-xl p-4 flex items-start gap-3',
          result.created > 0 ? 'bg-lime-50 border border-lime-200' : 'bg-red-50 border border-red-200')}>
          {result.created > 0
            ? <CheckCircle className="w-5 h-5 text-lime-600 flex-shrink-0 mt-0.5" />
            : <AlertCircle className="w-5 h-5 text-red-600 flex-shrink-0 mt-0.5" />}
          <div>
            <p className={clsx('font-semibold text-sm', result.created > 0 ? 'text-lime-700' : 'text-red-700')}>
              {result.created} pregunta{result.created !== 1 ? 's' : ''} importada{result.created !== 1 ? 's' : ''} correctamente
            </p>
            {result.errors.length > 0 && (
              <p className="text-xs text-red-600 mt-1">{result.errors.length} con error — {result.errors[0]?.reason}</p>
            )}
          </div>
        </div>
        <div className="flex gap-3">
          <button onClick={reset} className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary">Importar más</button>
          <button onClick={onClose} className="flex-1 py-2.5 bg-lime-500 hover:bg-lime-600 text-white rounded-xl text-sm font-medium">Cerrar</button>
        </div>
      </div>
    );
  }

  // Pantalla revisión
  if (parsed) {
    return (
      <div className="space-y-4">
        <div className="bg-lime-50 border border-lime-200 rounded-xl p-3">
          <p className="text-lime-700 text-sm font-medium">Se detectaron {parsed.length} preguntas</p>
          <p className="text-lime-600 text-xs mt-0.5">Revisa antes de importar</p>
        </div>
        <div className="max-h-72 overflow-y-auto space-y-2 pr-1">
          {parsed.map((item, idx) => (
            <div key={idx} className="bg-surface border border-surface-border rounded-xl p-3">
              <div className="flex items-center gap-2 mb-1">
                <span className="text-xs px-2 py-0.5 rounded-full bg-purple-50 text-purple-700">{item.topic}</span>
              </div>
              <p className="text-text-primary text-sm font-medium truncate">{item.question}</p>
              <p className="text-text-secondary text-xs mt-0.5 line-clamp-2">{item.answer}</p>
            </div>
          ))}
        </div>
        {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">{error}</div>}
        <div className="flex gap-3">
          <button onClick={() => setParsed(null)} className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary">Volver</button>
          <button onClick={handleImport} disabled={loading}
            className="flex-1 py-2.5 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white rounded-xl text-sm font-medium">
            {loading ? 'Importando...' : `Importar ${parsed.length} preguntas`}
          </button>
        </div>
      </div>
    );
  }

  // Pantalla principal
  return (
    <div className="space-y-4">
      <div className="flex gap-1 bg-surface border border-surface-border rounded-xl p-1">
        {[{ key: 'text', label: 'Pegar texto' }, { key: 'file', label: 'Subir archivo .txt' }].map(m => (
          <button key={m.key} type="button" onClick={() => setMode(m.key)}
            className={clsx('flex-1 py-2 rounded-lg text-sm font-medium transition-colors',
              mode === m.key ? 'bg-lime-50 text-lime-700 border border-lime-200' : 'text-text-secondary hover:text-text-primary')}>
            {m.label}
          </button>
        ))}
      </div>

      <div>
        <label className="block text-sm font-medium text-text-secondary mb-2">Asignar todas a un área (opcional)</label>
        <select value={deptId} onChange={e => setDeptId(e.target.value)}
          className="w-full bg-surface border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100">
          <option value="">Sin área — usar el tema detectado en el texto</option>
          {departments.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
        </select>
      </div>

      {mode === 'text' && (
        <div>
          <label className="block text-sm font-medium text-text-secondary mb-2">Pega tu texto aquí</label>
          <textarea value={rawText} onChange={e => setRawText(e.target.value)} rows={10}
            placeholder={`Ejemplo:\n\nPRESTAMOS\nQuestion\n¿Se puede reestructurar un préstamo?\nAnswer\nNo contamos con esa opción.\n\nQuestion\n¿Cómo solicito un préstamo?\nAnswer\nIngresa a sutiapp.com...`}
            className="w-full bg-surface border border-surface-border rounded-xl px-4 py-3 text-sm text-text-primary placeholder-text-muted resize-none font-mono focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
        </div>
      )}

      {mode === 'file' && (
        <div>
          <button type="button" onClick={() => fileRef.current?.click()}
            className="w-full flex flex-col items-center justify-center gap-2 border-2 border-dashed border-surface-border hover:border-lime-400 rounded-xl py-8 text-text-muted hover:text-lime-700 transition-colors">
            <FileUp className="w-8 h-8" />
            <span className="text-sm font-medium">Haz clic para seleccionar un archivo .txt</span>
            <span className="text-xs">Solo archivos de texto plano</span>
          </button>
          <input ref={fileRef} type="file" accept=".txt,text/plain" onChange={handleFile} className="hidden" />
          {rawText && (
            <p className="text-lime-700 text-xs mt-2 flex items-center gap-1">
              <CheckCircle className="w-3 h-3" /> Archivo cargado · {rawText.split('\n').length} líneas
            </p>
          )}
        </div>
      )}

      <div className="bg-surface border border-surface-border rounded-xl p-3 space-y-1">
        <p className="text-text-muted text-xs font-medium">Formatos soportados</p>
        <p className="text-text-muted text-xs">• <strong>Question / Answer</strong> en líneas separadas (igual al documento que compartiste)</p>
        <p className="text-text-muted text-xs">• <strong>Q: pregunta / A: respuesta</strong> o <strong>P: / R:</strong></p>
        <p className="text-text-muted text-xs">• Encabezados en MAYÚSCULAS como separadores de tema</p>
      </div>

      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">{error}</div>}

      <div className="flex gap-3">
        <button type="button" onClick={onClose}
          className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary">Cancelar</button>
        <button type="button" onClick={handlePreview} disabled={!rawText.trim()}
          className="flex-1 py-2.5 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white rounded-xl text-sm font-medium">
          Previsualizar
        </button>
      </div>
    </div>
  );
}

// ─── Página principal ─────────────────────────────────────────────────────────
export default function FAQ() {
  const { user }  = useAuth();
  const isAdmin   = user?.role === 'admin';

  const [faqs, setFaqs]                 = useState([]);
  const [topics, setTopics]             = useState([]);
  const [departments, setDepts]         = useState([]);
  const [tab, setTab]                   = useState('faqs');
  const [filterDept, setFilterDept]     = useState('all');
  const [search, setSearch]             = useState('');
  const [showModal, setShowModal]       = useState(false);
  const [modalType, setModalType]       = useState('faq');
  const [editing, setEditing]           = useState(null);
  const [deletingDept, setDeletingDept] = useState(null);
  const [syncing, setSyncing]           = useState(false);
  const [pushing, setPushing]           = useState(false);

  async function load() {
    const [faqRes, topicRes, deptRes] = await Promise.all([
      API.get('/faq'), API.get('/faq/topics'), API.get('/departments'),
    ]);
    setFaqs(faqRes.data);
    setTopics(topicRes.data);
    setDepts(deptRes.data);
  }

  useEffect(() => { load(); }, []);

  async function handleSync() { setSyncing(true); try { await API.post('/faq/sync'); await load(); } finally { setSyncing(false); } }
  async function handlePush() { setPushing(true); try { await API.post('/faq/push'); } finally { setPushing(false); } }

  async function handleDeleteFaq(id) {
    if (!window.confirm('¿Eliminar esta pregunta?')) return;
    await API.delete(`/faq/${id}`); load();
  }
  async function handleRemoveMedia(id) { await API.delete(`/faq/${id}/media`); load(); }
  async function handleDeleteDept(id)  { await API.delete(`/departments/${id}`); setDeletingDept(null); load(); }

  function openNewFaq()       { setModalType('faq');    setEditing(null); setShowModal(true); }
  function openNewDept()      { setModalType('dept');   setEditing(null); setShowModal(true); }
  function openImport()       { setModalType('import'); setEditing(null); setShowModal(true); }
  function openEditDept(dept) { setModalType('dept');   setEditing(dept); setShowModal(true); }

  const filtered = faqs.filter(f => {
    const matchesDept   = filterDept === 'all' || String(f.department_id) === String(filterDept) || (!f.department_id && filterDept === 'none');
    const matchesSearch = !search || f.question.toLowerCase().includes(search.toLowerCase()) || f.answer.toLowerCase().includes(search.toLowerCase());
    return matchesDept && matchesSearch;
  });

  const grouped = filtered.reduce((acc, faq) => {
    const key = faq.department_name || 'Sin área';
    if (!acc[key]) acc[key] = { faqs: [], color: faq.department_color || '#475569' };
    acc[key].faqs.push(faq);
    return acc;
  }, {});

  return (
    <div className="p-6 max-w-5xl mx-auto">
      {/* Header */}
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-text-primary">Gestión de FAQ</h1>
          <p className="text-text-muted text-sm mt-0.5">
            {faqs.length} pregunta{faqs.length !== 1 ? 's' : ''} · {departments.length} área{departments.length !== 1 ? 's' : ''}
          </p>
        </div>
        {isAdmin && (
          <div className="flex items-center gap-2">
            <button onClick={handleSync} disabled={syncing}
              className="flex items-center gap-2 px-3 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors">
              <RefreshCw className={clsx('w-4 h-4', syncing && 'animate-spin')} />
              <span className="hidden sm:inline">Sync Sheets</span>
            </button>
            <button onClick={handlePush} disabled={pushing}
              className="flex items-center gap-2 px-3 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors">
              <Upload className={clsx('w-4 h-4', pushing && 'animate-pulse')} />
              <span className="hidden sm:inline">Exportar</span>
            </button>
            {tab === 'faqs' && (
              <button onClick={openImport}
                className="flex items-center gap-2 px-3 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors">
                <FileUp className="w-4 h-4" />
                <span className="hidden sm:inline">Importar</span>
              </button>
            )}
            {tab === 'areas' ? (
              <button onClick={openNewDept}
                className="flex items-center gap-2 px-4 py-2 bg-lime-500 hover:bg-lime-600 text-white text-sm font-medium rounded-xl transition-colors">
                <Plus className="w-4 h-4" /> Nueva área
              </button>
            ) : (
              <button onClick={openNewFaq}
                className="flex items-center gap-2 px-4 py-2 bg-lime-500 hover:bg-lime-600 text-white text-sm font-medium rounded-xl transition-colors">
                <Plus className="w-4 h-4" /> Nueva FAQ
              </button>
            )}
          </div>
        )}
      </div>

      {/* Tabs */}
      {isAdmin && (
        <div className="flex gap-1 mb-6 bg-surface-card border border-surface-border rounded-xl p-1">
          {[{ key: 'faqs', label: 'Preguntas frecuentes' }, { key: 'areas', label: 'Áreas / Departamentos' }].map(t => (
            <button key={t.key} onClick={() => setTab(t.key)}
              className={clsx('flex-1 py-2 rounded-lg text-sm font-medium transition-colors',
                tab === t.key ? 'bg-lime-50 text-lime-700 border border-lime-200' : 'text-text-secondary hover:text-text-primary')}>
              {t.label}
            </button>
          ))}
        </div>
      )}

      {/* TAB: FAQs */}
      {tab === 'faqs' && (
        <>
          <div className="flex flex-col sm:flex-row gap-3 mb-6">
            <div className="relative flex-1">
              <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-text-muted" />
              <input type="text" placeholder="Buscar en preguntas y respuestas..."
                value={search} onChange={e => setSearch(e.target.value)}
                className="w-full bg-surface-card border border-surface-border rounded-xl pl-9 pr-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400 focus:ring-2 focus:ring-lime-100" />
            </div>
            <div className="flex gap-2 flex-wrap">
              {[{ key: 'all', label: 'Todas' }, { key: 'none', label: 'Sin área' }, ...departments.map(d => ({ key: String(d.id), label: d.name, color: d.color }))].map(f => (
                <button key={f.key} onClick={() => setFilterDept(f.key)}
                  className={clsx('flex items-center gap-1.5 px-3 py-2 rounded-xl text-sm font-medium transition-colors border',
                    filterDept === f.key ? 'border-current' : 'bg-surface-card border-surface-border text-text-secondary hover:text-text-primary')}
                  style={filterDept === f.key && f.color ? { background: f.color + '22', color: f.color, borderColor: f.color + '44' } :
                         filterDept === f.key && !f.color ? { background: '#f7fee7', color: '#65a30d', borderColor: '#bbf7d0' } : {}}>
                  {f.color && <span className="w-2 h-2 rounded-full" style={{ background: f.color }} />}
                  {f.label}
                </button>
              ))}
            </div>
          </div>

          {Object.keys(grouped).length === 0 ? (
            <div className="text-center py-16 text-text-muted">
              <BookOpen className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p className="font-medium">Sin preguntas frecuentes</p>
              <p className="text-sm mt-1">Agrega preguntas o usa el botón Importar para carga masiva</p>
            </div>
          ) : (
            <div className="space-y-6">
              {Object.entries(grouped).map(([areaName, { faqs: areaFaqs, color }]) => (
                <div key={areaName}>
                  <div className="flex items-center gap-2 mb-3">
                    <div className="w-3 h-3 rounded-full" style={{ background: color }} />
                    <h2 className="font-semibold text-text-primary">{areaName}</h2>
                    <span className="text-text-muted text-xs">({areaFaqs.length})</span>
                    <div className="flex-1 h-px bg-surface-border ml-2" />
                  </div>
                  <div className="bg-surface-card border border-surface-border rounded-2xl overflow-hidden"
                    style={{ borderLeftColor: color, borderLeftWidth: '3px' }}>
                    {areaFaqs.map((faq, idx) => (
                      <div key={faq.id}
                        className={clsx('p-5 hover:bg-surface-hover transition-colors', idx < areaFaqs.length - 1 && 'border-b border-surface-border')}>
                        <div className="flex items-start justify-between gap-4">
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center gap-2 mb-2 flex-wrap">
                              <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full"
                                style={{ background: color + '22', color }}>
                                <Tag className="w-3 h-3" />{faq.topic}
                              </span>
                              {faq.media_type && (
                                <span className="inline-flex items-center gap-1 text-xs px-2 py-0.5 rounded-full bg-blue-50 text-blue-600 border border-blue-200">
                                  <MediaIcon type={faq.media_type} className="w-3 h-3" />
                                  {faq.media_type === 'image' ? 'Imagen' : faq.media_type === 'video' ? 'Video' : 'PDF'}
                                </span>
                              )}
                              <span className={clsx('text-xs px-2 py-0.5 rounded-full',
                                faq.source === 'sheets' ? 'bg-lime-50 text-lime-700' : 'bg-purple-50 text-purple-700')}>
                                {faq.source === 'sheets' ? '📊 Sheets' : '✏️ Manual'}
                              </span>
                            </div>
                            <p className="font-medium text-text-primary text-sm mb-1.5">{faq.question}</p>
                            <p className="text-text-secondary text-sm leading-relaxed mb-2">{faq.answer}</p>
                            {faq.media_url && (
                              <div className="flex items-center gap-2 mt-2 p-2.5 bg-surface rounded-xl border border-surface-border w-fit">
                                {faq.media_type === 'image' ? (
                                  <img src={`${API_BASE}/uploads/${faq.media_url.split('/').pop()}`}
                                    alt="preview" className="w-12 h-12 rounded-lg object-cover" />
                                ) : (
                                  <div className="w-10 h-10 bg-blue-50 rounded-lg flex items-center justify-center">
                                    <MediaIcon type={faq.media_type} className="w-5 h-5 text-blue-600" />
                                  </div>
                                )}
                                <div>
                                  <p className="text-text-primary text-xs font-medium">{faq.media_caption || 'Archivo adjunto'}</p>
                                  <p className="text-text-muted text-xs capitalize">{faq.media_type}</p>
                                </div>
                                {isAdmin && (
                                  <button onClick={() => handleRemoveMedia(faq.id)}
                                    className="ml-2 text-text-muted hover:text-red-600 transition-colors" title="Quitar archivo">
                                    <X className="w-3.5 h-3.5" />
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
                          {isAdmin && (
                            <div className="flex items-center gap-1 flex-shrink-0">
                              <button onClick={() => { setEditing(faq); setModalType('faq'); setShowModal(true); }}
                                className="p-2 rounded-lg hover:bg-surface-hover text-text-muted hover:text-blue-600 transition-colors">
                                <Edit2 className="w-4 h-4" />
                              </button>
                              <button onClick={() => handleDeleteFaq(faq.id)}
                                className="p-2 rounded-lg hover:bg-surface-hover text-text-muted hover:text-red-500 transition-colors">
                                <Trash2 className="w-4 h-4" />
                              </button>
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              ))}
            </div>
          )}
        </>
      )}

      {/* TAB: ÁREAS */}
      {tab === 'areas' && isAdmin && (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
          {departments.map(dept => (
            <div key={dept.id} className="bg-surface-card border border-surface-border rounded-2xl p-5"
              style={{ borderLeftColor: dept.color, borderLeftWidth: '3px' }}>
              <div className="flex items-start justify-between">
                <div className="flex items-center gap-3">
                  <div className="w-10 h-10 rounded-xl flex items-center justify-center" style={{ background: dept.color + '22' }}>
                    <Tag className="w-5 h-5" style={{ color: dept.color }} />
                  </div>
                  <div>
                    <p className="font-semibold text-text-primary">{dept.name}</p>
                    <p className="text-text-muted text-xs">{dept.description || 'Sin descripción'}</p>
                  </div>
                </div>
                <div className="flex gap-1">
                  <button onClick={() => openEditDept(dept)}
                    className="p-1.5 rounded-lg hover:bg-surface-hover text-text-muted hover:text-blue-600 transition-colors">
                    <Edit2 className="w-3.5 h-3.5" />
                  </button>
                  <button onClick={() => setDeletingDept(dept)}
                    className="p-1.5 rounded-lg hover:bg-surface-hover text-text-muted hover:text-red-500 transition-colors">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
              <div className="flex items-center gap-2 mt-3 pt-3 border-t border-surface-border">
                <span className="text-text-muted text-xs">
                  {faqs.filter(f => String(f.department_id) === String(dept.id)).length} FAQ
                  {faqs.filter(f => String(f.department_id) === String(dept.id)).length !== 1 ? 's' : ''} asignada
                  {faqs.filter(f => String(f.department_id) === String(dept.id)).length !== 1 ? 's' : ''}
                </span>
                <div className="ml-auto w-3 h-3 rounded-full" style={{ background: dept.color }} />
              </div>
            </div>
          ))}
          {departments.length === 0 && (
            <div className="col-span-2 text-center py-16 text-text-muted">
              <Tag className="w-12 h-12 mx-auto mb-3 opacity-30" />
              <p className="font-medium">Sin áreas registradas</p>
              <p className="text-sm mt-1">Crea un área para organizar tus preguntas frecuentes</p>
            </div>
          )}
        </div>
      )}

      {/* Modales */}
      {showModal && isAdmin && (
        <Modal
          wide={modalType === 'import'}
          title={
            modalType === 'import' ? 'Importar preguntas frecuentes' :
            modalType === 'dept'   ? (editing ? 'Editar área' : 'Nueva área') :
                                     (editing ? 'Editar FAQ' : 'Nueva pregunta frecuente')
          }
          onClose={() => { setShowModal(false); setEditing(null); }}>
          {modalType === 'import' ? (
            <ImportModal
              departments={departments}
              onSave={() => load()}
              onClose={() => setShowModal(false)} />
          ) : modalType === 'dept' ? (
            <DeptForm
              initial={editing}
              onSave={() => { setShowModal(false); setEditing(null); load(); }}
              onClose={() => { setShowModal(false); setEditing(null); }} />
          ) : (
            <FAQForm
              initial={editing}
              topics={topics}
              departments={departments}
              onSave={() => { setShowModal(false); setEditing(null); load(); }}
              onClose={() => { setShowModal(false); setEditing(null); }} />
          )}
        </Modal>
      )}

      {/* Confirmar eliminar área */}
      {deletingDept && (
        <Modal title="Eliminar área" onClose={() => setDeletingDept(null)}>
          <p className="text-text-secondary text-sm mb-5">
            ¿Deseas eliminar el área <span className="font-semibold text-text-primary">{deletingDept.name}</span>?
            Las FAQs asignadas quedarán sin área.
          </p>
          <div className="flex gap-3">
            <button onClick={() => setDeletingDept(null)}
              className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary">Cancelar</button>
            <button onClick={() => handleDeleteDept(deletingDept.id)}
              className="flex-1 py-2.5 bg-red-500 hover:bg-red-600 text-white rounded-xl text-sm font-medium">Eliminar</button>
          </div>
        </Modal>
      )}
    </div>
  );
}
