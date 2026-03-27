// Diagnóstico: verifica qué JID real tiene 526623519178 en WhatsApp
const wa = require('./services/whatsappClient');
const sock = wa._getSock();

if (!sock) {
  console.error('❌ sock no disponible — espera a que WhatsApp conecte');
  process.exit(1);
}

const numbers = [
  '526623519178',    // 12 dígitos — lo que usa el código ahora
  '5216623519178',   // 13 dígitos — con prefijo móvil México
];

(async () => {
  for (const n of numbers) {
    try {
      const [result] = await sock.onWhatsApp(n);
      console.log(`${n} → existe=${result?.exists} jid=${result?.jid}`);
    } catch(e) {
      console.log(`${n} → ERROR: ${e.message}`);
    }
  }
})();
