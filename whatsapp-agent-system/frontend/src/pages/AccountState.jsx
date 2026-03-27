// src/pages/AccountState.jsx
import React, { useState, useEffect } from 'react';
import { X, Plus, RefreshCw } from 'lucide-react';
import clsx from 'clsx';
import { getAccountStateKeywords, updateAccountStateKeywords } from '../lib/api';

export default function AccountState() {
  const [keywords, setKeywords]   = useState([]);
  const [loading,  setLoading]    = useState(true);
  const [saving,   setSaving]     = useState(false);
  const [input,    setInput]      = useState('');
  const [status,   setStatus]     = useState(null); // { ok, msg }

  async function loadKeywords() {
    setLoading(true);
    setStatus(null);
    try {
      const { data } = await getAccountStateKeywords();
      setKeywords(data.keywords || []);
    } catch(err) {
      setStatus({ ok: false, msg: err.response?.data?.error || 'Error al cargar keywords' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { loadKeywords(); }, []);

  async function saveKeywords(updated) {
    setSaving(true);
    setStatus(null);
    try {
      const { data } = await updateAccountStateKeywords(updated);
      setKeywords(data.keywords);
      setStatus({ ok: true, msg: 'Cambios guardados.' });
    } catch(err) {
      setStatus({ ok: false, msg: err.response?.data?.error || 'Error al guardar' });
    } finally {
      setSaving(false);
    }
  }

  function handleAdd() {
    const trimmed = input.trim();
    if (!trimmed) return;
    if (trimmed.length > 100) {
      setStatus({ ok: false, msg: 'La keyword no puede superar 100 caracteres.' });
      return;
    }
    if (keywords.some(k => k.toLowerCase() === trimmed.toLowerCase())) {
      setStatus({ ok: false, msg: 'Esa keyword ya está en la lista.' });
      return;
    }
    const updated = [...keywords, trimmed];
    setInput('');
    saveKeywords(updated);
  }

  function handleRemove(kw) {
    const updated = keywords.filter(k => k !== kw);
    saveKeywords(updated);
  }

  function handleKeyDown(e) {
    if (e.key === 'Enter') { e.preventDefault(); handleAdd(); }
  }

  return (
    <div className="p-6 max-w-3xl mx-auto">

      {/* Header */}
      <div className="mb-6">
        <h1 className="text-xl font-bold text-text-primary">Estado de Cuenta</h1>
        <p className="text-text-muted text-sm mt-1">
          Palabras y frases que activan la consulta automática de estado de
          cuenta cuando un usuario las escribe o dicta en WhatsApp.
        </p>
      </div>

      {/* Status feedback */}
      {status && (
        <div className={clsx(
          'mb-4 flex items-center gap-2 px-4 py-3 rounded-xl text-sm border',
          status.ok
            ? 'bg-lime-50 text-lime-700 border-lime-200'
            : 'bg-red-50 text-red-600 border-red-200'
        )}>
          {status.msg}
        </div>
      )}

      {/* Keywords activas */}
      <div className="bg-surface-card border border-surface-border rounded-2xl p-5 mb-4">
        <div className="flex items-center justify-between mb-3">
          <h2 className="text-sm font-semibold text-text-primary">Keywords activas</h2>
          <button
            onClick={loadKeywords}
            disabled={loading}
            className="flex items-center gap-1 text-xs px-2.5 py-1.5 rounded-lg bg-surface-hover border border-surface-border text-text-secondary hover:text-text-primary transition-colors"
          >
            <RefreshCw className={clsx('w-3 h-3', loading && 'animate-spin')} />
            Recargar
          </button>
        </div>

        {loading ? (
          <div className="flex justify-center py-6">
            <div className="w-6 h-6 border-2 border-lime-200 border-t-lime-500 rounded-full animate-spin" />
          </div>
        ) : keywords.length === 0 ? (
          <p className="text-text-muted text-sm text-center py-4">
            No hay palabras clave configuradas
          </p>
        ) : (
          <div className="flex flex-wrap gap-2">
            {keywords.map(kw => (
              <span
                key={kw}
                className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full text-xs bg-lime-50 text-lime-800 border border-lime-200"
              >
                {kw}
                <button
                  onClick={() => handleRemove(kw)}
                  disabled={saving}
                  className="ml-0.5 text-lime-500 hover:text-red-500 transition-colors disabled:opacity-40"
                  aria-label={`Eliminar "${kw}"`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        )}
      </div>

      {/* Agregar keyword */}
      <div className="bg-surface-card border border-surface-border rounded-2xl p-5 mb-4">
        <h2 className="text-sm font-semibold text-text-primary mb-3">Agregar keyword</h2>
        <div className="flex gap-2">
          <input
            type="text"
            value={input}
            onChange={e => setInput(e.target.value)}
            onKeyDown={handleKeyDown}
            placeholder='Ej: "cuánto debo" o "mis cuotas"'
            maxLength={100}
            className="flex-1 px-3 py-2 text-sm bg-surface border border-surface-border rounded-xl text-text-primary placeholder-text-muted focus:outline-none focus:ring-2 focus:ring-lime-400"
          />
          <button
            onClick={handleAdd}
            disabled={saving || !input.trim()}
            className="flex items-center gap-1.5 px-4 py-2 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 text-white text-sm font-medium rounded-xl transition-colors"
          >
            {saving
              ? <div className="w-4 h-4 border-2 border-white/40 border-t-white rounded-full animate-spin" />
              : <Plus className="w-4 h-4" />
            }
            Agregar
          </button>
        </div>
      </div>

      {/* Footer informativo */}
      <p className="text-text-muted text-xs text-center">
        El bot detecta estas frases con tolerancia a errores de escritura y voz.
      </p>
    </div>
  );
}
