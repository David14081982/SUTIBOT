// src/pages/Prestamos.jsx
import React, { useState, useEffect } from 'react';
import API from '../lib/api';
import { Save, DollarSign, Info, CheckCircle, AlertCircle, RefreshCw } from 'lucide-react';

const PLACEHOLDER = `Escribe o pega aquí el texto completo con la información de préstamos.

El bot leerá este texto para responder de forma natural cuando un usuario pregunte sobre préstamos.

Ejemplo de formato:
---
PRÉSTAMOS SINDICATO SUTISSSTESON:
Si tu categoría es Base puedes acceder al fondo Caja de Ahorro con monto máximo 30000, tasa quincenal del 0.02, plazo de 24 quincenas.
Si tu categoría es Eventual puedes acceder al fondo Caja de Ahorro con monto máximo 20000, tasa quincenal del 0.02, plazo de 12 quincenas.
...
---

Puedes pegar el texto directamente desde un documento Word o cualquier fuente.`;

export default function Prestamos() {
  const [content, setContent]   = useState('');
  const [original, setOriginal] = useState('');
  const [saving, setSaving]     = useState(false);
  const [loading, setLoading]   = useState(true);
  const [status, setStatus]     = useState(null); // { type: 'success'|'error', msg }

  async function load() {
    setLoading(true);
    try {
      const res = await API.get('/loan-config');
      setContent(res.data.content || '');
      setOriginal(res.data.content || '');
    } catch(e) {
      setStatus({ type: 'error', msg: 'Error al cargar la configuración' });
    } finally {
      setLoading(false);
    }
  }

  useEffect(() => { load(); }, []);

  async function handleSave() {
    setSaving(true);
    setStatus(null);
    try {
      await API.put('/loan-config', { content });
      setOriginal(content);
      setStatus({ type: 'success', msg: 'Configuración guardada. El bot usará este texto en la próxima consulta.' });
    } catch(e) {
      setStatus({ type: 'error', msg: e.response?.data?.error || 'Error al guardar' });
    } finally {
      setSaving(false);
    }
  }

  function handleDiscard() {
    setContent(original);
    setStatus(null);
  }

  const hasChanges = content !== original;
  const wordCount  = content.trim() ? content.trim().split(/\s+/).length : 0;

  return (
    <div className="p-6 max-w-4xl mx-auto">
      {/* Header */}
      <div className="flex items-start justify-between mb-6">
        <div>
          <div className="flex items-center gap-3 mb-1">
            <div className="w-9 h-9 rounded-xl bg-lime-50 flex items-center justify-center">
              <DollarSign className="w-5 h-5 text-lime-600" />
            </div>
            <h1 className="text-xl font-bold text-text-primary">Configuración de Préstamos</h1>
          </div>
          <p className="text-text-muted text-sm ml-12">
            El bot leerá este texto para responder preguntas sobre préstamos de forma natural.
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasChanges && (
            <button onClick={handleDiscard}
              className="px-4 py-2 bg-surface-card border border-surface-border hover:bg-surface-hover text-text-secondary text-sm rounded-xl transition-colors">
              Descartar
            </button>
          )}
          <button onClick={handleSave} disabled={saving || !hasChanges}
            className="flex items-center gap-2 px-4 py-2 bg-lime-500 hover:bg-lime-600 disabled:opacity-50 disabled:cursor-not-allowed text-white text-sm font-medium rounded-xl transition-colors">
            {saving
              ? <><RefreshCw className="w-4 h-4 animate-spin" /> Guardando...</>
              : <><Save className="w-4 h-4" /> Guardar</>}
          </button>
        </div>
      </div>

      {/* Alerta de estado */}
      {status && (
        <div className={`flex items-start gap-3 rounded-xl p-4 mb-5 border ${
          status.type === 'success'
            ? 'bg-lime-50 border-lime-200 text-lime-700'
            : 'bg-red-50 border-red-200 text-red-700'
        }`}>
          {status.type === 'success'
            ? <CheckCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />
            : <AlertCircle className="w-5 h-5 flex-shrink-0 mt-0.5" />}
          <p className="text-sm">{status.msg}</p>
        </div>
      )}

      {/* Aviso informativo */}
      <div className="flex items-start gap-3 bg-blue-50 border border-blue-200 rounded-xl p-4 mb-5">
        <Info className="w-5 h-5 text-blue-500 flex-shrink-0 mt-0.5" />
        <div className="text-sm text-blue-700 space-y-1">
          <p className="font-medium">¿Cómo funciona?</p>
          <p>Cuando un usuario pregunte por préstamos, el bot iniciará una conversación natural para conocer su sindicato y categoría, y le entregará la información exacta de este texto.</p>
          <p>Puedes pegar el texto directamente desde Word, PDF o cualquier documento. No es necesario un formato especial.</p>
        </div>
      </div>

      {/* Editor de texto */}
      <div className="bg-surface-card border border-surface-border rounded-2xl overflow-hidden">
        <div className="flex items-center justify-between px-5 py-3 border-b border-surface-border bg-surface">
          <span className="text-sm font-medium text-text-secondary">Texto de información de préstamos</span>
          <span className="text-xs text-text-muted">
            {loading ? 'Cargando...' : `${wordCount.toLocaleString()} palabras · ${content.length.toLocaleString()} caracteres`}
          </span>
        </div>
        {loading ? (
          <div className="flex items-center justify-center py-20">
            <RefreshCw className="w-6 h-6 text-text-muted animate-spin" />
          </div>
        ) : (
          <textarea
            value={content}
            onChange={e => { setContent(e.target.value); setStatus(null); }}
            placeholder={PLACEHOLDER}
            rows={22}
            className="w-full px-5 py-4 text-sm text-text-primary placeholder-text-muted bg-transparent resize-none focus:outline-none font-mono leading-relaxed"
          />
        )}
      </div>

      {/* Indicador de cambios sin guardar */}
      {hasChanges && (
        <p className="text-xs text-amber-600 mt-3 flex items-center gap-1.5">
          <span className="w-1.5 h-1.5 rounded-full bg-amber-500 inline-block" />
          Tienes cambios sin guardar
        </p>
      )}
    </div>
  );
}
