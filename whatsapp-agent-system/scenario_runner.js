/**
 * SIMULADOR DE FLUJOS DE CONEXIÓN WHATSAPP
 *
 * Mockea todas las dependencias externas (Baileys, Socket.IO, DB)
 * y prueba los 8 escenarios críticos del sistema corregido.
 *
 * Ejecutar desde: /home/claude/project/
 *   node tests/scenario_runner.js
 */

// ─── MOCKS ────────────────────────────────────────────────────────────────────

const mockSockEvents = {};
const mockSock = {
  ev: {
    on: (event, cb) => { mockSockEvents[event] = cb; },
  },
  end:         () => {},
  sendMessage: async () => true,
  authState:   { creds: { me: { id: '521234567890:1@s.whatsapp.net' } } },
};

let baileysVersionFails = false;

const mockBaileys = {
  default: () => mockSock,
  DisconnectReason: { loggedOut: 401 },
  useMultiFileAuthState: async () => ({
    state: { creds: {}, keys: {} },
    saveCreds: () => {},
  }),
  fetchLatestBaileysVersion: async () => {
    if (baileysVersionFails) throw new Error('Network unreachable');
    return { version: [2, 3000, 999] };
  },
  makeCacheableSignalKeyStore: (keys) => keys,
  downloadMediaMessage: async () => Buffer.from(''),
};

const mockQrcode = {
  toDataURL: async (qr) => `data:image/png;base64,MOCK_QR_${qr.slice(0, 8)}`,
};

const mockPino = () => ({ level: 'silent', info: ()=>{}, warn: ()=>{}, error: ()=>{}, child: ()=> mockPino() });
mockPino.destination = () => ({});

const emittedEvents   = [];
const connectedClients = [];
const mockIO = {
  emit: (event, data) => emittedEvents.push({ event, data }),
  on:   (event, cb)   => { if (event === 'connection') connectedClients.push(cb); },
};

// ─── INTERCEPT require() ──────────────────────────────────────────────────────
// Estrategia en dos pasos:
//   1. _resolveFilename: devolver el nombre tal cual para paquetes bare
//      (así Node no lanza MODULE_NOT_FOUND antes de llegar a _load)
//   2. _load: interceptar el request y devolver el mock correspondiente

const Module = require('module');

const BARE_MOCKED = new Set(['@whiskeysockets/baileys', 'qrcode', 'pino']);

const origResolve = Module._resolveFilename;
Module._resolveFilename = function(request, parent, isMain, options) {
  if (BARE_MOCKED.has(request)) return request; // bypass resolución de disco
  return origResolve.call(this, request, parent, isMain, options);
};

const origLoad = Module._load;
Module._load = function(request, parent, isMain) {
  const MOCKS = {
    '@whiskeysockets/baileys': mockBaileys,
    'qrcode':                  mockQrcode,
    'pino':                    mockPino,
    './faqService':            { getAllFAQ: () => [] },
    './configService':         { getConfig: () => '', getBotName: () => 'TestBot', getTransferMessage: () => 'Transfer' },
    './aiService':             { searchFAQWithAI: async () => null, transcribeAudio: async () => '', analyzePayStub: async () => ({}) },
    './conversationService':   { getOrCreateConversation: () => ({ id: 1, status: 'bot' }), saveMessage: () => ({}), escalateToAgent: () => ({}) },
    '../models/database':      { db: { prepare: () => ({ get: () => null, run: () => {}, all: () => [] }) } },
  };
  if (MOCKS[request] !== undefined) return MOCKS[request];
  return origLoad.apply(this, arguments);
};

require('fs').mkdirSync('./backend/data/whatsapp-auth', { recursive: true });

// ─── CARGAR MÓDULO BAJO PRUEBA ────────────────────────────────────────────────
const wa = require('../backend/services/whatsappClient.js');

// ─── UTILIDADES ───────────────────────────────────────────────────────────────
let passed = 0, failed = 0;
const results = [];

function assert(label, condition, detail = '') {
  if (condition) {
    results.push({ ok: true,  label });
    passed++;
  } else {
    results.push({ ok: false, label, detail });
    failed++;
  }
}

function section(title) {
  const idx = results.length;
  return {
    print() {
      const slice = results.slice(idx);
      slice.forEach(r => console.log(`  ${r.ok ? '✅' : '❌'} ${r.label}${r.detail ? '  →  ' + r.detail : ''}`));
      console.log();
    },
  };
}

const sleep = (ms) => new Promise(r => setTimeout(r, ms));
const clearEvents = () => emittedEvents.length = 0;

// ─── ESCENARIOS ───────────────────────────────────────────────────────────────
async function run() {
  console.log('\n╔══════════════════════════════════════════════════════════════╗');
  console.log('║       SIMULADOR DE FLUJOS DE CONEXIÓN WHATSAPP               ║');
  console.log('╚══════════════════════════════════════════════════════════════╝');

  wa.setIO(mockIO);

  // ═══════════════════════════════════════════════════════════════════════════
  {
    console.log('\n📋 ESCENARIO 1: Estado inicial antes de conectar');
    const sec = section();
    const s = wa.getStatus();
    assert('status inicial es "disconnected"', s.status === 'disconnected');
    assert('qr inicial es null',               s.qr === null);
    assert('phone inicial es null',            s.phone === null);
    sec.print();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  {
    console.log('📋 ESCENARIO 2: connectWhatsApp() → Baileys emite QR');
    const sec = section();
    clearEvents();
    await wa.connectWhatsApp();
    await mockSockEvents['connection.update']({ qr: 'FAKE_QR_STRING_ABCDE' });
    await sleep(20);

    const s = wa.getStatus();
    assert('status cambia a "qr"',                       s.status === 'qr');
    assert('currentQR guardado como Data URL',           s.qr?.startsWith('data:image/png'));
    assert('evento whatsapp:qr emitido por Socket.IO',   emittedEvents.some(e => e.event === 'whatsapp:qr'));
    assert('payload del evento incluye campo qr',        emittedEvents.find(e => e.event === 'whatsapp:qr')?.data?.qr?.startsWith('data:'));
    sec.print();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  {
    console.log('📋 ESCENARIO 3: Cliente socket que llega TARDE recibe QR inmediatamente');
    const sec = section();
    const lateEvents = [];
    const lateClient = { emit: (e, d) => lateEvents.push({ e, d }) };

    // Simular nueva conexión de socket cuando ya hay QR activo
    if (connectedClients.length > 0) connectedClients[0](lateClient);

    assert('cliente tardío recibe whatsapp:qr al conectarse',
      lateEvents.some(e => e.e === 'whatsapp:qr'));
    assert('QR enviado al cliente tardío es Data URL válida',
      lateEvents.find(e => e.e === 'whatsapp:qr')?.d?.qr?.startsWith('data:'));
    sec.print();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  {
    console.log('📋 ESCENARIO 4: QR escaneado → WhatsApp se conecta');
    const sec = section();
    clearEvents();
    await mockSockEvents['connection.update']({ connection: 'open' });
    await sleep(10);

    const s = wa.getStatus();
    assert('status cambia a "connected"',                    s.status === 'connected');
    assert('QR se limpia al conectar (null)',                s.qr === null);
    assert('phone extraído de credenciales de Baileys',      s.phone === '521234567890');
    assert('evento whatsapp:connected emitido',              emittedEvents.some(e => e.event === 'whatsapp:connected'));
    assert('evento connected incluye campo phone',           emittedEvents.find(e => e.event === 'whatsapp:connected')?.data?.phone === '521234567890');
    sec.print();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  {
    console.log('📋 ESCENARIO 5: Cliente tardío NO recibe QR cuando ya está conectado');
    const sec = section();
    const lateEvents = [];
    const lateClient = { emit: (e, d) => lateEvents.push({ e, d }) };
    if (connectedClients.length > 0) connectedClients[0](lateClient);

    assert('cliente tardío NO recibe QR cuando status=connected',
      !lateEvents.some(e => e.e === 'whatsapp:qr'));
    sec.print();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  {
    console.log('📋 ESCENARIO 6: Desconexión inesperada (503 ≠ loggedOut)');
    const sec = section();
    clearEvents();
    await mockSockEvents['connection.update']({
      connection: 'close',
      lastDisconnect: { error: { output: { statusCode: 503 } } },
    });
    await sleep(10);

    const s = wa.getStatus();
    assert('status cambia a "disconnected"',           s.status === 'disconnected');
    assert('QR se limpia al desconectar',              s.qr === null);
    assert('phone se limpia al desconectar',           s.phone === null);
    assert('evento whatsapp:disconnected emitido',     emittedEvents.some(e => e.event === 'whatsapp:disconnected'));
    sec.print();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  {
    console.log('📋 ESCENARIO 7: Fallback de versión Baileys cuando la red falla');
    const sec = section();
    baileysVersionFails = true;
    clearEvents();

    let connectError = null;
    try { await wa.connectWhatsApp(); } catch(e) { connectError = e; }

    assert('connectWhatsApp NO lanza excepción con fetchLatestBaileysVersion caído',
      connectError === null);

    // Comprobar que el sistema sigue operativo emitiendo un QR
    if (mockSockEvents['connection.update']) {
      await mockSockEvents['connection.update']({ qr: 'FALLBACK_QR_XYZ' });
      await sleep(20);
    }
    assert('sistema genera QR correctamente con versión fallback',
      wa.getStatus().status === 'qr');

    baileysVersionFails = false;
    sec.print();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  {
    console.log('📋 ESCENARIO 8: disconnect() limpia todo el estado');
    const sec = section();
    // Pre-condición: conectar primero
    await mockSockEvents['connection.update']({ connection: 'open' });
    await sleep(10);
    assert('[pre] status=connected antes de disconnect()',
      wa.getStatus().status === 'connected');

    wa.disconnect();

    const s = wa.getStatus();
    assert('status = "disconnected" tras disconnect()',  s.status === 'disconnected');
    assert('qr = null tras disconnect()',                s.qr === null);
    assert('phone = null tras disconnect()',             s.phone === null);
    sec.print();
  }

  // ═══════════════════════════════════════════════════════════════════════════
  {
    console.log('📋 ESCENARIO 9: getStatus() devuelve todos los campos esperados');
    const sec = section();
    const s = wa.getStatus();
    assert('getStatus() incluye campo "status"', 'status' in s);
    assert('getStatus() incluye campo "qr"',     'qr' in s);
    assert('getStatus() incluye campo "phone" (NUEVO)', 'phone' in s);
    sec.print();
  }

  // ─── RESUMEN ──────────────────────────────────────────────────────────────
  console.log('══════════════════════════════════════════════════════════════');
  const icon = failed === 0 ? '✅' : '❌';
  console.log(`  ${icon}  RESULTADO: ${passed} pasaron, ${failed} fallaron  (${passed + failed} total)`);
  console.log('══════════════════════════════════════════════════════════════');

  if (failed > 0) {
    console.log('\n  Fallos:');
    results.filter(r => !r.ok).forEach(r =>
      console.log(`  ❌ ${r.label}${r.detail ? '  →  ' + r.detail : ''}`)
    );
  }
  console.log();
  process.exit(failed > 0 ? 1 : 0);
}

run().catch(err => {
  console.error('\n💥 Error inesperado en el runner:', err);
  process.exit(1);
});
