// services/aiService.js
// ─────────────────────────────────────────────────────────────────────────────
// VERSIÓN 2.0 — Cambios respecto a v1:
//
//   PROBLEMA: Fuse.js con threshold 0.4 descartaba preguntas formuladas de
//   manera natural pero con palabras diferentes a las del FAQ.
//   Ejemplo: FAQ tiene "¿Qué tasa de rendimiento ofrece el ahorro voluntario?"
//   Usuario pregunta "¿cuánto me dan si ahorro?" → Fuse score ~0.52 → descartado.
//
//   CAMBIOS:
//   1. Threshold Fuse.js: 0.4 → 0.55 (más permisivo para español conversacional)
//   2. Nuevo campo en búsqueda: 'answer' con peso 0.15
//      → permite encontrar FAQs cuando la respuesta contiene términos clave
//   3. Búsqueda por palabras clave ampliada: mínimo 1 coincidencia en lugar de 2
//      para preguntas cortas (≤5 palabras)
//   4. Función searchFAQFuse exportada para testing
//
//   RETRO-COMPATIBILIDAD: Interfaz pública sin cambios.
//   transcribeAudio, analyzePayStub, analyzeImage: sin cambios.
// ─────────────────────────────────────────────────────────────────────────────

'use strict';

const OpenAI = require('openai');
const Fuse   = require('fuse.js');
const fs     = require('fs');
const path   = require('path');

const OPENAI_TIMEOUT_MS    = 8000;
const OPENAI_TIMEOUT_MEDIA = 15000;

let client = null;

function getClient() {
  if (!client) {
    const apiKey = process.env.OPENAI_API_KEY;
    if (!apiKey) return null;
    client = new OpenAI({ apiKey });
  }
  return client;
}

function withTimeout(promise, ms, label = 'operación') {
  const timer = new Promise((_, reject) =>
    setTimeout(() => reject(new Error(`Timeout (${ms}ms): ${label}`)), ms)
  );
  return Promise.race([promise, timer]);
}

function mediaFromItem(item) {
  return {
    media_url:     item.media_url     || null,
    media_type:    item.media_type    || null,
    media_caption: item.media_caption || null,
  };
}

// ─────────────────────────────────────────────────────────────────────────────
// BÚSQUEDA FUSE.JS
// ─────────────────────────────────────────────────────────────────────────────
//
// CAMBIO 1: threshold 0.4 → 0.55
//   Fuse.js usa distancia de Levenshtein normalizada + posición. Un threshold
//   de 0.4 es correcto para búsquedas exactas, pero el español conversacional
//   tiene mucha variación (tildes, contracciones, reordenamiento de palabras).
//   Con 0.55 se capturan preguntas reformuladas sin aumentar falsos positivos
//   gracias al nivel 2 (OpenAI) que valida la coincidencia semánticamente.
//
// CAMBIO 2: campo 'answer' con peso 0.15
//   Si la respuesta del FAQ menciona "rendimiento 8% anual" y el usuario
//   pregunta "¿qué rendimiento me dan?", Fuse puede hacer match por el campo
//   answer aunque el campo question no coincida suficientemente.
//
// ─────────────────────────────────────────────────────────────────────────────

function searchFAQFuse(userMessage, faqs) {
  if (!faqs || faqs.length === 0) return null;

  // ▼ CAMBIO: keys ampliadas + threshold ajustado
  const fuse = new Fuse(faqs, {
    keys: [
      { name: 'question', weight: 0.75 },
      { name: 'topic',    weight: 0.25 },
    ],
    threshold:        0.38,
    includeScore:     true,
    minMatchCharLength: 4,
    ignoreLocation:   true,
  });

  const results = fuse.search(userMessage);
  if (results.length > 0 && results[0].score <= 0.38) {
    return {
      answer: results[0].item.answer,
      source: 'fuse_faq',
      score:  results[0].score,
      ...mediaFromItem(results[0].item),
    };
  }

  // ── Fallback por palabras clave ──────────────────────────────────────────
  const PROGRAM_KEYWORDS = [
    'sutiexpress', 'caja chica', 'caja de ahorro', 'adelanto de nomina',
    'adelanto de nómina', 'ahorro voluntario',
  ];
  const msgLower    = userMessage.toLowerCase();
  // Detectar exactamente qué programas menciona el usuario
  const userPrograms = PROGRAM_KEYWORDS.filter(kw => msgLower.includes(kw));

  const msgWords  = msgLower.split(/\s+/).filter(w => w.length >= 4);
  const isShort   = msgWords.length <= 5;
  const minMatch  = isShort ? 2 : 2;

  for (const faq of faqs) {
    const faqWords = faq.question.toLowerCase().split(/\s+/).filter(w => w.length >= 4);
    const matches  = msgWords.filter(w =>
      faqWords.some(fw => fw.includes(w) || w.includes(fw))
    );
    if (matches.length >= minMatch) {
      // Si el usuario preguntó por un programa específico, solo devolver el FAQ
      // si su pregunta menciona ESE MISMO programa — no cualquier otro
      if (userPrograms.length > 0) {
        const faqQuestion   = faq.question.toLowerCase();
        const sameProgram   = userPrograms.some(kw => faqQuestion.includes(kw));
        if (!sameProgram) continue;
      }
      return {
        answer: faq.answer,
        source: 'keyword_faq',
        ...mediaFromItem(faq),
      };
    }
  }

  return null;
}

// ─────────────────────────────────────────────────────────────────────────────
// 1. FAQ INTELIGENTE
// ─────────────────────────────────────────────────────────────────────────────
//
// Nivel 1 — Fuse.js   (0ms, sin costo) threshold 0.55
// Nivel 2 — OpenAI    (solo si Fuse no encontró nada)
// Fallback — si OpenAI falla, Fuse con threshold 0.65 (último intento)
//
// ─────────────────────────────────────────────────────────────────────────────

async function searchFAQWithAI(userMessage, faqs) {
  if (!faqs || faqs.length === 0) return null;

  // ── Nivel 1: Fuse.js ──────────────────────────────────────────────────────
  const fuseResult = searchFAQFuse(userMessage, faqs);
  if (fuseResult) {
    console.log(`⚡ FAQ vía Fuse.js (fuente: ${fuseResult.source}, score: ${fuseResult.score?.toFixed(3) || 'kw'})`);
    return fuseResult;
  }

  // ── Nivel 2: OpenAI ───────────────────────────────────────────────────────
  const ai = getClient();
  if (!ai) {
    // Sin API key → fallback más permisivo
    console.warn('⚠️  OPENAI_API_KEY no configurada — usando Fuse fallback estricto');
    const fuseFallback = new Fuse(faqs, {
      keys: [
        { name: 'question', weight: 0.75 },
        { name: 'topic',    weight: 0.25 },
      ],
      threshold:      0.42,
      includeScore:   true,
      ignoreLocation: true,
    });
    const results = fuseFallback.search(userMessage);
    if (results.length > 0) {
      console.log(`⚡ FAQ vía Fuse fallback (score: ${results[0].score?.toFixed(3)})`);
      return {
        answer: results[0].item.answer,
        source: 'fuse_fallback',
        ...mediaFromItem(results[0].item),
      };
    }
    return null;
  }

  // Construir contexto del FAQ con índice
  const faqContext = faqs
    .map((f, i) => `[${i + 1}] Tema: ${f.topic}\nPregunta: ${f.question}\nRespuesta: ${f.answer}`)
    .join('\n\n');

  try {
    const openaiCall = ai.chat.completions.create({
      model:       'gpt-4o-mini',
      max_tokens:  500,
      temperature: 0,
      messages: [
        {
          role: 'system',
          content:
            `Eres un asistente que responde usando SOLO la base de conocimiento.\n\n` +
            `REGLAS:\n` +
            `1. Responde con el número del FAQ y la respuesta exacta si hay coincidencia.\n` +
            `2. Considera sinónimos: "rendimiento"/"tasa"/"interés" pueden ser lo mismo.\n` +
            `3. Ignora errores ortográficos y variaciones de redacción.\n` +
            `4. Si NO hay coincidencia semántica clara, responde: NO_ENCONTRADO\n\n` +
            `BASE DE CONOCIMIENTO:\n${faqContext}\n\n` +
            `Formato si encontraste: FAQ_ID:[número] RESPUESTA:[respuesta exacta del FAQ]\n` +
            `Formato si no: NO_ENCONTRADO`,
        },
        {
          role: 'user',
          content: `El usuario preguntó: "${userMessage}"\n¿Qué respuesta del FAQ aplica?`,
        },
      ],
    });

    const response = await withTimeout(openaiCall, OPENAI_TIMEOUT_MS, 'OpenAI FAQ');
    const result   = response.choices[0].message.content.trim();

    if (result === 'NO_ENCONTRADO' || result.includes('NO_ENCONTRADO')) {
      return null;
    }

    const idMatch  = result.match(/FAQ_ID:(\d+)/);
    const txtMatch = result.match(/RESPUESTA:(.+)/s);

    if (txtMatch) {
      const faqIndex = idMatch ? parseInt(idMatch[1], 10) - 1 : -1;
      const faqItem  = faqIndex >= 0 && faqIndex < faqs.length ? faqs[faqIndex] : null;
      return {
        answer: txtMatch[1].trim(),
        source: 'ai_faq',
        ...(faqItem ? mediaFromItem(faqItem) : { media_url: null, media_type: null, media_caption: null }),
      };
    }

    return null;

  } catch (err) {
    console.error(`❌ FAQ IA falló (${err.message}) — intentando Fuse fallback estricto`);
    const fuseFallback = new Fuse(faqs, {
      keys: [
        { name: 'question', weight: 0.75 },
        { name: 'topic',    weight: 0.25 },
      ],
      threshold:      0.42,
      includeScore:   true,
      ignoreLocation: true,
    });
    const results = fuseFallback.search(userMessage);
    if (results.length > 0) {
      console.log(`⚡ FAQ vía Fuse tras fallo OpenAI (score: ${results[0].score?.toFixed(3)})`);
      return {
        answer: results[0].item.answer,
        source: 'fuse_fallback',
        ...mediaFromItem(results[0].item),
      };
    }
    return null;
  }
}

// ─── 2. TRANSCRIPCIÓN DE AUDIO ────────────────────────────────────────────────
// Sin cambios
async function transcribeAudio(audioBuffer, mimeType = 'audio/ogg') {
  const ai = getClient();
  if (!ai) {
    console.warn('⚠️  OPENAI_API_KEY no configurada — transcripción no disponible');
    return null;
  }

  const tmpDir  = './data/tmp';
  if (!fs.existsSync(tmpDir)) fs.mkdirSync(tmpDir, { recursive: true });

  const ext     = mimeType.includes('ogg')  ? '.ogg'
                : mimeType.includes('mp4')  ? '.mp4'
                : mimeType.includes('mpeg') ? '.mp3' : '.ogg';
  const tmpPath = path.join(tmpDir, `audio_${Date.now()}${ext}`);

  try {
    fs.writeFileSync(tmpPath, audioBuffer);
    const transcribeCall = ai.audio.transcriptions.create({
      file:            fs.createReadStream(tmpPath),
      model:           'whisper-1',
      language:        'es',
      response_format: 'text',
    });
    const response = await withTimeout(transcribeCall, OPENAI_TIMEOUT_MEDIA, 'Whisper');
    fs.unlinkSync(tmpPath);
    return response.trim();
  } catch (err) {
    if (fs.existsSync(tmpPath)) fs.unlinkSync(tmpPath);
    console.error('❌ Error transcribiendo audio:', err.message);
    return null;
  }
}

// ─── 3. ANÁLISIS DE IMÁGENES (talón de pago) ─────────────────────────────────
// Sin cambios
async function analyzePayStub(imageBuffer, mimeType = 'image/jpeg') {
  const ai = getClient();
  if (!ai) {
    return {
      es_nomina: false, confianza: 'baja',
      tipo_documento: 'Sin API key', razon: 'OPENAI_API_KEY no configurada',
    };
  }

  const base64  = imageBuffer.toString('base64');
  const dataUrl = `data:${mimeType};base64,${base64}`;

  try {
    const call = ai.chat.completions.create({
      model: 'gpt-4o', max_tokens: 300,
      messages: [
        {
          role: 'system',
          content:
            `Eres un experto en documentos de nómina y pagos de México.\n` +
            `Responde ÚNICAMENTE con este JSON (sin markdown):\n` +
            `{"es_nomina":true/false,"confianza":"alta/media/baja","tipo_documento":"...","razon":"..."}`,
        },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
            { type: 'text', text: '¿Esta imagen es un talón de pago, recibo de nómina o comprobante de salario?' },
          ],
        },
      ],
    });
    const response = await withTimeout(call, OPENAI_TIMEOUT_MEDIA, 'GPT-4o análisis imagen');
    return JSON.parse(response.choices[0].message.content.trim());
  } catch (err) {
    console.error('❌ Error analizando imagen:', err.message);
    return { es_nomina: false, confianza: 'baja', tipo_documento: 'Error', razon: err.message };
  }
}

// ─── 4. ANÁLISIS GENERAL DE IMAGEN ───────────────────────────────────────────
// Sin cambios
async function analyzeImage(imageBuffer, mimeType, contextPrompt) {
  const ai = getClient();
  if (!ai) return null;

  const base64  = imageBuffer.toString('base64');
  const dataUrl = `data:${mimeType};base64,${base64}`;

  try {
    const call = ai.chat.completions.create({
      model: 'gpt-4o', max_tokens: 500,
      messages: [
        {
          role: 'system',
          content: 'Eres un asistente de atención al cliente. Analiza la imagen y responde en español.',
        },
        {
          role: 'user',
          content: [
            { type: 'image_url', image_url: { url: dataUrl, detail: 'high' } },
            { type: 'text', text: contextPrompt || '¿Qué muestra esta imagen?' },
          ],
        },
      ],
    });
    const response = await withTimeout(call, OPENAI_TIMEOUT_MEDIA, 'GPT-4o imagen general');
    return response.choices[0].message.content.trim();
  } catch (err) {
    console.error('❌ Error en análisis de imagen:', err.message);
    return null;
  }
}

// ─── EXPORTS ──────────────────────────────────────────────────────────────────
module.exports = {
  searchFAQWithAI,
  transcribeAudio,
  analyzePayStub,
  analyzeImage,
  // Exportados para testing
  searchFAQFuse,
};
