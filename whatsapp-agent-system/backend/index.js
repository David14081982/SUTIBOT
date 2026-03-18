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

const app    = express();
const server = http.createServer(app);

const FRONTEND_URL = process.env.FRONTEND_URL || 'http://localhost:3000';
const PORT         = process.env.PORT || 3001;

// ─── SOCKET.IO ───────────────────────────────────────────────────────────────
const io = new Server(server, {
  cors: {
    origin: FRONTEND_URL,
    credentials: true,
  },
});

// FIX: Middleware de autenticación para Socket.IO con JWT.
// Se requiere token válido para conectarse al socket. El QR se entrega
// igualmente en el evento 'connection' dentro de whatsappClient (ver setIO),
// por lo que no hay riesgo de perder el QR al exigir autenticación.
io.use((socket, next) => {
  const token =
    socket.handshake.auth?.token ||
    socket.handshake.headers?.authorization?.replace('Bearer ', '');

  if (!token) {
    return next(new Error('Token de autenticación requerido'));
  }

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

// Inyectar io en requests de Express
app.use((req, _res, next) => {
  req.io = io;
  next();
});

// ─── SEGURIDAD ────────────────────────────────────────────────────────────────
app.use(helmet({
  crossOriginResourcePolicy: { policy: 'cross-origin' },
  contentSecurityPolicy: false,
}));

const globalLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 100,
  message: { error: 'Demasiadas solicitudes. Intenta en 15 minutos.' },
  standardHeaders: true,
  legacyHeaders: false,
});
app.use('/api', globalLimiter);

const loginLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: 10,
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

// ─── ARRANQUE ─────────────────────────────────────────────────────────────────
async function bootstrap() {
  await initializeDatabase();
  setIO(io);

  try {
    await syncFAQFromSheets();
  } catch (e) {
    console.warn('⚠️  FAQ sync inicial falló (¿credentials configurados?):', e.message);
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
