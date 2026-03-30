// index.js - Backend principal
require('dotenv').config();

const express    = require('express');
const http       = require('http');
const cors       = require('cors');
const helmet     = require('helmet');
const rateLimit  = require('express-rate-limit');
const { Server } = require('socket.io');

const { initializeDatabase } = require('./models/database');
const apiRoutes               = require('./routes/api');
const { connectWhatsApp, setIO } = require('./services/whatsappClient');
const { startBirthdayCron, startFAQSyncCron } = require('./services/birthdayService');
const { syncFAQFromSheets }   = require('./services/sheetsService');
require('./services/loanNotificationService');

const app    = express();
const server = http.createServer(app);

const PORT = process.env.PORT || 3001;

// Soporta múltiples orígenes separados por coma: FRONTEND_URL=http://a.com,http://b.com
const _frontendOrigins = (process.env.FRONTEND_URL || 'http://187.124.231.196:3000')
  .split(',').map(o => o.trim()).filter(Boolean);
const FRONTEND_URL   = _frontendOrigins[0]; // para logs
const corsOrigin     = _frontendOrigins.length === 1 ? _frontendOrigins[0] : _frontendOrigins;

// ─── SOCKET.IO ───────────────────────────────────────────────────────────────
const io = new Server(server, {
  cors: {
    origin: corsOrigin,
    credentials: true,
  },
  pingTimeout: 60000,
  pingInterval: 25000,
});

io.use((socket, next) => {
  const token =
    socket.handshake.auth?.token ||
    socket.handshake.headers?.authorization?.replace('Bearer ', '');

  if (!token) return next(new Error('Token de autenticación requerido'));

  try {
    const { verifyToken } = require('./middleware/auth');
    socket.user = verifyToken(token);
    next();
  } catch (e) {
    next(new Error('Token inválido o expirado'));
  }
});

io.on('connection', (socket) => {
  console.log(`🔌 Dashboard conectado: ${socket.id} (${socket.user?.email || 'desconocido'})`);
  socket.on('disconnect', () => {
    console.log(`🔌 Dashboard desconectado: ${socket.id}`);
  });
});

app.use((req, _res, next) => { req.io = io; next(); });

// ─── SEGURIDAD ────────────────────────────────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false,
}));

// Rate limit generoso — el panel hace muchas peticiones legítimas
const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 1000,
  message: { error: 'Demasiadas solicitudes. Intenta en 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', globalLimiter);

// Login más restrictivo para evitar fuerza bruta
const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 20,
  message: { error: 'Demasiados intentos de login. Intenta en 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api/auth/login', loginLimiter);

// ─── MIDDLEWARES ──────────────────────────────────────────────────────────────
app.use(cors({
  origin: FRONTEND_URL,
  credentials: true,
}));
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true, limit: '10mb' }));

// ─── RUTAS ────────────────────────────────────────────────────────────────────
app.use('/api', apiRoutes);

app.get('/health', (_req, res) => {
  res.json({ status: 'ok', timestamp: new Date().toISOString() });
});

// ─── MANEJO DE ERRORES NO CAPTURADOS ─────────────────────────────────────────
// Evita que el proceso crashee por errores no manejados
process.on('uncaughtException', (err) => {
  console.error('❌ uncaughtException:', err.message);
});
process.on('unhandledRejection', (reason) => {
  console.error('❌ unhandledRejection:', reason);
});

// ─── ARRANQUE ─────────────────────────────────────────────────────────────────
async function bootstrap() {
  await initializeDatabase();
  setIO(io);

  try {
    await syncFAQFromSheets();
  } catch (e) {
    console.warn('⚠️  FAQ sync inicial falló:', e.message);
  }

  startBirthdayCron();
  startFAQSyncCron();

  await connectWhatsApp();

  server.listen(PORT, () => {
    console.log(`\n🚀 Backend corriendo en http://localhost:${PORT}`);
    console.log(`📊 Dashboard frontend en ${FRONTEND_URL}`);
    console.log(`📱 Escanea el QR desde el dashboard para conectar WhatsApp\n`);
  });
}

bootstrap().catch((err) => {
  console.error('❌ Error fatal al iniciar:', err);
  process.exit(1);
});
