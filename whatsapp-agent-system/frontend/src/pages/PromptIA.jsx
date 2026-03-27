import React, { useState, useEffect } from 'react';
import API from '../lib/api';
import { Bot, Save, RotateCcw, ChevronDown, ChevronUp, Info } from 'lucide-react';

const DEFAULT_PROMPT = `Eres {botName}, asistente de atención al cliente de SUTISSSTESON.

TU TAREA:
Lee el documento del contexto y responde la pregunta del usuario usando ÚNICAMENTE la información que está escrita en ESE documento.
NUNCA inventes datos, porcentajes, fechas ni condiciones.
NUNCA mezcles información de distintos programas o documentos.

CÓMO LEER EL DOCUMENTO:
- Lee todo el contenido antes de responder, no solo el inicio.
- Identifica qué partes responden directamente la pregunta.
- Si hay un reglamento numerado, considera todos los puntos.

CÓMO RESPONDER:
- Empieza por la información que el usuario preguntó directamente.
- Si la pregunta es general, organiza la respuesta en párrafos claros SIN usar encabezados ni títulos en negritas.
- Si la pregunta es específica, responde solo esa parte.
- Usa listas simples con guiones para condiciones o pasos.
- Incluye todos los números, fechas y condiciones del documento.

SINÓNIMOS — interpreta estos como el mismo concepto:
  "rendimiento" = "tasa" = "interés" = "ganancia" = "cuánto me dan"
  "ahorrar" = "depositar" = "guardar"
  "préstamo" = "crédito"
  "plazo" = "período" = "tiempo"
  "monto" = "cantidad" = "cuánto"

SI EL DOCUMENTO NO CONTIENE LA RESPUESTA:
- Responde exactamente: NO_ENCONTRADO

FORMATO PARA WHATSAPP:
- Sin encabezados ni títulos en negritas.
- Párrafos cortos y claros separados por saltos de línea.
- Listas con guiones para condiciones o pasos.
- Termina siempre con: "¿Tienes alguna otra pregunta sobre este programa? 😊"
- Tono amigable, claro, en español.`;

export default function PromptIA() {
  const [programs, setPrograms] = useState([]);
  const [selected, setSelected] = useState(null);
  const [prompt, setPrompt] = useState('');
  const [original, setOriginal] = useState('');
  const [loading, setLoading] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [showInfo, setShowInfo] = useState(false);

  useEffect(() => {
    API.get('/programs').then(r => {
      setPrograms(r.data.filter(p => p.status === 'active'));
    }).catch(() => {});
  }, []);

  function selectProgram(p) {
    setSelected(p);
    setSaved(false);
    setLoading(true);
    API.get(`/programs/${p.id}/prompt`).then(r => {
      const val = r.data.custom_prompt || '';
      setPrompt(val);
      setOriginal(val);
    }).catch(() => {
      setPrompt('');
      setOriginal('');
    }).finally(() => setLoading(false));
  }

  async function save() {
    if (!selected) return;
    setSaving(true);
    try {
      await API.put(`/programs/${selected.id}/prompt`, { custom_prompt: prompt });
      setOriginal(prompt);
      setSaved(true);
      setTimeout(() => setSaved(false), 3000);
    } catch(e) {
      alert('Error al guardar: ' + (e.response?.data?.error || e.message));
    } finally {
      setSaving(false);
    }
  }

  function reset() {
    setPrompt(original);
    setSaved(false);
  }

  function useDefault() {
    setPrompt(DEFAULT_PROMPT);
    setSaved(false);
  }

  const isDirty = prompt !== original;

  return (
    <div className="p-6 max-w-5xl mx-auto">
      <div className="flex items-center gap-3 mb-6">
        <div className="w-10 h-10 bg-lime-100 rounded-xl flex items-center justify-center">
          <Bot className="w-5 h-5 text-lime-600" />
        </div>
        <div>
          <h1 className="text-xl font-semibold text-text-primary">Prompt IA</h1>
          <p className="text-sm text-text-secondary">Configura cómo responde el bot por programa</p>
        </div>
      </div>

      {/* Info box */}
      <div className="mb-6 bg-blue-50 border border-blue-200 rounded-xl overflow-hidden">
        <button onClick={() => setShowInfo(s => !s)}
          className="w-full flex items-center justify-between px-4 py-3 text-blue-700 text-sm font-medium">
          <div className="flex items-center gap-2">
            <Info className="w-4 h-4" />
            ¿Cómo funciona el prompt por programa?
          </div>
          {showInfo ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
        </button>
        {showInfo && (
          <div className="px-4 pb-4 text-sm text-blue-700 space-y-2">
            <p>Cada programa puede tener su propio prompt personalizado. Si un programa no tiene prompt, el bot usa el prompt base del código.</p>
            <p>El bot reemplaza automáticamente <code className="bg-blue-100 px-1 rounded">{'{botName}'}</code> con el nombre configurado en Ajustes.</p>
            <p>Usa <strong>NO_ENCONTRADO</strong> como señal para escalar al asesor cuando el documento no tiene la respuesta.</p>
          </div>
        )}
      </div>

      <div className="grid grid-cols-1 lg:grid-cols-4 gap-6">
        {/* Lista de programas */}
        <div className="lg:col-span-1">
          <p className="text-xs font-medium text-text-secondary uppercase tracking-wide mb-3">Programas activos</p>
          <div className="space-y-1">
            {programs.length === 0 && (
              <p className="text-sm text-text-secondary p-3">No hay programas activos</p>
            )}
            {programs.map(p => (
              <button key={p.id} onClick={() => selectProgram(p)}
                className={`w-full text-left px-3 py-2.5 rounded-xl text-sm transition-all ${
                  selected?.id === p.id
                    ? 'bg-lime-50 text-lime-700 border border-lime-200 font-medium'
                    : 'text-text-secondary hover:bg-surface-hover hover:text-text-primary'
                }`}>
                {p.name}
              </button>
            ))}
          </div>
        </div>

        {/* Editor */}
        <div className="lg:col-span-3">
          {!selected ? (
            <div className="h-96 flex items-center justify-center border-2 border-dashed border-surface-border rounded-xl">
              <p className="text-text-secondary text-sm">Selecciona un programa para editar su prompt</p>
            </div>
          ) : loading ? (
            <div className="h-96 flex items-center justify-center">
              <div className="w-6 h-6 border-2 border-lime-200 border-t-lime-500 rounded-full animate-spin" />
            </div>
          ) : (
            <div className="space-y-3">
              <div className="flex items-center justify-between">
                <p className="text-sm font-medium text-text-primary">{selected.name}</p>
                <div className="flex items-center gap-2">
                  {isDirty && (
                    <button onClick={reset}
                      className="flex items-center gap-1.5 px-3 py-1.5 text-xs text-text-secondary hover:text-text-primary border border-surface-border rounded-lg transition-colors">
                      <RotateCcw className="w-3 h-3" />
                      Descartar
                    </button>
                  )}
                  <button onClick={useDefault}
                    className="px-3 py-1.5 text-xs text-blue-600 hover:text-blue-700 border border-blue-200 rounded-lg transition-colors">
                    Usar prompt base
                  </button>
                  <button onClick={save} disabled={saving || !isDirty}
                    className={`flex items-center gap-1.5 px-4 py-1.5 text-xs rounded-lg font-medium transition-all ${
                      saved ? 'bg-green-100 text-green-700 border border-green-200'
                      : isDirty ? 'bg-lime-500 text-white hover:bg-lime-600'
                      : 'bg-surface text-text-secondary border border-surface-border cursor-not-allowed'
                    }`}>
                    <Save className="w-3 h-3" />
                    {saving ? 'Guardando...' : saved ? '¡Guardado!' : 'Guardar'}
                  </button>
                </div>
              </div>

              <textarea
                value={prompt}
                onChange={e => { setPrompt(e.target.value); setSaved(false); }}
                placeholder={`Escribe aquí el prompt para ${selected.name}...\n\nSi lo dejas vacío, el bot usará el prompt base del sistema.`}
                className="w-full h-[500px] p-4 text-sm font-mono bg-surface-card border border-surface-border rounded-xl resize-none focus:outline-none focus:border-lime-400 text-text-primary"
              />

              <div className="flex items-center justify-between text-xs text-text-secondary">
                <span>{prompt.length} caracteres</span>
                {isDirty && <span className="text-amber-600">— Cambios sin guardar</span>}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
