// src/pages/KnowledgeBase.jsx
import React, { useState, useEffect, useRef, useCallback } from 'react';
import API from '../lib/api';
import { useAuth } from '../store/AuthContext';
import {
  BookOpen, Plus, Trash2, Upload, FileText, Edit2,
  CheckCircle, XCircle, AlertCircle, RefreshCw,
  ChevronDown, ChevronUp, ToggleLeft, ToggleRight,
  File, X, Layers, Zap, Database, RotateCcw,
} from 'lucide-react';
import clsx from 'clsx';

// ─── Modal genérico ───────────────────────────────────────────────────────────
function Modal({ title, onClose, children }) {
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/60 backdrop-blur-sm">
      <div className="bg-surface-card border border-surface-border rounded-2xl shadow-2xl w-full max-w-md animate-fade-in">
        <div className="flex items-center justify-between p-5 border-b border-surface-border">
          <h3 className="font-semibold text-text-primary">{title}</h3>
          <button onClick={onClose} className="text-text-muted hover:text-text-primary">
            <XCircle className="w-5 h-5" />
          </button>
        </div>
        <div className="p-5">{children}</div>
      </div>
    </div>
  );
}

// ─── Formulario de Programa ───────────────────────────────────────────────────
function ProgramForm({ initial, onSave, onClose }) {
  const [form, setForm] = useState({
    name:        initial?.name        || '',
    description: initial?.description || '',
    status:      initial?.status      || 'active',
  });
  const [error,   setError]   = useState('');
  const [loading, setLoading] = useState(false);

  async function handleSubmit(e) {
    e.preventDefault();
    if (!form.name.trim()) return setError('El nombre es requerido');
    setLoading(true);
    try {
      if (initial) await API.put(`/programs/${initial.id}`, form);
      else         await API.post('/programs', form);
      onSave();
    } catch(err) {
      setError(err.response?.data?.error || 'Error al guardar');
    } finally { setLoading(false); }
  }

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div>
        <label className="block text-sm font-medium text-text-primary mb-2">Nombre del programa</label>
        <input
          type="text"
          value={form.name}
          onChange={e => setForm(f => ({ ...f, name: e.target.value }))}
          placeholder="Ej: Crédito Automotriz, Fondo de Ahorro..."
          className="w-full bg-surface-input border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-primary mb-2">Descripción (opcional)</label>
        <textarea
          value={form.description}
          onChange={e => setForm(f => ({ ...f, description: e.target.value }))}
          placeholder="¿Qué tipo de información contiene este programa?"
          rows={2}
          className="w-full bg-surface-input border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted resize-none focus:outline-none focus:border-lime-400"
        />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-primary mb-2">Estado</label>
        <div className="flex gap-3">
          {[
            { val: 'active',   label: 'Activo',   hint: 'El bot usa este programa' },
            { val: 'inactive', label: 'Inactivo', hint: 'El bot lo ignora' },
          ].map(opt => (
            <button key={opt.val} type="button"
              onClick={() => setForm(f => ({ ...f, status: opt.val }))}
              className={clsx(
                'flex-1 py-2 px-3 rounded-xl text-xs font-medium border transition-colors text-left',
                form.status === opt.val
                  ? opt.val === 'active' ? 'bg-lime-50 border-lime-300 text-lime-700' : 'bg-gray-100 border-gray-300 text-gray-600'
                  : 'bg-surface-input border-surface-border text-text-secondary hover:bg-surface-hover'
              )}>
              <span className="block font-semibold">{opt.label}</span>
              <span className="text-xs opacity-70">{opt.hint}</span>
            </button>
          ))}
        </div>
      </div>
      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">{error}</div>}
      <div className="flex gap-3 pt-1">
        <button type="button" onClick={onClose}
          className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary hover:bg-surface-hover">
          Cancelar
        </button>
        <button type="submit" disabled={loading}
          className="flex-1 py-2.5 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white rounded-xl text-sm font-semibold">
          {loading ? 'Guardando...' : (initial ? 'Guardar cambios' : 'Crear programa')}
        </button>
      </div>
    </form>
  );
}

// ─── Subir Documento ─────────────────────────────────────────────────────────
function UploadDocumentModal({ program, onSave, onClose }) {
  const [file,    setFile]    = useState(null);
  const [title,   setTitle]   = useState('');
  const [loading, setLoading] = useState(false);
  const [error,   setError]   = useState('');
  const [replaceExisting, setReplaceExisting] = useState(false);
  const fileRef = useRef();

  function handleFileChange(e) {
    const f = e.target.files[0];
    if (!f) return;
    setFile(f);
    if (!title) setTitle(f.name.replace(/\.[^.]+$/, ''));
    setError('');
  }

  async function handleSubmit(e) {
    e.preventDefault();
    if (!file) return setError('Selecciona un archivo');
    setLoading(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('title', title || file.name);
      fd.append('replaceExisting', replaceExisting ? '1' : '0');
      await API.post(`/programs/${program.id}/documents`, fd, {
        headers: { 'Content-Type': 'multipart/form-data' },
      });
      onSave();
    } catch(err) {
      setError(err.response?.data?.error || 'Error al subir el archivo');
    } finally { setLoading(false); }
  }

  const fileIcon = file
    ? file.name.endsWith('.pdf') ? '📄' : file.name.endsWith('.docx') ? '📝' : '📃'
    : null;

  return (
    <form onSubmit={handleSubmit} className="space-y-4">
      <div className="bg-blue-50 border border-blue-200 rounded-xl p-3 text-xs text-blue-700">
        <p className="font-semibold mb-1">📚 Programa: {program.name}</p>
        <p>El documento será procesado automáticamente y el bot podrá responder usando su contenido.</p>
      </div>
      <div>
        <label className="block text-sm font-medium text-text-primary mb-2">Archivo</label>
        {!file ? (
          <button type="button" onClick={() => fileRef.current?.click()}
            className="w-full flex flex-col items-center justify-center gap-2 border-2 border-dashed border-surface-border hover:border-lime-400 rounded-xl py-8 text-text-muted hover:text-lime-700 transition-colors">
            <Upload className="w-8 h-8 opacity-50" />
            <span className="text-sm font-medium">Haz clic para seleccionar</span>
            <span className="text-xs">PDF, TXT o DOCX — máximo 10MB</span>
          </button>
        ) : (
          <div className="flex items-center gap-3 bg-surface-input border border-surface-border rounded-xl px-4 py-3">
            <span className="text-2xl">{fileIcon}</span>
            <div className="flex-1 min-w-0">
              <p className="text-text-primary text-sm font-medium truncate">{file.name}</p>
              <p className="text-text-muted text-xs">{(file.size / 1024 / 1024).toFixed(2)} MB</p>
            </div>
            <button type="button" onClick={() => { setFile(null); if (fileRef.current) fileRef.current.value = ''; }}
              className="text-text-muted hover:text-red-500 transition-colors">
              <X className="w-4 h-4" />
            </button>
          </div>
        )}
        <input ref={fileRef} type="file" accept=".pdf,.txt,.docx" onChange={handleFileChange} className="hidden" />
      </div>
      <div>
        <label className="block text-sm font-medium text-text-primary mb-2">Título del documento</label>
        <input type="text" value={title} onChange={e => setTitle(e.target.value)}
          placeholder="Ej: Reglamento de préstamos 2024"
          className="w-full bg-surface-input border border-surface-border rounded-xl px-4 py-2.5 text-sm text-text-primary placeholder-text-muted focus:outline-none focus:border-lime-400" />
      </div>
      <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-3 text-xs text-yellow-700">
        <label className="flex items-start gap-2 cursor-pointer">
          <input
            type="checkbox"
            checked={replaceExisting}
            onChange={e => setReplaceExisting(e.target.checked)}
            className="mt-0.5"
          />
          <span>
            <strong>Reemplazar documentos existentes</strong><br />
            Si este programa ya tiene documentos, se eliminarán de raíz antes de subir el nuevo.
          </span>
        </label>
      </div>
      {error && <div className="bg-red-50 border border-red-200 rounded-xl p-3 text-sm text-red-600">{error}</div>}
      <div className="flex gap-3 pt-1">
        <button type="button" onClick={onClose}
          className="flex-1 py-2.5 bg-surface border border-surface-border rounded-xl text-sm text-text-secondary hover:bg-surface-hover">
          Cancelar
        </button>
        <button type="submit" disabled={loading || !file}
          className="flex-1 py-2.5 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white rounded-xl text-sm font-semibold flex items-center justify-center gap-2">
          {loading
            ? <><span className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />Subiendo...</>
            : <><Upload className="w-4 h-4" />Subir documento</>}
        </button>
      </div>
    </form>
  );
}

// ─── Tarjeta de Programa ──────────────────────────────────────────────────────
function ProgramCard({ program, onRefresh }) {
  const [expanded,      setExpanded]      = useState(false);
  const [documents,     setDocuments]     = useState([]);
  const [loadingDocs,   setLoadingDocs]   = useState(false);
  const [showUpload,    setShowUpload]    = useState(false);
  const [showEdit,      setShowEdit]      = useState(false);
  const [deleting,      setDeleting]      = useState(false);
  const [deletingDoc,   setDeletingDoc]   = useState(null);
  const [reprocessing,  setReprocessing]  = useState(null); // doc id being reprocessed
  const [audit,         setAudit]         = useState(null);
  const [loadingAudit,  setLoadingAudit]  = useState(false);

  const loadDocuments = useCallback(async () => {
    setLoadingDocs(true);
    try {
      const { data } = await API.get(`/programs/${program.id}/documents`);
      setDocuments(data);
    } catch(e) { console.error(e); }
    finally { setLoadingDocs(false); }
  }, [program.id]);

  const loadAudit = useCallback(async () => {
    setLoadingAudit(true);
    try {
      const { data } = await API.get(`/programs/${program.id}/audit`);
      setAudit(data);
    } catch(e) { console.error(e); }
    finally { setLoadingAudit(false); }
  }, [program.id]);

  useEffect(() => {
    if (expanded) {
      loadDocuments();
      loadAudit();
    }
  }, [expanded, loadDocuments, loadAudit]);

  async function handleToggleStatus() {
    try {
      await API.put(`/programs/${program.id}`, {
        status: program.status === 'active' ? 'inactive' : 'active',
      });
      onRefresh();
    } catch(e) { console.error(e); }
  }

  async function handleDeleteProgram() {
    if (!window.confirm(`¿Eliminar "${program.name}" y todos sus documentos? Esta acción no se puede deshacer.`)) return;
    setDeleting(true);
    try {
      await API.delete(`/programs/${program.id}`);
      onRefresh();
    } catch(e) {
      alert(e.response?.data?.error || 'Error al eliminar');
      setDeleting(false);
    }
  }

  async function handleDeleteDoc(docId) {
    if (!window.confirm('¿Eliminar este documento y sus datos procesados?')) return;
    setDeletingDoc(docId);
    try {
      await API.delete(`/documents/${docId}`);
      await loadDocuments();
      onRefresh(); // actualiza contadores del programa
    } catch(e) {
      alert(e.response?.data?.error || 'Error al eliminar documento');
    } finally { setDeletingDoc(null); }
  }

  // ── NUEVO: reprocesar un documento existente ──────────────────────────────
  async function handleReprocess(docId) {
    setReprocessing(docId);
    try {
      await API.post(`/documents/${docId}/reprocess`);
      // Esperar 2s y recargar para mostrar progreso
      setTimeout(() => {
        loadDocuments();
        onRefresh();
        setReprocessing(null);
      }, 2000);
    } catch(e) {
      alert(e.response?.data?.error || 'Error al reprocesar. Verifica que el archivo siga en el servidor.');
      setReprocessing(null);
    }
  }

  const isActive = program.status === 'active';

  return (
    <div className={clsx(
      'bg-surface-card border rounded-2xl shadow-card overflow-hidden transition-all',
      isActive ? 'border-lime-200' : 'border-surface-border opacity-75'
    )}>
      {/* Header del programa */}
      <div className="flex items-center gap-3 p-4">
        <div className={clsx('w-10 h-10 rounded-xl flex items-center justify-center flex-shrink-0',
          isActive ? 'bg-lime-100' : 'bg-gray-100')}>
          <BookOpen className={clsx('w-5 h-5', isActive ? 'text-lime-700' : 'text-gray-400')} />
        </div>

        <div className="flex-1 min-w-0">
          <div className="flex items-center gap-2 flex-wrap">
            <h3 className="font-semibold text-text-primary text-sm truncate">{program.name}</h3>
            <span className={clsx('text-xs px-2 py-0.5 rounded-full font-medium border',
              isActive ? 'bg-lime-50 text-lime-700 border-lime-200' : 'bg-gray-100 text-gray-500 border-gray-200')}>
              {isActive ? 'Activo' : 'Inactivo'}
            </span>
          </div>
          {program.description && (
            <p className="text-text-muted text-xs mt-0.5 truncate">{program.description}</p>
          )}
          <div className="flex items-center gap-3 mt-1">
            <span className="text-text-muted text-xs flex items-center gap-1">
              <FileText className="w-3 h-3" />
              {program.document_count ?? 0} doc{program.document_count !== 1 ? 's' : ''}
            </span>
            <span className="text-text-muted text-xs flex items-center gap-1">
              <Layers className="w-3 h-3" />
              {program.chunk_count ?? 0} fragmentos
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1 flex-shrink-0">
          <button onClick={handleToggleStatus} title={isActive ? 'Desactivar' : 'Activar'}
            className={clsx('p-1.5 rounded-lg transition-colors',
              isActive ? 'text-lime-600 hover:bg-lime-50' : 'text-gray-400 hover:bg-gray-100')}>
            {isActive ? <ToggleRight className="w-5 h-5" /> : <ToggleLeft className="w-5 h-5" />}
          </button>
          <button onClick={() => setShowUpload(true)} title="Subir documento"
            className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-500 transition-colors">
            <Upload className="w-4 h-4" />
          </button>
          <button onClick={() => setShowEdit(true)} title="Editar programa"
            className="p-1.5 rounded-lg hover:bg-surface-hover text-text-muted hover:text-text-primary transition-colors">
            <Edit2 className="w-4 h-4" />
          </button>
          <button onClick={handleDeleteProgram} disabled={deleting} title="Eliminar programa"
            className="p-1.5 rounded-lg hover:bg-red-50 text-text-muted hover:text-red-500 transition-colors disabled:opacity-40">
            <Trash2 className="w-4 h-4" />
          </button>
          <button onClick={() => setExpanded(e => !e)}
            className="p-1.5 rounded-lg hover:bg-surface-hover text-text-muted transition-colors">
            {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
          </button>
        </div>
      </div>

      {/* Lista de documentos */}
      {expanded && (
        <div className="border-t border-surface-border bg-surface px-4 py-3 space-y-2">
          {!loadingAudit && audit?.findings?.length > 0 && (
            <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-3 text-xs text-yellow-700">
              {audit.findings.map((f, i) => (
                <p key={i}>• {f.message}</p>
              ))}
            </div>
          )}
          {loadingDocs ? (
            <div className="flex items-center justify-center py-4">
              <div className="w-5 h-5 border-2 border-lime-200 border-t-lime-500 rounded-full animate-spin" />
            </div>
          ) : documents.length === 0 ? (
            <div className="text-center py-4 text-text-muted">
              <File className="w-8 h-8 mx-auto mb-2 opacity-30" />
              <p className="text-sm">Sin documentos aún</p>
              <button onClick={() => setShowUpload(true)}
                className="mt-2 text-xs text-lime-600 hover:text-lime-700 font-medium">
                + Subir el primero
              </button>
            </div>
          ) : (
            <>
              {/* Aviso si hay documentos sin fragmentos */}
              {documents.some(d => (d.chunk_count ?? 0) === 0) && (
                <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-3 text-xs text-yellow-700 flex items-start gap-2">
                  <AlertCircle className="w-4 h-4 flex-shrink-0 mt-0.5" />
                  <div>
                    <p className="font-semibold">Documentos sin procesar</p>
                    <p>Algunos documentos no tienen fragmentos. Usa el botón <strong>↺ Reprocesar</strong> para generarlos.</p>
                  </div>
                </div>
              )}

              {documents.map(doc => {
                const chunkCount = doc.chunk_count ?? 0;
                const embCount   = doc.embedded_chunks ?? 0;
                const embPct     = chunkCount > 0 ? Math.round((embCount / chunkCount) * 100) : 0;
                const ready      = embPct === 100 && chunkCount > 0;
                const isRep      = reprocessing === doc.id;

                return (
                  <div key={doc.id}
                    className="flex items-center gap-3 bg-surface-card border border-surface-border rounded-xl px-3 py-2.5">
                    <span className="text-xl flex-shrink-0">
                      {(doc.title?.endsWith('.pdf') || doc.file_url?.endsWith('.pdf')) ? '📄'
                      : (doc.title?.endsWith('.docx') || doc.file_url?.endsWith('.docx')) ? '📝' : '📃'}
                    </span>

                    <div className="flex-1 min-w-0">
                      <p className="text-text-primary text-sm font-medium truncate">{doc.title}</p>
                      <div className="flex items-center gap-2 mt-0.5 flex-wrap">
                        <span className="text-text-muted text-xs">
                          {chunkCount} fragmento{chunkCount !== 1 ? 's' : ''}
                        </span>
                        {chunkCount === 0 ? (
                          <span className="text-xs text-orange-500 font-medium flex items-center gap-1">
                            <AlertCircle className="w-3 h-3" />Sin procesar
                          </span>
                        ) : (
                          <span className={clsx('text-xs flex items-center gap-1 font-medium',
                            ready ? 'text-lime-600' : 'text-yellow-600')}>
                            {ready
                              ? <><Zap className="w-3 h-3" />Listo ({embCount}/{chunkCount} embeddings)</>
                              : <><RefreshCw className="w-3 h-3 animate-spin" />Procesando {embPct}%</>}
                          </span>
                        )}
                      </div>
                      {audit?.documents?.find(d => d.id === doc.id)?.findings?.length > 0 && (
                        <div className="mt-1 space-y-1">
                          {audit.documents.find(d => d.id === doc.id).findings.map((f, i) => (
                            <p key={i} className="text-[11px] text-orange-600">• {f.message}</p>
                          ))}
                        </div>
                      )}
                    </div>

                    {/* Botón reprocesar — visible cuando chunk_count = 0 o embeddings incompletos */}
                    {(chunkCount === 0 || (!ready && chunkCount > 0)) && (
                      <button
                        onClick={() => handleReprocess(doc.id)}
                        disabled={isRep}
                        title="Reprocesar documento"
                        className="p-1.5 rounded-lg hover:bg-blue-50 text-blue-500 hover:text-blue-600 transition-colors disabled:opacity-40 flex-shrink-0"
                      >
                        {isRep
                          ? <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                          : <RotateCcw className="w-3.5 h-3.5" />}
                      </button>
                    )}

                    {/* Botón eliminar */}
                    <button
                      onClick={() => handleDeleteDoc(doc.id)}
                      disabled={deletingDoc === doc.id}
                      title="Eliminar documento"
                      className="p-1.5 rounded-lg hover:bg-red-50 text-text-muted hover:text-red-500 transition-colors disabled:opacity-40 flex-shrink-0"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                );
              })}
            </>
          )}
        </div>
      )}

      {showUpload && (
        <Modal title={`Subir documento — ${program.name}`} onClose={() => setShowUpload(false)}>
          <UploadDocumentModal
            program={program}
            onSave={() => { setShowUpload(false); loadDocuments(); setExpanded(true); onRefresh(); }}
            onClose={() => setShowUpload(false)}
          />
        </Modal>
      )}
      {showEdit && (
        <Modal title="Editar programa" onClose={() => setShowEdit(false)}>
          <ProgramForm
            initial={program}
            onSave={() => { setShowEdit(false); onRefresh(); }}
            onClose={() => setShowEdit(false)}
          />
        </Modal>
      )}
    </div>
  );
}

// ─── Página Principal ─────────────────────────────────────────────────────────
export default function KnowledgeBase() {
  const { user }   = useAuth();
  const isAdmin    = user?.role === 'admin';

  const [programs,   setPrograms]   = useState([]);
  const [stats,      setStats]      = useState(null);
  const [loading,    setLoading]    = useState(true);
  const [showCreate, setShowCreate] = useState(false);
  const [error,      setError]      = useState('');
  const [auditSummary, setAuditSummary] = useState(null);

  const load = useCallback(async () => {
    setLoading(true);
    try {
      const [pRes, sRes, aRes] = await Promise.all([
        API.get('/programs'),
        API.get('/knowledge-base/stats'),
        API.get('/knowledge-base/audit'),
      ]);
      setPrograms(pRes.data);
      setStats(sRes.data);
      setAuditSummary(aRes.data);
      setError('');
    } catch(e) {
      setError(e.response?.data?.error || 'Error al cargar la base de conocimiento');
    } finally { setLoading(false); }
  }, []);

  useEffect(() => { load(); }, [load]);

  if (!isAdmin) {
    return (
      <div className="flex items-center justify-center h-full text-text-muted">
        <p>No tienes acceso a esta sección.</p>
      </div>
    );
  }

  const activeCount   = programs.filter(p => p.status === 'active').length;
  const inactiveCount = programs.filter(p => p.status !== 'active').length;

  // Detectar si hay documentos sin procesar para mostrar alerta global
  const totalDocs   = stats?.documents ?? 0;
  const totalChunks = stats?.chunks    ?? 0;
  const hasUnprocessed = totalDocs > 0 && totalChunks === 0;

  return (
    <div className="p-6 max-w-4xl mx-auto">

      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <h1 className="text-xl font-bold text-text-primary">Base de Conocimiento</h1>
          <p className="text-text-muted text-sm mt-0.5">
            Sube documentos de tus programas y el bot responderá usando su contenido
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={load}
            className="flex items-center gap-2 px-3 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors">
            <RefreshCw className={clsx('w-4 h-4', loading && 'animate-spin')} />
          </button>
          <button onClick={() => setShowCreate(true)}
            className="flex items-center gap-2 px-4 py-2 bg-lime-500 hover:bg-lime-600 text-white text-sm font-semibold rounded-xl transition-colors shadow-sm">
            <Plus className="w-4 h-4" />
            Nuevo programa
          </button>
        </div>
      </div>

      {/* Stats cards */}
      {stats && (
        <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 mb-6">
          {[
            { label: 'Programas activos',  value: stats.activePrograms ?? 0, icon: BookOpen, color: 'lime'   },
            { label: 'Documentos',         value: stats.documents      ?? 0, icon: FileText, color: 'blue'   },
            { label: 'Fragmentos totales', value: stats.chunks         ?? 0, icon: Layers,   color: 'purple' },
            {
              label: 'Con embeddings',
              value: stats.embeddedChunks ?? 0,
              icon: Zap,
              color: stats.embeddingReady ? 'lime' : (stats.embeddedChunks > 0 ? 'yellow' : 'gray'),
            },
          ].map(({ label, value, icon: Icon, color }) => {
            const c = {
              lime:   { bg: 'bg-lime-50',   text: 'text-lime-700',   iconBg: 'bg-lime-100'   },
              blue:   { bg: 'bg-blue-50',   text: 'text-blue-700',   iconBg: 'bg-blue-100'   },
              purple: { bg: 'bg-purple-50', text: 'text-purple-700', iconBg: 'bg-purple-100' },
              yellow: { bg: 'bg-yellow-50', text: 'text-yellow-700', iconBg: 'bg-yellow-100' },
              gray:   { bg: 'bg-gray-50',   text: 'text-gray-500',   iconBg: 'bg-gray-100'   },
            }[color] ?? { bg: 'bg-gray-50', text: 'text-gray-500', iconBg: 'bg-gray-100' };
            return (
              <div key={label} className={clsx('rounded-2xl border p-4 shadow-card', c.bg, 'border-transparent')}>
                <div className={clsx('w-8 h-8 rounded-lg flex items-center justify-center mb-2', c.iconBg)}>
                  <Icon className={clsx('w-4 h-4', c.text)} />
                </div>
                <p className={clsx('text-2xl font-bold', c.text)}>{value}</p>
                <p className="text-text-muted text-xs mt-0.5">{label}</p>
              </div>
            );
          })}
        </div>
      )}

      {/* Alerta global de documentos sin procesar */}
      {hasUnprocessed && (
        <div className="bg-orange-50 border border-orange-200 rounded-xl p-4 mb-4 flex items-start gap-3">
          <AlertCircle className="w-5 h-5 text-orange-500 flex-shrink-0 mt-0.5" />
          <div className="flex-1">
            <p className="text-sm font-semibold text-orange-700">
              {totalDocs} documento{totalDocs !== 1 ? 's' : ''} sin procesar
            </p>
            <p className="text-xs text-orange-600 mt-0.5">
              Expande cada programa y usa el botón <strong>↺</strong> junto a cada documento para generar sus fragmentos.
              Esto ocurrió porque fueron subidos antes de que se corrigiera un error del sistema.
            </p>
          </div>
        </div>
      )}

      {auditSummary?.summary?.programsWithFindings > 0 && (
        <div className="bg-yellow-50 border border-yellow-200 rounded-xl p-4 mb-4">
          <p className="text-sm font-semibold text-yellow-700">
            Auditoría detectó hallazgos en {auditSummary.summary.programsWithFindings} programa(s)
          </p>
          <p className="text-xs text-yellow-600 mt-1">
            Expande cada programa para revisar documentos duplicados, chunks faltantes o contenido potencialmente contaminado.
          </p>
        </div>
      )}

      {/* Error */}
      {error && (
        <div className="bg-red-50 border border-red-200 rounded-xl p-4 mb-4 flex items-center gap-2 text-red-600 text-sm">
          <AlertCircle className="w-4 h-4 flex-shrink-0" />
          {error}
        </div>
      )}

      {/* Info */}
      <div className="bg-blue-50 border border-blue-200 rounded-xl p-4 mb-5 text-xs text-blue-700 space-y-1">
        <p className="font-semibold">💡 ¿Cómo funciona?</p>
        <p>1. Crea un programa (ej: "Crédito Automotriz") y súbele un documento PDF, TXT o DOCX.</p>
        <p>2. El sistema procesa el documento automáticamente y genera embeddings de su contenido.</p>
        <p>3. Cuando un usuario pregunte en WhatsApp, el bot buscará semánticamente en los documentos y responderá.</p>
        <p className="text-blue-500">⚡ Requiere OPENAI_API_KEY configurada en el .env del backend.</p>
      </div>

      {/* Loading */}
      {loading ? (
        <div className="flex items-center justify-center py-12">
          <div className="w-8 h-8 border-2 border-lime-200 border-t-lime-500 rounded-full animate-spin" />
        </div>
      ) : programs.length === 0 ? (
        <div className="text-center py-16 text-text-muted bg-surface-card border border-surface-border rounded-2xl">
          <Database className="w-12 h-12 mx-auto mb-3 opacity-25" />
          <p className="font-semibold text-text-secondary mb-1">Sin programas aún</p>
          <p className="text-sm mb-4">Crea tu primer programa y sube sus documentos</p>
          <button onClick={() => setShowCreate(true)}
            className="inline-flex items-center gap-2 px-5 py-2.5 bg-lime-500 hover:bg-lime-600 text-white text-sm font-semibold rounded-xl">
            <Plus className="w-4 h-4" />
            Crear primer programa
          </button>
        </div>
      ) : (
        <>
          {activeCount > 0 && (
            <div className="mb-4">
              <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-3">
                Programas activos ({activeCount})
              </h2>
              <div className="space-y-3">
                {programs.filter(p => p.status === 'active').map(p => (
                  <ProgramCard key={p.id} program={p} onRefresh={load} />
                ))}
              </div>
            </div>
          )}
          {inactiveCount > 0 && (
            <div>
              <h2 className="text-xs font-semibold text-text-muted uppercase tracking-wide mb-3">
                Programas inactivos ({inactiveCount})
              </h2>
              <div className="space-y-3">
                {programs.filter(p => p.status !== 'active').map(p => (
                  <ProgramCard key={p.id} program={p} onRefresh={load} />
                ))}
              </div>
            </div>
          )}
        </>
      )}

      {showCreate && (
        <Modal title="Nuevo programa" onClose={() => setShowCreate(false)}>
          <ProgramForm
            onSave={() => { setShowCreate(false); load(); }}
            onClose={() => setShowCreate(false)}
          />
        </Modal>
      )}
    </div>
  );
}
