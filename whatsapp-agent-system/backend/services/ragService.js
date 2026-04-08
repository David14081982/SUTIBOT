// services/ragService.js
// ─────────────────────────────────────────────────────────────────────────────
// VERSIÓN 4.0 — El insight correcto:
//
//   PROBLEMA RAÍZ REAL (visto en producción):
//   Los programas tienen 0 fragmentos ("0 fragmentos" en la UI).
//   Sin embeddings el sistema usa Modo B (full-text) que toma TODOS los
//   documentos de TODOS los programas, los mezcla y el modelo no sabe
//   de cuál hablar → respuestas cruzadas o inventadas.
//
//   INSIGHT DEL USUARIO:
//   "¿No es más fácil hacer que el bot busque en la base de conocimiento
//    por nombre donde debe buscar la información?"
//   → CORRECTO. El nombre del programa ("PRÉSTAMO DE CAJA CHICA",
//     "Ahorro Voluntario", etc.) es el índice natural perfecto.
//
//   SOLUCIÓN v4 — BÚSQUEDA POR NOMBRE DE PROGRAMA (Modo 0):
//   Antes de cualquier embedding o full-text, matchear el programa
//   cuyo nombre sea más similar a la pregunta del usuario.
//   Si hay match → leer SOLO ese documento → responder con precisión.
//   Si no hay match → continuar con Modo A (embeddings) y Modo B (fallback).
//
//   RESULTADO:
//   "Dame info de caja chica" → match "PRÉSTAMO DE CAJA CHICA"
//     → lee solo ese doc → responde correctamente.
//   "Ahorro voluntario" → match "Ahorro Voluntario"
//     → lee solo ese doc → responde correctamente.
//   "¿cómo están?" → sin match → Modo A → Modo B → escala si no hay info.
//
//   VENTAJAS:
//   • Funciona aunque haya 0 fragmentos (no necesita embeddings pre-calculados)
//   • Cero llamadas extra a OpenAI para el match (fuzzy local O(n))
//   • Cuando SÍ haya embeddings, los usa como mejora adicional
//   • El gate de relevancia (v3) se mantiene como segunda línea de defensa
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const fs   = require('fs');
const path = require('path');
const { db } = require('../models/database');

// ─── Cliente OpenAI ───────────────────────────────────────────────────────────
let _openaiClient = null;

function getOpenAIClient() {
  if (_openaiClient) return _openaiClient;
  const apiKey = process.env.OPENAI_API_KEY;
  if (!apiKey) return null;
  try {
    const OpenAI = require('openai');
    _openaiClient = new OpenAI({ apiKey });
    return _openaiClient;
  } catch (e) {
    console.warn('[RAG] openai no disponible:', e.message);
    return null;
  }
}

const OPENAI_TIMEOUT_MS = 12000;

function withTimeout(promise, ms) {
  return Promise.race([
    promise,
    new Promise((_, reject) =>
      setTimeout(() => reject(new Error(`Timeout ${ms}ms`)), ms)
    ),
  ]);
}

// ─── 1. CHUNKING ──────────────────────────────────────────────────────────────
function chunkText(text, chunkSize = 500, overlap = 50) {
  if (!text || text.trim().length === 0) return [];
  const normalized = text.replace(/\r\n/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
  const paragraphs = normalized.split(/\n\n+/);
  const chunks = [];
  let current = '';
  for (const para of paragraphs) {
    const candidate = current ? current + '\n\n' + para : para;
    if (candidate.length <= chunkSize) {
      current = candidate;
    } else {
      if (current.trim()) chunks.push(current.trim());
      if (para.length > chunkSize) {
        const sentences = para.split(/(?<=[.!?¿¡])\s+/);
        let sentChunk = '';
        for (const sent of sentences) {
          if ((sentChunk + ' ' + sent).length <= chunkSize) {
            sentChunk = sentChunk ? sentChunk + ' ' + sent : sent;
          } else {
            if (sentChunk.trim()) chunks.push(sentChunk.trim());
            sentChunk = sent;
          }
        }
        current = sentChunk;
      } else {
        current = para;
      }
    }
  }
  if (current.trim()) chunks.push(current.trim());
  if (overlap > 0 && chunks.length > 1) {
    return chunks.map((chunk, i) => {
      if (i === 0) return chunk;
      return chunks[i - 1].slice(-overlap) + ' ' + chunk;
    });
  }
  return chunks;
}

// ─── 2. EMBEDDINGS ───────────────────────────────────────────────────────────
async function getEmbedding(text) {
  const ai = getOpenAIClient();
  if (!ai) return null;
  try {
    const call = ai.embeddings.create({
      model: 'text-embedding-3-small',
      input: text.slice(0, 8000),
    });
    const response = await withTimeout(call, OPENAI_TIMEOUT_MS);
    return response.data[0].embedding;
  } catch (err) {
    console.error('[RAG] Error embedding:', err.message);
    return null;
  }
}

// ─── 3. SIMILITUD COSENO ─────────────────────────────────────────────────────
function cosineSimilarity(vecA, vecB) {
  if (!vecA || !vecB || vecA.length !== vecB.length) return 0;
  let dot = 0, normA = 0, normB = 0;
  for (let i = 0; i < vecA.length; i++) {
    dot   += vecA[i] * vecB[i];
    normA += vecA[i] * vecA[i];
    normB += vecB[i] * vecB[i];
  }
  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

// ─── CACHÉ DE EMBEDDINGS EN MEMORIA ────────────────────────────────────────
const _embCache = new Map();

function getCachedEmbedding(chunk) {
  if (_embCache.has(chunk.id)) return _embCache.get(chunk.id);
  if (!chunk.embedding) return null;
  try {
    const parsed = JSON.parse(chunk.embedding);
    _embCache.set(chunk.id, parsed);
    return parsed;
  } catch { return null; }
}

function invalidateEmbeddingCache() {
  _embCache.clear();
  console.log("[RAG] Caché de embeddings invalidado");
}

function findTopChunks(queryEmbedding, chunks, topK = 5) {
  if (!queryEmbedding || !chunks || chunks.length === 0) return [];
  const scored = [];
  for (const chunk of chunks) {
    if (!chunk.embedding) continue;
    let emb;
    emb = getCachedEmbedding(chunk);
    if (!emb) continue;
    scored.push({ ...chunk, score: cosineSimilarity(queryEmbedding, emb) });
  }
  return scored.sort((a, b) => b.score - a.score).slice(0, topK);
}

// ─────────────────────────────────────────────────────────────────────────────
// MODO 0 — MATCH POR NOMBRE DE PROGRAMA  ← NUEVO EN v4
// ─────────────────────────────────────────────────────────────────────────────
//
// Idea central: los nombres de programas ("PRÉSTAMO DE CAJA CHICA",
// "Ahorro Voluntario", "Sutiexpress") son etiquetas precisas que el usuario
// menciona directa o indirectamente en su pregunta.
//
// Algoritmo: fuzzy match local sin llamadas externas.
//   1. Normalizar pregunta y nombres (minúsculas, sin acentos, sin puntuación)
//   2. Para cada programa activo con documentos, calcular cuántas palabras
//      significativas del nombre aparecen en la pregunta
//   3. Si hay un match con 1+ palabras clave (>=4 letras) → ese es el programa
//   4. En empate → el que tenga más palabras coincidentes gana
//
// Ejemplos:
//   "dame info de caja chica"      → "PRÉSTAMO DE CAJA CHICA"     (2 matches: caja, chica)
//   "quiero info del sutiexpress"  → "Sutiexpress"                 (1 match: sutiexpress)
//   "ahorro voluntario"            → "Ahorro Voluntario"           (2 matches)
//   "préstamo caja de ahorro"      → "PRÉSTAMO DE CAJA DE AHORRO"  (3 matches)
//   "adelanto de nómina"           → "PRÉSTAMO ADELANTO DE NÓMINA" (2 matches)
//   "hola cómo están"              → ninguno (sin matches)
//
// ─────────────────────────────────────────────────────────────────────────────

/**
 * Normaliza texto: minúsculas, sin acentos, sin puntuación extra.
 * Permite comparar "Préstamo" con "prestamo", "caja chica" con "CAJA CHICA".
 */
function normalize(text) {
  return text
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '') // quitar acentos
    .replace(/[^a-z0-9\s]/g, ' ')   // quitar puntuación
    .replace(/\s+/g, ' ')
    .trim();
}

/**
 * matchProgramByName(question, programs) → program | null
 *
 * Dado el texto de la pregunta y la lista de programas activos,
 * devuelve el programa cuyo nombre tiene mayor coincidencia de palabras
 * con la pregunta, o null si ninguno tiene al menos 1 palabra clave en común.
 *
 * @param {string} question  - Pregunta del usuario
 * @param {Array}  programs  - [{id, name, ...}] programas activos con documentos
 * @returns {object|null}
 */
function matchProgramByName(question, programs) {
  if (!programs || programs.length === 0) return null;

  const normQ     = normalize(question);
  const qWords    = normQ.split(' ').filter(w => w.length >= 4);

  // Palabras de parada — demasiado comunes para ser discriminativas
  const STOP_WORDS = new Set([
    'dame', 'dime', 'quiero', 'saber', 'sobre', 'para', 'como',
    'cual', 'cuales', 'informacion', 'info', 'datos', 'tengo',
    'necesito', 'ayuda', 'favor', 'hola', 'buenas', 'dias',
    'tarde', 'noche', 'este', 'esta', 'esto',
  ]);

  const meaningfulQ = qWords.filter(w => !STOP_WORDS.has(w));

  // Sin palabras significativas en la pregunta → no podemos hacer match
  if (meaningfulQ.length === 0) return null;

  let bestMatch  = null;
  let bestScore  = 0;

  for (const program of programs) {
    const normName  = normalize(program.name);
    const nameWords = normName.split(' ').filter(w => w.length >= 4 && !STOP_WORDS.has(w));

    if (nameWords.length === 0) continue;

    // Contar palabras del nombre que aparecen en la pregunta
    // (o que la pregunta contiene como substring, para cubrir variaciones)
    let matches = 0;
    for (const nw of nameWords) {
      if (meaningfulQ.some(qw => qw.includes(nw) || nw.includes(qw))) {
        matches++;
      }
    }

    // Score: proporción de palabras del nombre encontradas en la pregunta
    const score = matches / nameWords.length;

    if (matches > 0 && score > bestScore) {
      bestScore = score;
      bestMatch = { program, matches, score };
    }
  }

  if (!bestMatch) return null;

  // Umbral mínimo: al menos 1 match absoluto
  // Para nombres de 1 palabra (Sutiexpress): basta 1 match (score=1.0)
  // Para nombres largos: score >= 0.4 (2 de 5 palabras del nombre)
  const MIN_SCORE = bestMatch.program.name.split(' ').length === 1 ? 0.8 : 0.4;
  if (bestScore < MIN_SCORE) return null;

  console.log(
    `[RAG] Modo 0: match "${bestMatch.program.name}" ` +
    `(${bestMatch.matches} palabras, score ${bestScore.toFixed(2)})`
  );
  return bestMatch.program;
}

// ─── RE-RANKING ───────────────────────────────────────────────────────────────
async function rerankChunks(question, chunks, ai) {
  if (!chunks || chunks.length <= 1) return chunks;
  const candidates = chunks
    .map((c, i) => `[${i + 1}] ${c.program_name}: ${c.content.slice(0, 400)}`)
    .join('\n\n---\n\n');
  try {
    const call = ai.chat.completions.create({
      model: 'gpt-4o-mini', max_tokens: 3, temperature: 0,
      messages: [
        { role: 'system', content: 'Responde ÚNICAMENTE con el número del fragmento más relevante para la pregunta.' },
        { role: 'user',   content: `Pregunta: "${question}"\n\nFragmentos:\n${candidates}` },
      ],
    });
    const response = await withTimeout(call, 4000);
    const best     = parseInt(response.choices[0].message.content.trim(), 10) - 1;
    if (Number.isInteger(best) && best >= 0 && best < chunks.length) {
      const arr = [...chunks];
      const [winner] = arr.splice(best, 1);
      console.log(`[RAG] Re-rank: posición ${best + 1} → primera`);
      return [winner, ...arr];
    }
    return chunks;
  } catch (err) {
    console.warn(`[RAG] Re-ranking falló (${err.message}) → orden coseno`);
    return chunks;
  }
}

// ─── GATE DE RELEVANCIA ───────────────────────────────────────────────────────
async function validateRelevance(question, context, ai) {
  const contextPreview = context.slice(0, 7000);
  try {
    const call = ai.chat.completions.create({
      model: 'gpt-4o-mini', max_tokens: 5, temperature: 0,
      messages: [
        {
          role: 'system',
          content:
            'Eres un validador de relevancia. Responde ÚNICAMENTE "Sí" o "No".\n' +
            '"Sí" si el fragmento habla del MISMO TEMA que la pregunta (aunque use sinónimos).\n' +
            '"No" si el fragmento trata un tema diferente al preguntado.\n' +
            'Ejemplos mismo tema: "rendimiento" y "tasa de interés", "préstamo" y "crédito".\n' +
            'Ejemplos tema diferente: "caja chica" vs "ahorro voluntario", "nómina" vs "préstamo".',
        },
        {
          role: 'user',
          content: `Pregunta: "${question}"\n\nFragmento:\n${contextPreview}\n\n¿El fragmento contiene información para responder esta pregunta? (Sí/No)`,
        },
      ],
    });
    const response   = await withTimeout(call, 4000);
    const answer     = response.choices[0].message.content.trim().toLowerCase();
    const isRelevant = answer.startsWith('sí') || answer.startsWith('si') || answer === 'yes';
    console.log(`[RAG] Gate: "${answer}" → ${isRelevant ? '✅ pasa' : '❌ bloquea'}`);
    return isRelevant;
  } catch (err) {
    console.warn(`[RAG] Gate falló (${err.message}) → fail-closed`);
    return false;
  }
}

// ─── PROMPT ───────────────────────────────────────────────────────────────────
//
// VERSIÓN 5.0 — Prompt dinámico según la pregunta del usuario.
//
// PROBLEMA v4: El prompt tenía secciones hardcodeadas (*¿Quién puede participar?*,
// *¿Cómo me registro?*, etc.) que no siempre correspondían a la pregunta real.
// Además, respondía en el mismo orden siempre, ignorando qué preguntó el usuario.
//
// SOLUCIÓN v5:
//   1. El modelo lee el documento COMPLETO y decide qué secciones aplican
//      según la pregunta específica del usuario.
//   2. Si la pregunta es general ("dame información") → estructura completa
//      ordenando primero lo más relevante a la pregunta.
//   3. Si la pregunta es específica ("¿cuándo son las fechas?") → solo esa info.
//   4. Si el documento no tiene el dato → lo dice textualmente, sin inventar.
//
function buildBalancedSystemPrompt(botName, context) {
  return (
    `Eres ${botName}, asistente de atención al cliente de SUTISSSTESON.\n\n` +

    `TU TAREA:\n` +
    `Responde usando ÚNICAMENTE la información escrita en el contexto.\n` +
    `No inventes datos, porcentajes, fechas, condiciones ni mezcles programas.\n\n` +

    `ANTES DE RESPONDER:\n` +
    `1. Identifica el tipo de pregunta: ¿es de sí/no?, ¿pide un dato concreto?, ¿pide un proceso?\n` +
    `2. Si es pregunta de sí/no o confirmación → empieza con "Sí" o "No", luego explica.\n` +
    `3. Nunca respondas con un fragmento de oración. No empieces con "Después de", ` +
    `"Porque", "Ya que", "A partir de", "Una vez que" ni ninguna conjunción sin contexto previo.\n` +
    `4. Si el contexto no responde la pregunta específica → responde NO_ENCONTRADO.\n\n` +

    `REGLAS ESTRICTAS:\n` +
    `- Si el contexto pertenece a un programa específico, responde SOLO sobre ese programa.\n` +
    `- No menciones Caja de Ahorro, Ahorro Voluntario, Caja Chica u otros programas, a menos que aparezcan explícitamente en el mismo contexto.\n` +
    `- Si el programa es un préstamo, NO uses palabras como "ahorro", "ahorrar", "rendimientos" o encabezados como "¿Cuánto ahorrar?" aunque estés resumiendo cuotas, descuentos o cargos.\n` +
    `- Si el documento menciona cuotas, descuentos, cargos o pagos administrativos, nómbralos como "*Cuotas y gastos administrativos*".\n` +
    `- Si el documento menciona tasas o porcentajes del préstamo, nómbralos como "*Tasas e intereses*".\n` +
    `- No inventes encabezados interpretativos; usa solo encabezados fieles al contenido real del documento.\n` +
    `- Si la pregunta es general sobre un programa, resume solo lo que el documento realmente contiene.\n` +
    `- Si la pregunta es específica, responde solo esa parte.\n` +
    `- Si el dato no está en el contexto, dilo claramente: "El documento no especifica ese dato."\n` +
    `- Si el contexto trata otro tema distinto, responde NO_ENCONTRADO.\n\n` +

    `FORMATO PARA WHATSAPP:\n` +
    `- Usa *texto* para negritas solo cuando ayude a ordenar.\n` +
    `- Usa listas simples con guiones cuando haga falta.\n` +
    `- Tono amigable, claro y breve.\n` +
    `- Termina siempre con: "¿Tienes alguna otra pregunta sobre este programa? 😊"\n\n` +

    `CONTEXTO DEL DOCUMENTO:\n${context}`
  );
}

// ─────────────────────────────────────────────────────────────────────────────
// 4. BÚSQUEDA RAG PRINCIPAL
// ─────────────────────────────────────────────────────────────────────────────

function getPromptForProgram(program, botName, context) {
  if (program && program.custom_prompt && program.custom_prompt.trim()) {
    return program.custom_prompt.trim() + '\n\nCONTEXTO DEL DOCUMENTO:\n' + context;
  }
  return buildBalancedSystemPrompt(botName, context);
}

async function searchRAG(userQuestion, botName = 'Asistente', history = []) {
  const ai = getOpenAIClient();
  if (!ai) {
    console.warn('[RAG] OpenAI no configurado');
    return null;
  }

  try {
    // ── MODO 0: match por nombre de programa ─────────────────────────────
    // Primero: ¿la pregunta menciona un programa por nombre?
    // Si sí → leer SOLO ese documento, sin embeddings ni full-text mezclado.
    const activePrograms = db.prepare(`
      SELECT DISTINCT p.id, p.name
      FROM programs p
      JOIN documents d ON d.program_id = p.id
      WHERE p.status = 'active'
        AND d.full_text IS NOT NULL AND d.full_text != ''
    `).all();

    const matchedProgram = matchProgramByName(userQuestion, activePrograms);
    const programFilter = matchedProgram ? matchedProgram.id : null;

    if (matchedProgram) {
      // Leer los documentos de ESE programa solamente
      const docs = db.prepare(`
        SELECT d.full_text, d.title, p.name AS program_name
        FROM documents d
        JOIN programs p ON p.id = d.program_id
        WHERE d.program_id = ?
          AND d.full_text IS NOT NULL AND d.full_text != ''
        ORDER BY d.id
      `).all(matchedProgram.id);

      if (docs.length > 0) {
        // MAX_CHARS elevado a 8000: garantiza que documentos como reglamentos
        // completos (promedio 4000-6000 chars) se lean íntegros sin cortar.
        // El modelo gpt-4o-mini soporta 128k tokens de contexto — no hay riesgo.
        const MAX_CHARS = 8000;
        const context = docs
          .map(d => `[${d.program_name} — ${d.title}]\n${(d.full_text || '').slice(0, MAX_CHARS)}`)
          .join('\n\n---\n\n');

        console.log(`[RAG] Modo 0: usando ${docs.length} doc(s) de "${matchedProgram.name}"`);

        // Gate de relevancia también aquí — por si el nombre matcheó pero el
        // contenido del doc no tiene la respuesta específica preguntada
        const isRelevant = await validateRelevance(userQuestion, context, ai);
        if (!isRelevant) {
          console.log('[RAG] Modo 0: gate bloqueó — doc del programa no cubre la pregunta');
          return null;
        } else {
          const messages = [
            { role: 'system', content: getPromptForProgram(matchedProgram, botName, context) },
            ...history.slice(-6),
            { role: 'user', content: userQuestion },
          ];
          const call = ai.chat.completions.create({
            model: 'gpt-4o-mini', max_tokens: 1200, temperature: 0.2, messages,
          });
          const response = await withTimeout(call, OPENAI_TIMEOUT_MS);
          const answer   = response.choices[0].message.content.trim();

          if (!answer.includes('NO_ENCONTRADO')) {
            console.log(`[RAG] ✅ Modo 0: respuesta desde "${matchedProgram.name}"`);
            return answer;
          }
          console.log('[RAG] Modo 0: NO_ENCONTRADO en doc específico → continúa a Modo A/B');
        }
      }
    }

    // ── MODO A: embeddings (cuando hay fragmentos procesados) ─────────────
    const activeChunks = db.prepare(`
      SELECT dc.id, dc.content, dc.embedding, dc.program_id, dc.chunk_order,
             p.name  AS program_name,
             d.title AS doc_title
      FROM document_chunks dc
      JOIN documents d ON d.id = dc.document_id
      JOIN programs  p ON p.id = dc.program_id
      WHERE p.status = 'active'
        AND (? IS NULL OR dc.program_id = ?)
      ORDER BY dc.program_id, dc.chunk_order
    `).all(programFilter, programFilter);

    const chunksWithEmbedding = activeChunks.filter(c => c.embedding !== null);
    let context = null;

    if (chunksWithEmbedding.length > 0) {
      console.log(`[RAG] Modo A: ${chunksWithEmbedding.length} chunks con embeddings`);
      const queryText = history.length > 0
        ? `${history.slice(-1)[0]?.content || ''} ${userQuestion}`.trim()
        : userQuestion;

      const queryEmbedding = await getEmbedding(queryText);
      if (queryEmbedding) {
        const topChunks = findTopChunks(queryEmbedding, chunksWithEmbedding, 5);
        if (topChunks.length > 0 && topChunks[0].score >= 0.15) {
          let relevant = topChunks.filter(c => c.score >= 0.10);
          if (relevant.length > 1) {
            relevant = await rerankChunks(userQuestion, relevant, ai);
          }
          context = relevant
            .map((c, i) => `[${i + 1}. ${c.program_name} — ${c.doc_title || ''}]\n${c.content}`)
            .join('\n\n');
          console.log(`[RAG] Modo A: ${relevant.length} fragmentos, score ${topChunks[0].score.toFixed(3)}`);
        } else {
          console.log(`[RAG] Modo A: score ${topChunks[0]?.score?.toFixed(3) ?? 'N/A'} < 0.15 → Modo B`);
        }
      }
    }

    // ── MODO B: fallback full-text (último recurso) ───────────────────────
    if (!context) {
      const activeDocs = db.prepare(`
        SELECT d.full_text, d.title, p.name AS program_name
        FROM documents d
        JOIN programs p ON p.id = d.program_id
        WHERE p.status = 'active'
          AND d.full_text IS NOT NULL AND d.full_text != ''
          AND (? IS NULL OR d.program_id = ?)
        ORDER BY p.name, d.id
      `).all(programFilter, programFilter);

      if (!activeDocs || activeDocs.length === 0) {
        console.log('[RAG] Modo B: sin documentos disponibles');
        return null;
      }

      const MAX_CHARS = 6000;
      const MAX_DOCS  = programFilter ? 10 : 5;
      context = activeDocs
        .slice(0, MAX_DOCS)
        .map(d => `[${d.program_name} — ${d.title}]\n${(d.full_text || '').slice(0, MAX_CHARS)}`)
        .join('\n\n---\n\n');
      console.log(`[RAG] Modo B: ${Math.min(activeDocs.length, MAX_DOCS)} docs (fallback general)`);
    }

    if (!context) return null;

    // Gate de relevancia para Modo A y B
    const isRelevant = await validateRelevance(userQuestion, context, ai);
    if (!isRelevant) {
      console.log('[RAG] Gate: contexto irrelevante → escalando al asesor');
      return null;
    }

    const messages = [
      { role: 'system', content: getPromptForProgram(matchedProgram, botName, context) },
      ...history.slice(-6),
      { role: 'user', content: userQuestion },
    ];
    const call = ai.chat.completions.create({
      model: 'gpt-4o-mini', max_tokens: 1200, temperature: 0.2, messages,
    });
    const response = await withTimeout(call, OPENAI_TIMEOUT_MS);
    const answer   = response.choices[0].message.content.trim();

    if (answer.includes('NO_ENCONTRADO')) {
      console.log('[RAG] NO_ENCONTRADO → escalando');
      return null;
    }

    console.log('[RAG] ✅ Respuesta generada (Modo A/B)');
    return answer;

  } catch (err) {
    console.error('[RAG] Error:', err.message);
    return null;
  }
}

// ─── 5. PROCESAMIENTO DE DOCUMENTOS (sin cambios) ────────────────────────────
async function extractTextFromFile(filePath, mimeType) {
  const ext = path.extname(filePath).toLowerCase();
  if (mimeType === 'text/plain' || ext === '.txt')
    return fs.readFileSync(filePath, 'utf-8');
  if (mimeType === 'application/pdf' || ext === '.pdf') {
    try {
      const pdfParse = require('pdf-parse');
      const data = await pdfParse(fs.readFileSync(filePath));
      return data.text;
    } catch (e) {
      if (e.code === 'MODULE_NOT_FOUND') throw new Error('Instala: npm install pdf-parse');
      throw new Error(`Error PDF: ${e.message}`);
    }
  }
  if (mimeType === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || ext === '.docx') {
    try {
      const mammoth = require('mammoth');
      const result  = await mammoth.extractRawText({ path: filePath });
      return result.value;
    } catch (e) {
      if (e.code === 'MODULE_NOT_FOUND') throw new Error('Instala: npm install mammoth');
      throw new Error(`Error DOCX: ${e.message}`);
    }
  }
  throw new Error(`Tipo no soportado: ${mimeType || ext}`);
}

async function processDocument(documentId, programId, filePath, mimeType) {
  console.log(`[RAG] Procesando doc #${documentId}...`);
  let fullText;
  try { fullText = await extractTextFromFile(filePath, mimeType); }
  catch (err) { console.error(`[RAG] Error extrayendo texto: ${err.message}`); throw err; }
  if (!fullText || fullText.trim().length < 10) throw new Error('Documento vacío o sin texto extraíble');
  db.prepare(`UPDATE documents SET full_text=?, updated_at=datetime('now') WHERE id=?`).run(fullText.trim(), documentId);
  db.prepare('DELETE FROM document_chunks WHERE document_id=?').run(documentId);
  const chunks = chunkText(fullText, 900, 120);
  console.log(`[RAG] ${chunks.length} chunks`);
  let processed = 0;
  for (let i = 0; i < chunks.length; i++) {
    const content      = chunks[i];
    const embedding    = await getEmbedding(content);
    const embeddingStr = embedding ? JSON.stringify(embedding) : null;
    if (!embedding) console.warn(`[RAG] Chunk ${i + 1}/${chunks.length} sin embedding`);
    db.prepare(`INSERT INTO document_chunks (document_id, program_id, content, embedding, chunk_order) VALUES (?,?,?,?,?)`)
      .run(documentId, programId, content, embeddingStr, i);
    processed++;
    if ((i + 1) % 10 === 0) console.log(`[RAG] ${i + 1}/${chunks.length}...`);
  }
  console.log(`[RAG] ✅ Doc #${documentId}: ${processed} chunks`);
  invalidateEmbeddingCache();
  return { chunks: processed, hasEmbeddings: !!getOpenAIClient() };
}

// ─── 6 & 7. CRUD (sin cambios) ───────────────────────────────────────────────
function getAllPrograms() {
  return db.prepare(`
    SELECT p.*, COUNT(DISTINCT d.id) AS document_count,
      COUNT(DISTINCT dc.id) AS chunk_count,
      SUM(CASE WHEN dc.embedding IS NOT NULL THEN 1 ELSE 0 END) AS embedded_count
    FROM programs p
    LEFT JOIN documents d ON d.program_id = p.id
    LEFT JOIN document_chunks dc ON dc.program_id = p.id
    GROUP BY p.id ORDER BY p.name ASC
  `).all();
}
function getProgramById(id)  { return db.prepare('SELECT * FROM programs WHERE id=?').get(id); }
function createProgram({ name, description, status = 'active' }) {
  if (!name?.trim()) throw new Error('Nombre requerido');
  const n = name.trim();
  db.prepare('INSERT INTO programs (name, description, status) VALUES (?,?,?)').run(n, description || '', status);
  const p = db.prepare('SELECT * FROM programs WHERE name=? ORDER BY id DESC LIMIT 1').get(n);
  if (!p) throw new Error('Error al crear programa');
  return p;
}
function updateProgram(id, { name, description, status }) {
  const cur = getProgramById(id);
  if (!cur) throw new Error('Programa no encontrado');
  db.prepare(`UPDATE programs SET name=?,description=?,status=?,updated_at=datetime('now') WHERE id=?`)
    .run(name ?? cur.name, description ?? cur.description, status ?? cur.status, id);
  return getProgramById(id);
}
function deleteProgram(id) {
  db.prepare('DELETE FROM document_chunks WHERE program_id=?').run(id);
  db.prepare('DELETE FROM documents WHERE program_id=?').run(id);
  db.prepare('DELETE FROM programs WHERE id=?').run(id);
  return { ok: true };
}
function getDocumentsByProgram(programId) {
  return db.prepare(`
    SELECT d.*, COUNT(dc.id) AS chunk_count,
      SUM(CASE WHEN dc.embedding IS NOT NULL THEN 1 ELSE 0 END) AS embedded_chunks
    FROM documents d LEFT JOIN document_chunks dc ON dc.document_id = d.id
    WHERE d.program_id = ? GROUP BY d.id ORDER BY d.created_at DESC
  `).all(programId);
}
function getDocumentById(id) { return db.prepare('SELECT * FROM documents WHERE id=?').get(id); }
function createDocumentRecord({ programId, title, fileUrl }) {
  db.prepare('INSERT INTO documents (program_id, title, file_url) VALUES (?,?,?)').run(programId, title, fileUrl || null);
  const doc = db.prepare('SELECT * FROM documents WHERE program_id=? AND title=? ORDER BY id DESC LIMIT 1').get(programId, title);
  if (!doc) throw new Error('Error al crear documento');
  return doc;
}
function deleteDocument(id) {
  const doc = getDocumentById(id);
  if (!doc) throw new Error('Documento no encontrado');

  const chunkRow = db.prepare('SELECT COUNT(*) AS total FROM document_chunks WHERE document_id=?').get(id);
  const deletedChunks = chunkRow?.total || 0;

  let deletedFile = false;
  if (doc.file_url) {
    const fp = path.join('./data/documents', path.basename(doc.file_url));
    try {
      if (fs.existsSync(fp)) {
        fs.unlinkSync(fp);
        deletedFile = true;
      }
    } catch (e) {}
  }

  db.prepare('DELETE FROM document_chunks WHERE document_id=?').run(id);
  db.prepare('DELETE FROM documents WHERE id=?').run(id);

  const remaining = db.prepare('SELECT COUNT(*) AS total FROM documents WHERE program_id=?').get(doc.program_id);

  return {
    ok: true,
    deleted_document_id: id,
    program_id: doc.program_id,
    deleted_chunks: deletedChunks,
    deleted_file: deletedFile,
    remaining_documents_for_program: remaining?.total || 0,
  };
}


function auditProgram(programId) {
  const program = getProgramById(programId);
  if (!program) throw new Error('Programa no encontrado');

  const docs = db.prepare(`
    SELECT d.*, COUNT(dc.id) AS chunk_count,
      SUM(CASE WHEN dc.embedding IS NOT NULL THEN 1 ELSE 0 END) AS embedded_chunks
    FROM documents d
    LEFT JOIN document_chunks dc ON dc.document_id = d.id
    WHERE d.program_id = ?
    GROUP BY d.id
    ORDER BY d.created_at DESC
  `).all(programId);

  const suspiciousTerms = [];

  const findings = [];
  if (docs.length > 1) findings.push({ type: 'multiple_documents', level: 'warning', message: `El programa tiene ${docs.length} documentos activos.` });
  if (program.custom_prompt && program.custom_prompt.trim()) findings.push({ type: 'custom_prompt', level: 'warning', message: 'El programa tiene custom_prompt activo.' });

  const auditedDocs = docs.map(doc => {
    const preview = (doc.full_text || '').slice(0, 1200);
    const crossTerms = [];

    const docFindings = [];
    if (!doc.full_text || !doc.full_text.trim()) docFindings.push({ type: 'empty_text', level: 'error', message: 'Documento sin texto extraído.' });
    if ((doc.chunk_count || 0) === 0) docFindings.push({ type: 'no_chunks', level: 'warning', message: 'Documento sin fragmentos procesados.' });
    if ((doc.chunk_count || 0) > 0 && (doc.embedded_chunks || 0) < doc.chunk_count) {
      docFindings.push({ type: 'partial_embeddings', level: 'warning', message: `Embeddings incompletos (${doc.embedded_chunks || 0}/${doc.chunk_count}).` });
    }
    if (doc.file_url) {
      const fp = path.join('./data/documents', path.basename(doc.file_url));
      if (!fs.existsSync(fp)) docFindings.push({ type: 'missing_file', level: 'error', message: 'Archivo físico no encontrado.' });
    }
    if (crossTerms.length > 0) {
      docFindings.push({ type: 'cross_program_terms', level: 'warning', message: `Detectados términos potencialmente contaminantes: ${crossTerms.join(', ')}` });
    }

    return {
      id: doc.id,
      title: doc.title,
      file_url: doc.file_url,
      created_at: doc.created_at,
      updated_at: doc.updated_at,
      chunk_count: doc.chunk_count || 0,
      embedded_chunks: doc.embedded_chunks || 0,
      preview,
      findings: docFindings,
    };
  });

  return {
    program: {
      id: program.id,
      name: program.name,
      status: program.status,
      has_custom_prompt: !!(program.custom_prompt && program.custom_prompt.trim()),
    },
    findings,
    documents: auditedDocs,
  };
}

function auditKnowledgeBase() {
  const programs = getAllPrograms();
  const audits = programs.map(p => {
    const audit = auditProgram(p.id);
    const docWarnings = audit.documents.reduce((acc, d) => acc + d.findings.length, 0);
    return {
      id: p.id,
      name: p.name,
      status: p.status,
      document_count: p.document_count || 0,
      chunk_count: p.chunk_count || 0,
      finding_count: audit.findings.length + docWarnings,
      has_custom_prompt: audit.program.has_custom_prompt,
      findings: audit.findings,
    };
  });

  return {
    summary: {
      programs: audits.length,
      activePrograms: audits.filter(a => a.status === 'active').length,
      programsWithMultipleDocs: audits.filter(a => a.document_count > 1).length,
      programsWithFindings: audits.filter(a => a.finding_count > 0).length,
    },
    programs: audits,
  };
}

// ─── EXPORTS ──────────────────────────────────────────────────────────────────
module.exports = {
  searchRAG, processDocument, chunkText, findTopChunks,
  getAllPrograms, getProgramById, createProgram, updateProgram, deleteProgram,
  getDocumentsByProgram, getDocumentById, createDocumentRecord, deleteDocument,
  auditProgram, auditKnowledgeBase,
  // Para testing
  matchProgramByName, normalize, validateRelevance,
  buildBalancedSystemPrompt, rerankChunks, cosineSimilarity,
  buildInterpretiveSystemPrompt: buildBalancedSystemPrompt,
};
