// test_loan_template.js — script temporal de prueba (NO integrar al proyecto)
// Ejecutar desde /root/SUTIBOT con:  node test_loan_template.js

// ─── Replica exacta de buildLoanMessage + getLoanTemplate ────────────────────

const DEFAULT_LOAN_TEMPLATE =
  'Hola {NOMBRE},\n' +
  'Te informamos que tu solicitud de {Fondo} con *ID {ID}* ha sido autorizada y procesada correctamente.\n' +
  '_(Puede tardar unas horas en verse reflejado)._\n\n' +
  '*Monto autorizado*: {monto}\n' +
  '*Total a pagar*: {total}\n' +
  '*Plazo*: {pagos}\n\n' +
  '*Amortización de pagos*:\n' +
  '{tabla}';

// Simula la plantilla guardada en BD — edítala aquí para probar variantes
const TEMPLATE_OVERRIDE = null; // null = usa DEFAULT_LOAN_TEMPLATE

function getLoanTemplate() {
  return TEMPLATE_OVERRIDE || DEFAULT_LOAN_TEMPLATE;
}

function buildLoanMessage(loan) {
  const amortLines = loan.amortizacion
    .map(r => `${r.fecha}    ${r.cuota}`)
    .join('\n');

  const template = getLoanTemplate();

  return template
    .replace(/\{NOMBRE\}/g, loan.nombre        || '')
    .replace(/\{Fondo\}/g,  loan.fondo         || '')
    .replace(/\{ID\}/g,     loan.loan_id       || '')
    .replace(/\{monto\}/g,  loan.cantidad      || '')
    .replace(/\{total\}/g,  loan.total_a_pagar || '')
    .replace(/\{pagos\}/g,  loan.plazo         || '')
    .replace(/\{tabla\}/g,  amortLines);
}

// ─── Datos de prueba ──────────────────────────────────────────────────────────

// Genera las 9 quincenas a partir del 30/05/2026
function buildAmortizacion(startDay, startMonth, startYear, numPagos, cuotaPorPago) {
  const result = [];
  let day   = startDay;
  let month = startMonth;
  let year  = startYear;

  for (let i = 0; i < numPagos; i++) {
    const dd = String(day).padStart(2, '0');
    const mm = String(month).padStart(2, '0');
    result.push({ fecha: `${dd}/${mm}/${year}`, cuota: `$${cuotaPorPago}` });

    // Avanzar ~15 días (quincena): día 30 → día 15 del mes siguiente, día 15 → día 30 del mismo mes
    if (day === 30 || day === 31 || day >= 28) {
      day = 15;
      month++;
    } else {
      day = 30;
    }
    if (month > 12) { month = 1; year++; }
  }
  return result;
}

const loanTest = {
  loan_id:       'P-2026-001',
  nombre:        'DAVID C. V.',
  fondo:         'Caja de Ahorro',
  cantidad:      '$12,000.00',
  total_a_pagar: '$15,375.00',
  plazo:         '9',
  whatsapp:      '5216621234567',
  amortizacion:  buildAmortizacion(30, 5, 2026, 9, '1,708.33'),
};

// ─── Ejecución ────────────────────────────────────────────────────────────────

console.log('='.repeat(60));
console.log('TEST: buildLoanMessage con plantilla por defecto');
console.log('='.repeat(60));
console.log('\n📋 Datos del préstamo:');
console.log(JSON.stringify({ ...loanTest, amortizacion: `[${loanTest.amortizacion.length} filas]` }, null, 2));
console.log('\n📋 Tabla de amortización:');
loanTest.amortizacion.forEach(r => console.log(`  ${r.fecha}    ${r.cuota}`));

const mensaje = buildLoanMessage(loanTest);

console.log('\n' + '='.repeat(60));
console.log('MENSAJE GENERADO (tal como llega al WhatsApp):');
console.log('='.repeat(60));
console.log(mensaje);
console.log('='.repeat(60));

// ─── Test con plantilla personalizada ────────────────────────────────────────

const CUSTOM_TEMPLATE =
  'Hola {NOMBRE} 👋\n\n' +
  'Tu préstamo ha sido autorizado y depositado en tu cuenta.\n' +
  '_(puede tardar unas horas en verse reflejado)_\n\n' +
  'Monto autorizado: ${monto}\n' +
  'Total a pagar: ${total}\n' +
  'Plazo: {pagos} pagos\n' +
  'Fondo: {Fondo}\n' +
  'ID: {ID}\n\n' +
  'Amortización de Pagos:\n' +
  '{tabla}\n\n' +
  'Gracias por utilizar el sistema.';

function buildWithCustomTemplate(loan) {
  const amortLines = loan.amortizacion
    .map(r => `${r.fecha}    ${r.cuota}`)
    .join('\n');

  return CUSTOM_TEMPLATE
    .replace(/\{NOMBRE\}/g, loan.nombre        || '')
    .replace(/\{Fondo\}/g,  loan.fondo         || '')
    .replace(/\{ID\}/g,     loan.loan_id       || '')
    .replace(/\{monto\}/g,  loan.cantidad      || '')
    .replace(/\{total\}/g,  loan.total_a_pagar || '')
    .replace(/\{pagos\}/g,  loan.plazo         || '')
    .replace(/\{tabla\}/g,  amortLines);
}

const mensajeCustom = buildWithCustomTemplate(loanTest);

console.log('\n' + '='.repeat(60));
console.log('MENSAJE CON PLANTILLA PERSONALIZADA (ejemplo del usuario):');
console.log('='.repeat(60));
console.log(mensajeCustom);
console.log('='.repeat(60));

// ─── Verificaciones ───────────────────────────────────────────────────────────

console.log('\n✅ VERIFICACIONES:');
const checks = [
  ['Contiene nombre',       mensaje.includes('DAVID C. V.')],
  ['Contiene monto',        mensaje.includes('12,000.00')],
  ['Contiene total',        mensaje.includes('15,375.00')],
  ['Contiene plazo',        mensaje.includes('9')],
  ['Contiene fondo',        mensaje.includes('Caja de Ahorro')],
  ['Contiene ID',           mensaje.includes('P-2026-001')],
  ['Contiene 9 quincenas',  (mensaje.match(/1,708\.33/g) || []).length === 9],
  ['Primera fecha ok',      mensaje.includes('30/05/2026')],
  ['No queda {NOMBRE}',     !mensaje.includes('{NOMBRE}')],
  ['No queda {monto}',      !mensaje.includes('{monto}')],
  ['No queda {tabla}',      !mensaje.includes('{tabla}')],
];

let allPassed = true;
for (const [label, pass] of checks) {
  const icon = pass ? '  ✅' : '  ❌';
  if (!pass) allPassed = false;
  console.log(`${icon} ${label}`);
}

console.log('\n' + (allPassed ? '✅ TODOS LOS CHECKS PASARON' : '❌ HAY CHECKS FALLIDOS'));
