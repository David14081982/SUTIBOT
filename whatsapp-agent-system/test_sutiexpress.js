// test_sutiexpress.js — Simula el pipeline completo del bot para una pregunta sobre SUTIEXPRESS
'use strict';
require('dotenv').config();

const { searchFAQWithAI, searchFAQFuse } = require('./services/aiService');
const ragService = require('./services/ragService');
const { handleFlow }  = require('./services/flowService');
const { db } = require('./models/database');

// ── helpers ──────────────────────────────────────────────────────────────────
function getCachedFAQ() {
  try {
    return db.prepare(`SELECT * FROM faq WHERE active = 1`).all();
  } catch (e) {
    console.warn('   ⚠️  FAQ error:', e.message);
    return [];
  }
}

async function runTest(userText) {
  console.log('\n' + '═'.repeat(70));
  console.log(`👤 Usuario: "${userText}"`);
  console.log('═'.repeat(70));

  const mockConv = { id: 9999, status: 'bot' };

  // ── Paso 1: Flujo de préstamos/ahorro ──────────────────────────────────────
  console.log('\n[1/3] Verificando flujo de préstamos (flowService)...');
  const flowResult = await handleFlow(mockConv, userText);
  if (flowResult.handled) {
    console.log('✅  Flujo activado. Respuesta:');
    console.log('─'.repeat(60));
    console.log(flowResult.reply);
    console.log('─'.repeat(60));
    return;
  }
  console.log('   → Flujo no activado (pasa a FAQ/RAG)');

  // ── Paso 2: FAQ ────────────────────────────────────────────────────────────
  console.log('\n[2/3] Buscando en FAQ...');
  const faqs = getCachedFAQ();
  console.log(`   → ${faqs.length} FAQs cargados`);
  const faqResult = await searchFAQWithAI(userText, faqs);
  if (faqResult) {
    console.log(`✅  FAQ respondió (fuente: ${faqResult.source}). Respuesta:`);
    console.log('─'.repeat(60));
    console.log(faqResult.answer);
    console.log('─'.repeat(60));
    return;
  }
  console.log('   → FAQ sin respuesta, pasa a RAG');

  // ── Paso 3: RAG ────────────────────────────────────────────────────────────
  console.log('\n[3/3] Consultando RAG...');
  const ragAnswer = await ragService.searchRAG(userText, 'Centro de Ayuda', []);
  if (ragAnswer) {
    console.log('✅  RAG respondió. Respuesta final del bot:');
    console.log('─'.repeat(60));
    console.log(ragAnswer);
    console.log('─'.repeat(60));
  } else {
    console.log('❌  RAG sin respuesta → el bot ESCALARÍA al asesor humano');
  }
}

// ── Preguntas de prueba ───────────────────────────────────────────────────────
(async () => {
  const { initializeDatabase } = require('./models/database');
  await initializeDatabase();
  const preguntas = [
    '¿Qué es el préstamo SUTIEXPRESS?',
    '¿Cuánto me pueden prestar con SUTIEXPRESS?',
    '¿Cuáles son los requisitos del SUTIEXPRESS?',
  ];

  for (const p of preguntas) {
    await runTest(p);
    await new Promise(r => setTimeout(r, 1000)); // pausa entre llamadas
  }

  console.log('\n' + '═'.repeat(70));
  console.log('✅  Test finalizado.');
  process.exit(0);
})().catch(err => {
  console.error('Error en test:', err);
  process.exit(1);
});
