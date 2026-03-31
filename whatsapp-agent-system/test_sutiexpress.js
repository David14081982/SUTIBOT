// test_completo.js — Testeo real del pipeline completo del bot
'use strict';
require('dotenv').config();

async function init() {
  const { initializeDatabase } = require('./models/database');
  await initializeDatabase();
}

const { searchFAQWithAI } = require('./services/aiService');
const ragService           = require('./services/ragService');
const { handleFlow }       = require('./services/flowService');
const { db }               = require('./models/database');

function getCachedFAQ() {
  try { return db.prepare(`SELECT * FROM faq WHERE active = 1`).all(); }
  catch { return []; }
}

let testNum = 0;
let passed  = 0;
let failed  = 0;

async function ask(userText) {
  testNum++;
  console.log(`\n${'─'.repeat(70)}`);
  console.log(`[${testNum}] 👤 "${userText}"`);
  console.log('─'.repeat(70));

  const mockConv = { id: 9999 + testNum, status: 'bot' };

  // Paso 1: flujo préstamos/ahorro
  const flowResult = await handleFlow(mockConv, userText);
  if (flowResult.handled) {
    console.log(`   📍 Fuente: FLUJO (préstamos/ahorro)`);
    console.log(`   🤖 ${flowResult.reply}`);
    passed++;
    return;
  }

  // Paso 2: FAQ
  const faqs      = getCachedFAQ();
  const faqResult = await searchFAQWithAI(userText, faqs);
  if (faqResult) {
    console.log(`   📍 Fuente: FAQ (${faqResult.source})`);
    console.log(`   🤖 ${faqResult.answer}`);
    passed++;
    return;
  }

  // Paso 3: RAG
  const ragAnswer = await ragService.searchRAG(userText, 'Centro de Ayuda', []);
  if (ragAnswer) {
    console.log(`   📍 Fuente: RAG`);
    console.log(`   🤖 ${ragAnswer}`);
    passed++;
    return;
  }

  console.log(`   ❌ SIN RESPUESTA → escalaría al asesor humano`);
  failed++;
}

(async () => {
  await init();

  console.log('\n' + '═'.repeat(70));
  console.log('          TESTEO COMPLETO DEL BOT — SUTIBOT');
  console.log('═'.repeat(70));

  // ── SUTIEXPRESS ─────────────────────────────────────────────────────────────
  await ask('¿Qué es el préstamo SUTIEXPRESS?');
  await ask('¿Cuánto me pueden prestar con SUTIEXPRESS?');
  await ask('¿Cuáles son los requisitos del SUTIEXPRESS?');
  await ask('¿Qué tasa de interés tiene el SUTIEXPRESS?');

  // ── CAJA CHICA ───────────────────────────────────────────────────────────────
  await ask('¿Cómo funciona el préstamo de caja chica?');
  await ask('¿Cuánto me prestan en caja chica?');

  // ── CAJA DE AHORRO ───────────────────────────────────────────────────────────
  await ask('¿Cómo funciona el préstamo de caja de ahorro?');

  // ── AHORRO VOLUNTARIO ────────────────────────────────────────────────────────
  await ask('¿Qué rendimiento ofrece el ahorro voluntario?');
  await ask('¿Cuánto me dan si ahorro?');

  // ── ADELANTO NÓMINA ──────────────────────────────────────────────────────────
  await ask('¿Cómo funciona el adelanto de nómina?');

  // ── FAQ ──────────────────────────────────────────────────────────────────────
  await ask('¿El aval debe ser del mismo sindicato?');
  await ask('¿Se puede reestructurar un préstamo?');

  // ── PREGUNTAS GENERALES ──────────────────────────────────────────────────────
  await ask('¿Qué tipos de préstamos tienen disponibles?');
  await ask('¿Cuánto me prestan?');

  // ── RESUMEN ──────────────────────────────────────────────────────────────────
  console.log('\n' + '═'.repeat(70));
  console.log(`RESULTADO: ${passed} respondidas ✅   ${failed} sin respuesta ❌   (${testNum} total)`);
  console.log('═'.repeat(70));
  process.exit(0);
})().catch(e => { console.error(e); process.exit(1); });
