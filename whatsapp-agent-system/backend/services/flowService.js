// services/flowService.js
// ─────────────────────────────────────────────────────────────────────────────
// VERSIÓN 2.0 — Cambios respecto a v1:
//   • Clasificación semántica de intención (reemplaza isPrestamosIntent con
//     keywords) → ahora captura "rendimiento de ahorro", "¿qué me dan?", etc.
//   • Soporte explícito para flujo de AHORRO además de préstamos.
//   • Prompt del flujo ampliado para incluir información de ahorro voluntario.
//   • Caché de intención por conversación para evitar llamadas redundantes a OpenAI.
//   • Fallback a keywords cuando OpenAI no está disponible (sin romper el flujo).
//   • clearState exportado correctamente (sin cambios — retro-compatible).
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const { db }  = require('../models/database');
const OpenAI  = require('openai');

const OPENAI_TIMEOUT_MS = 15000;

// ─── Cliente OpenAI ───────────────────────────────────────────────────────────
let _openaiClient = null;
function getOpenAI() {
  if (!_openaiClient) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return null;
    _openaiClient = new OpenAI({ apiKey });
  }
  return _openaiClient;
}

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Timeout (${ms}ms)`)), ms)
    ),
  ]);
}

// ─── DB helpers ──────────────────────────────────────────────────────────────
function getLoanConfigText() {
  try {
    const row = db.prepare('SELECT content FROM loan_config LIMIT 1').get();
    return row?.content || '';
  } catch (e) {
    return '';
  }
}

function setLoanConfigText(content) {
  try {
    const row = db.prepare('SELECT id FROM loan_config LIMIT 1').get();
    if (row) {
      db.prepare(`UPDATE loan_config SET content=?, updated_at=datetime('now') WHERE id=?`)
        .run(content, row.id);
    } else {
      db.prepare('INSERT INTO loan_config (content) VALUES (?)').run(content);
    }
    return true;
  } catch (e) {
    console.error('[flow] Error guardando loan_config:', e.message);
    return false;
  }
}

// ─── Estado persistente de conversación ──────────────────────────────────────
function getState(conversationId) {
  const row = db.prepare('SELECT * FROM conversation_state WHERE conversation_id=?').get(conversationId);
  if (!row) return null;
  return { flow: row.flow, step: row.step, data: JSON.parse(row.data) };
}

function setState(conversationId, flow, step, data = {}) {
  const existing = db.prepare('SELECT id FROM conversation_state WHERE conversation_id=?').get(conversationId);
  if (existing) {
    db.prepare(`UPDATE conversation_state SET flow=?, step=?, data=?, updated_at=datetime('now') WHERE conversation_id=?`)
      .run(flow, step, JSON.stringify(data), conversationId);
  } else {
    db.prepare('INSERT INTO conversation_state (conversation_id, flow, step, data) VALUES (?,?,?,?)')
      .run(conversationId, flow, step, JSON.stringify(data));
  }
}

function clearState(conversationId) {
  db.prepare('DELETE FROM conversation_state WHERE conversation_id=?').run(conversationId);
}

// ─────────────────────────────────────────────────────────────────────────────
// CLASIFICACIÓN SEMÁNTICA DE INTENCIÓN
// ─────────────────────────────────────────────────────────────────────────────
//
// PROBLEMA ORIGINAL: isPrestamosIntent() usaba ~20 keywords exactas.
// Una pregunta como "¿cuánto me dan de rendimiento si ahorro?" no contiene
// ninguna keyword → el flujo nunca se activaba → escalaba al asesor.
//
// SOLUCIÓN: Clasificar con OpenAI usando un prompt de clasificación rápido
// (max_tokens=5, temperatura=0) con fallback a keywords si OpenAI no responde.
//
// Categorías:
//   "prestamos" → flujo de información sobre préstamos / montos / tasas
//   "ahorro"    → flujo de información sobre ahorro voluntario / rendimiento
//   "otro"      → pasa al FAQ/RAG sin activar este flujo
//
// ─────────────────────────────────────────────────────────────────────────────

// Keywords de EXCLUSIÓN — estas preguntas tienen respuesta en FAQ/RAG
// y no deben procesarse aquí para evitar respuestas inventadas.
const EXCLUSION_KEYWORDS = [
  'requisito', 'requisitos', 'documentacion', 'documentación',
  'donde entrego', 'dónde entrego', 'donde presento',
  'como solicito', 'cómo solicito', 'como pido', 'cómo pido',
  'proceso', 'tramite', 'trámite', 'pasos',
  'liquidar', 'pagar prestamo', 'pagar préstamo',
  'no autorizaron', 'no han autorizado',
  'aval', 'quien firma', 'quién firma',
  'app', 'sutiapp', 'solicitud', 'ya envié',
  'reestructurar', 'reestructura',
  'doble descuento', 'doble cobro',
  'reembolso', 'devolucion', 'devolución',
  'sutiexpress', 'caja chica', 'caja de ahorro',
  'adelanto de nomina', 'adelanto de nómina',
  'informacion sobre', 'información sobre',
  'darme informacion', 'darme información',
  'info sobre', 'cuéntame sobre', 'cuentame sobre',
  // ── Consultas de adquisición/elegibilidad — van al RAG, no al flujo ──
  'comprar', 'adquirir', 'adquisicion', 'adquisición',
  'vehiculo', 'vehículo', 'carro', 'coche', 'auto ', 'automovil', 'automóvil',
  'es verdad que', 'es cierto que',
  'me comentaron', 'me comentó', 'me dijeron', 'me dijo',
  'puedo solicitar', 'se puede solicitar', 'puedo pedir',
  'tengo que esperar', 'hay que esperar',
  'puedo acceder', 'se puede acceder', 'como accedo', 'cómo accedo',
  'como aplico', 'cómo aplico', 'como entro', 'cómo entro',
];

// Keywords de ACTIVACIÓN para préstamos (fallback sin OpenAI)
const PRESTAMO_KEYWORDS_FALLBACK = [
  'préstamo', 'prestamo', 'cuánto me prestan', 'cuanto me prestan',
  'cuánto puedo pedir', 'fondos disponibles', 'tipos de prestamo',
  'montos de prestamo', 'tasas de prestamo', 'cuánto me pueden prestar',
];

// Keywords de ACTIVACIÓN para ahorro (fallback sin OpenAI)
const AHORRO_KEYWORDS_FALLBACK = [
  'ahorro', 'ahorro voluntario', 'ahorrar', 'puedo ahorrar',
  'rendimiento', 'tasa de interés', 'tasa de interes',
  'cuánto me dan', 'cuanto me dan',
  'cuánto gano', 'cuanto gano', 'intereses', 'ganancia',
  'cuánto crezco', 'cuanto puedo ahorrar', 'cuánto puedo ahorrar',
  'si ahorro', 'me dan de rendimiento', 'rendimiento de ahorro',
];

/**
 * classifyIntent(text) → 'prestamos' | 'ahorro' | 'otro'
 *
 * Primero aplica exclusiones por keywords (O(n) local, sin costo).
 * Luego llama a OpenAI con un prompt mínimo.
 * Si OpenAI falla → fallback a keywords de activación.
 */
async function classifyIntent(text) {
  const t = text.toLowerCase().trim();

  // 1. Exclusiones rápidas — nunca pasan por este flujo
  if (EXCLUSION_KEYWORDS.some(kw => t.includes(kw))) {
    return 'otro';
  }

  // 2. Clasificación semántica con OpenAI
  const ai = getOpenAI();
  if (ai) {
    try {
      const call = ai.chat.completions.create({
        model:       'gpt-4o-mini',
        max_tokens:  5,
        temperature: 0,
        messages: [
          {
            role: 'system',
            content:
              'Clasifica el mensaje del usuario en UNA sola palabra:\n' +
              '- "prestamos" → SOLO si pregunta por montos, tasas o plazos de préstamos\n' +
              '- "ahorro"    → SOLO si pregunta por rendimiento, tasa, ganancia o plazos de ahorro voluntario\n' +
              '- "otro"      → cualquier otra cosa, incluyendo:\n' +
              '  • preguntas de sí/no sobre si existe o aplica un programa\n' +
              '  • preguntas sobre cómo solicitar, acceder o inscribirse a un programa\n' +
              '  • preguntas sobre requisitos, documentos o procedimientos\n' +
              '  • preguntas sobre compra de bienes (carros, electrodomésticos, etc.)\n' +
              '  • verificaciones de información que le comentó un compañero\n' +
              '  • saludos, quejas o cualquier tema que no sea montos/tasas/plazos\n' +
              'Responde ÚNICAMENTE la palabra, sin puntuación.',
          },
          { role: 'user', content: text },
        ],
      });
      const response = await withTimeout(call, 5000); // timeout corto: clasificación rápida
      const intent   = response.choices[0].message.content.trim().toLowerCase();

      if (intent === 'prestamos' || intent === 'ahorro') {
        // Si el mensaje menciona un programa específico, este flujo no debe secuestrarlo.
        if (EXCLUSION_KEYWORDS.some(kw => t.includes(kw))) {
          return 'otro';
        }
        console.log(`[flow] 🧠 Intención clasificada por OpenAI: "${intent}"`);
        return intent;
      }
      return 'otro';

    } catch (err) {
      console.warn(`[flow] Clasificación OpenAI falló (${err.message}) → fallback keywords`);
    }
  }

  // 3. Fallback a keywords cuando OpenAI no está disponible
  if (PRESTAMO_KEYWORDS_FALLBACK.some(kw => t.includes(kw))) {
    console.log('[flow] 🔑 Intención por keywords: "prestamos"');
    return 'prestamos';
  }
  if (AHORRO_KEYWORDS_FALLBACK.some(kw => t.includes(kw))) {
    console.log('[flow] 🔑 Intención por keywords: "ahorro"');
    return 'ahorro';
  }

  return 'otro';
}

// ─────────────────────────────────────────────────────────────────────────────
// LLAMADA A OPENAI — motor de respuesta del flujo
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Construye el system prompt según el tipo de flujo activo.
 * Si el loanText contiene tanto información de préstamos como de ahorro,
 * ambos prompts extraen lo relevante del mismo documento.
 */
function buildSystemPrompt(loanText, flowType) {
  const base =
    `Eres un asistente de atención al cliente de SUTISSSTESON.\n\n` +
    `REGLAS ESTRICTAS:\n` +
    `1. SOLO usa información del documento proporcionado. NUNCA inventes ni supongas.\n` +
    `2. Si la pregunta NO es sobre montos, tasas, plazos, rendimientos o beneficios de préstamos/ahorro: responde EXACTAMENTE "NO_SCOPE"\n` +
    `   Ejemplos de NO_SCOPE: quejas, descuentos incorrectos, problemas de nómina, trámites, requisitos, documentación.\n` +
    `3. Responde siempre en español, de forma amigable y concisa.\n` +
    `4. Haz UNA pregunta a la vez cuando necesites datos del usuario.\n\n`;

  const instruccion =
    `ANTES DE RESPONDER:\n` +
    `1. Identifica el tipo de pregunta: ¿es de sí/no?, ¿pide un dato concreto?, ¿pide un proceso?\n` +
    `2. Si es pregunta de sí/no o confirmación → empieza con "Sí" o "No", luego explica.\n` +
    `3. Nunca respondas con un fragmento de oración. No empieces con "Después de", ` +
    `"Porque", "Ya que", "A partir de", "Una vez que" ni ninguna conjunción sin contexto previo.\n` +
    `4. Si el documento no tiene la información exacta → responde exactamente: NO_SCOPE\n\n`;

  if (flowType === 'ahorro') {
    return (
      base +
      instruccion +
      `Tu función es informar sobre el programa de AHORRO VOLUNTARIO:\n` +
      `rendimiento, tasas de interés, plazos, montos mínimos y beneficios.\n` +
      `Interpreta sinónimos: "rendimiento", "tasa", "interés", "ganancia", "cuánto me dan"\n` +
      `pueden referirse al mismo concepto. Responde aunque estén formuladas diferente.\n` +
      `DOCUMENTO:\n${loanText}`
    );
  }

  // flowType === 'prestamos'
  return (
    base +
    instruccion +
    `Tu función es informar sobre PRÉSTAMOS: montos, tasas y plazos disponibles.\n` +
    `Conversa de forma natural: primero pregunta el sindicato, luego la categoría.\n` +
    `Cuando tengas ambos datos, entrega solo la información de esa combinación.\n` +
    `Si el sindicato o categoría no aparece en el documento, dilo claramente.\n` +
    `NO menciones otras oficinas ni recomiendes acudir a otros lugares.\n\n` +
    `DOCUMENTO:\n${loanText}`
  );
}

async function callOpenAI(loanText, history, userMessage, flowType = 'prestamos') {
  const ai = getOpenAI();
  if (!ai) return null;

  const messages = [
    { role: 'system', content: buildSystemPrompt(loanText, flowType) },
    ...history,
    { role: 'user', content: userMessage },
  ];

  try {
    const call = ai.chat.completions.create({
      model:       'gpt-4o-mini',
      max_tokens:  600,
      temperature: 0.3,
      messages,
    });
    const response = await withTimeout(call, OPENAI_TIMEOUT_MS);
    return response.choices[0].message.content.trim();
  } catch (err) {
    console.error('[flow] OpenAI error:', err.message);
    return null;
  }
}

// ─────────────────────────────────────────────────────────────────────────────
// MOTOR DEL FLUJO
// ─────────────────────────────────────────────────────────────────────────────
//
// Retorna: { handled: true,  reply: string } → flujo tomó el mensaje
//          { handled: false }                → pasa al FAQ/RAG
//
// ─────────────────────────────────────────────────────────────────────────────

async function handleFlow(conv, text) {
  const loanText = getLoanConfigText();

  // Sin documento configurado el flujo no actúa
  if (!loanText.trim()) return { handled: false };

  const state = getState(conv.id);

  if (state && (state.flow === 'prestamos' || state.flow === 'ahorro')) {
    // Verificación rápida: si el mensaje es queja, salir del flujo sin llamar OpenAI
    const QUEJA_KW = ["descontaron","descuento","devuelvan","devolver","reintegren","reintegro","queja","problema","incorrecto","mal cobro","cobro doble","nómina","nomina","salario","sueldo","no me pagaron","me quitaron","reclamo","reclamación","reclamar","inconform"];
    if (QUEJA_KW.some(kw => text.toLowerCase().includes(kw))) {
      clearState(conv.id);
      console.log(`[flow] Queja detectada → saliendo del flujo conv #${conv.id}`);
      return { handled: false };
    }
    const history  = state.data.history || [];
    const flowType = state.flow;

    history.push({ role: 'user', content: text });

    const reply = await callOpenAI(loanText, history.slice(0, -1), text, flowType);

    if (!reply || reply.trim() === 'NO_SCOPE') {
      clearState(conv.id);
      console.log(`[flow] NO_SCOPE en flujo "${flowType}" → pasando a FAQ/RAG`);
      return { handled: false };
    }

    // Heurística de fragmento sintáctico: detecta respuestas sin contexto propio
    const FRAGMENT_STARTERS = [
      'después de', 'despues de', 'porque ', 'ya que ', 'aunque ',
      'a partir de', 'una vez que', 'siempre que', 'tras ', 'durante ',
      'mediante ', 'sin embargo', 'no obstante', 'por lo tanto',
    ];
    if (FRAGMENT_STARTERS.some(s => reply.toLowerCase().startsWith(s))) {
      clearState(conv.id);
      console.log(`[flow] Fragmento detectado → pasando a FAQ/RAG`);
      return { handled: false };
    }

    history.push({ role: 'assistant', content: reply });
    setState(conv.id, flowType, 'chatting', { history: history.slice(-10) });
    return { handled: true, reply };
  }

  // ── B. Detectar nueva intención ─────────────────────────────────────────
  const intent = await classifyIntent(text);

  if (intent === 'otro') return { handled: false };

  // Iniciar flujo (prestamos o ahorro)
  const firstReply = await callOpenAI(loanText, [], text, intent);

  if (!firstReply || firstReply.trim() === 'NO_SCOPE') {
    console.log(`[flow] NO_SCOPE en primer turno "${intent}" → pasando a FAQ/RAG`);
    return { handled: false };
  }

  // Heurística de fragmento sintáctico también en primer turno
  const FRAGMENT_STARTERS_FIRST = [
    'después de', 'despues de', 'porque ', 'ya que ', 'aunque ',
    'a partir de', 'una vez que', 'siempre que', 'tras ', 'durante ',
    'mediante ', 'sin embargo', 'no obstante', 'por lo tanto',
  ];
  if (FRAGMENT_STARTERS_FIRST.some(s => firstReply.toLowerCase().startsWith(s))) {
    console.log(`[flow] Fragmento en primer turno "${intent}" → pasando a FAQ/RAG`);
    return { handled: false };
  }

  setState(conv.id, intent, 'chatting', {
    history: [
      { role: 'user',      content: text       },
      { role: 'assistant', content: firstReply },
    ],
  });

  console.log(`[flow] ✅ Flujo "${intent}" iniciado — conv #${conv.id}`);
  return { handled: true, reply: firstReply };
}

// ─── EXPORTS ──────────────────────────────────────────────────────────────────
module.exports = {
  handleFlow,
  clearState,
  getState,
  getLoanConfigText,
  setLoanConfigText,
  // Exportados para testing
  classifyIntent,
  buildSystemPrompt,
  EXCLUSION_KEYWORDS,
  PRESTAMO_KEYWORDS_FALLBACK,
  AHORRO_KEYWORDS_FALLBACK,
};
