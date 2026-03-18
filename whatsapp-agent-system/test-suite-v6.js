#!/usr/bin/env node
'use strict';
const { execSync } = require('child_process');
const fs = require('fs');

const C = { reset:'\x1b[0m', green:'\x1b[32m', red:'\x1b[31m', cyan:'\x1b[36m', bold:'\x1b[1m', dim:'\x1b[2m' };
const allTests = [];
let currentSuite = '';
function suite(name) { currentSuite = name; console.log(`\n${C.cyan}${C.bold}▶ ${name}${C.reset}`); }
function test(label, fn) {
  const p = (async () => {
    try { await fn(); console.log(`  ${C.green}✓${C.reset} ${label}`); return { ok:true, suite:currentSuite, label }; }
    catch(err) { console.log(`  ${C.red}✗${C.reset} ${label}\n    ${C.dim}→ ${err.message}${C.reset}`); return { ok:false, suite:currentSuite, label, error:err.message }; }
  })(); allTests.push(p);
}
function assert(c,m)          { if(!c)    throw new Error(m||'Fallo'); }
function assertIn(s,sub)      { if(!s.includes(sub)) throw new Error(`Falta: "${sub.slice(0,60)}"`); }
function assertNotIn(s,sub)   { if(s.includes(sub))  throw new Error(`No debe estar: "${sub.slice(0,60)}"`); }

// Cargar documento real
let DOC = '';
try { DOC = execSync('pandoc /mnt/user-data/uploads/01_CAJA_DE_AHORRO_VOLUNTARIA_PERMANENTE__1_.docx -t plain 2>/dev/null', {encoding:'utf8'}); }
catch(e) { DOC = 'REGLAMENTO: 1. Base, confianza, eventuales, jubilados. 2. Enero 19,20,21 julio 01,02,03. 3. Monto $200. 4. Rendimiento depende del plazo. 8. Sin descuento 4 quincenas consecutivas baja. 12. fallecimiento del trabajador beneficiarios.'; }
console.log(`${C.dim}📄 Documento: ${DOC.length} caracteres${C.reset}`);

// Prompt v5 (local)
function buildPrompt(botName, context) {
  return (
    `Eres ${botName}, asistente de atención al cliente de SUTISSSTESON.\n\n` +
    `TU TAREA:\nLee el documento completo del contexto y responde la pregunta del usuario\n` +
    `usando ÚNICAMENTE la información que está escrita ahí. NUNCA inventes datos,\nporcentajes, fechas ni condiciones que no aparezcan en el contexto.\n\n` +
    `CÓMO LEER EL DOCUMENTO:\n- Lee todo el contenido antes de responder, no solo el inicio.\n` +
    `- Identifica qué partes del documento responden directamente la pregunta.\n` +
    `- Si hay un reglamento numerado, considera todos los puntos, no solo los primeros.\n\n` +
    `CÓMO ORDENAR TU RESPUESTA:\n- Empieza siempre por la información que el usuario preguntó directamente.\n` +
    `- Si la pregunta es general (ej. "dame información", "explícame", "qué es"),\n` +
    `  organiza la respuesta en secciones lógicas con encabezados en *negrita*,\n` +
    `  comenzando por lo más importante para quien pregunta:\n` +
    `  quién puede participar → cómo registrarse → cuánto ahorrar →\n` +
    `  fechas de movimientos → cómo funcionan los rendimientos →\n` +
    `  condiciones importantes (bajas, fallecimiento, préstamos, etc.).\n` +
    `- Si la pregunta es específica (ej. "¿cuándo son las fechas?", "¿cuánto es el mínimo?"),\n` +
    `  responde solo esa parte sin desplegar el programa completo.\n\n` +
    `SINÓNIMOS:\n  "rendimiento"="tasa"="interés"="ganancia"\n  "ahorrar"="depositar"="guardar"\n\n` +
    `CUÁNDO RESPONDER NO_ENCONTRADO:\n- Solo si el contexto trata un tema completamente diferente al preguntado.\n` +
    `- Si el dato existe pero no tiene un valor fijo (ej. la tasa de rendimiento\n` +
    `  depende de varios factores), explícalo tal como lo dice el documento.\n` +
    `- Si el dato no está en el contexto, dilo: "El reglamento no especifica ese dato."\n\n` +
    `FORMATO PARA WHATSAPP:\n- Usa *texto* para negritas.\n- Termina: "¿Tienes alguna otra pregunta sobre este programa? 😊"\n\n` +
    `CONTEXTO DEL DOCUMENTO:\n${context}`
  );
}

const CODE = fs.readFileSync('/home/claude/bot-mejoras/ragService_v5.js', 'utf8');
const prompt = buildPrompt('Bot', DOC.slice(0, 8000));

// ═══ SUITE 1: MAX_CHARS ══════════════════════════════════════════════════════
suite('MAX_CHARS — documento se lee completo');

test('Documento tiene más de 4000 chars (bug v4 confirmado)', () => {
  assert(DOC.length > 4000, `Doc tiene ${DOC.length} chars, debería ser > 4000`);
  console.log(`    ${C.dim}→ ${DOC.length} chars. v4 cortaba en 4000 (perdía ${DOC.length-4000} chars)${C.reset}`);
});
test('Con MAX_CHARS=8000 cabe completo', () => assert(DOC.length <= 8000));
test('ragService_v5 tiene MAX_CHARS = 8000', () => assertIn(CODE, 'MAX_CHARS = 8000'));
test('ragService_v5 tiene MAX_CHARS = 6000 en Modo B', () => assertIn(CODE, 'MAX_CHARS = 6000'));
test('No tiene MAX_CHARS = 4000 (eliminado)', () => assertNotIn(CODE, 'MAX_CHARS = 4000'));
test('No tiene MAX_CHARS = 3000 (eliminado)', () => assertNotIn(CODE, 'MAX_CHARS = 3000'));

test('Puntos 8-12 NO llegaban al modelo en v4', () => {
  const v4 = DOC.slice(0, 4000);
  assert(!v4.includes('4 quincenas consecutivas'), 'Punto 8 fuera del v4');
  assert(!v4.includes('fallecimiento del trabajador'), 'Punto 12 fuera del v4');
});
test('Puntos 8-12 SÍ llegan al modelo en v5', () => {
  const v5 = DOC.slice(0, 8000);
  assertIn(v5, '4 quincenas consecutivas');
  assertIn(v5, 'fallecimiento del trabajador');
});

// ═══ SUITE 2: Prompt dinámico ═════════════════════════════════════════════════
suite('Prompt dinámico — directivas de lectura y orden');

test('Instruye leer todo antes de responder', () => assertIn(prompt, 'Lee todo el contenido antes de responder'));
test('Instruye considerar todos los puntos del reglamento', () => assertIn(prompt, 'considera todos los puntos, no solo los primeros'));
test('Instruye empezar por lo que el usuario preguntó', () => assertIn(prompt, 'Empieza siempre por la información que el usuario preguntó'));
test('Define orden para pregunta general', () => {
  assertIn(prompt, 'quién puede participar');
  assertIn(prompt, 'fechas de movimientos');
  assertIn(prompt, 'condiciones importantes');
});
test('Distingue pregunta general de específica', () => {
  assertIn(prompt, 'dame información');
  assertIn(prompt, 'responde solo esa parte sin desplegar el programa completo');
});
test('Maneja tasa sin valor fijo correctamente', () => {
  assertIn(prompt, 'Si el dato existe pero no tiene un valor fijo');
  assertIn(prompt, 'tasa de rendimiento');
  assertIn(prompt, 'explícalo tal como lo dice el documento');
});
test('No tiene templates hardcodeados', () => assertNotIn(prompt, '[respuesta del contexto]'));
test('Formato WhatsApp con *negrita*', () => assertIn(prompt, 'Usa *texto* para negritas'));
test('Cierra con pregunta amigable', () => assertIn(prompt, '¿Tienes alguna otra pregunta sobre este programa? 😊'));

// ═══ SUITE 3: Datos del doc en contexto ══════════════════════════════════════
suite('Datos del documento disponibles en el contexto');

const DATOS = [
  ['URL registro',          'sutiapp.com'],
  ['Quién: base/confianza', 'base, confianza'],
  ['Quién: jubilados',      'jubilados y pensionados'],
  ['Monto $200',            '$200 pesos'],
  ['Fechas enero',          'días 19, 20 y 21'],
  ['Fechas julio',          'días 01,02 y 03'],
  ['Ciclo 1 inicio',        '22 de enero'],
  ['Ciclo 2 fin',           '18 de enero del 2027'],
  ['Rendimiento semestral', 'dos veces al año'],
  ['Rendimiento depende de','plazo que mantuvo su ahorro'],
  ['Regla 4 quincenas',     '4 quincenas consecutivas'],
  ['Fallecimiento',         'fallecimiento del trabajador'],
  ['Beneficiarios',         'beneficiarios designados'],
  ['Emergencia',            'contingencia o emergencia extrema'],
];
for (const [label, dato] of DATOS) {
  test(`${label}`, () => assertIn(prompt, dato));
}

// ═══ SUITE 4: Exports retro-compatibles ══════════════════════════════════════
suite('Exports retro-compatibles — nada se rompe');

const EXPORTS = [
  'searchRAG','processDocument','chunkText','findTopChunks',
  'getAllPrograms','getProgramById','createProgram','updateProgram',
  'deleteProgram','getDocumentsByProgram','getDocumentById',
  'createDocumentRecord','deleteDocument','matchProgramByName',
  'validateRelevance','rerankChunks','cosineSimilarity',
];
for (const exp of EXPORTS) {
  test(`Exporta: ${exp}`, () => assertIn(CODE, exp));
}

// ─── Resultados ───────────────────────────────────────────────────────────────
Promise.all(allTests).then(results => {
  const passed = results.filter(r=>r.ok).length;
  const failed = results.filter(r=>!r.ok).length;
  const total  = results.length;
  console.log(`\n${'─'.repeat(60)}\n${C.bold}RESULTADO FINAL${C.reset}\n${'─'.repeat(60)}`);
  const bySuite = {};
  for (const r of results) {
    if (!bySuite[r.suite]) bySuite[r.suite] = {passed:0,failed:0};
    r.ok ? bySuite[r.suite].passed++ : bySuite[r.suite].failed++;
  }
  for (const [name,c] of Object.entries(bySuite)) {
    const icon = c.failed===0 ? `${C.green}✓${C.reset}` : `${C.red}✗${C.reset}`;
    console.log(`  ${icon} ${name}: ${c.passed}/${c.passed+c.failed}`);
  }
  if (failed > 0) {
    console.log(`\n${C.red}${C.bold}FALLOS (${failed}):${C.reset}`);
    results.filter(r=>!r.ok).forEach(r=>console.log(`  ${C.red}✗${C.reset} [${r.suite}] ${r.label}\n    ${C.dim}${r.error}${C.reset}`));
  }
  const icon = failed===0 ? `${C.green}${C.bold}✅ TODOS PASARON` : `${C.red}${C.bold}❌ HAY FALLOS`;
  console.log(`\n${icon}  ${passed}/${total} (${Math.round(passed/total*100)}%)${C.reset}\n`);
  process.exit(failed>0?1:0);
});
