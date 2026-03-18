# 📱 WhatsApp Agent System — Guía Completa de Instalación

## Tabla de contenidos
1. [Requisitos](#1-requisitos)
2. [Estructura del proyecto](#2-estructura-del-proyecto)
3. [Configurar Google Cloud y Sheets](#3-configurar-google-cloud-y-sheets)
4. [Instalar y configurar el backend](#4-instalar-y-configurar-el-backend)
5. [Instalar y configurar el frontend](#5-instalar-y-configurar-el-frontend)
6. [Conectar WhatsApp por QR](#6-conectar-whatsapp-por-qr)
7. [Ejemplo de Google Sheets](#7-ejemplo-de-google-sheets)
8. [Despliegue en VPS (producción)](#8-despliegue-en-vps-producción)
9. [Variables de entorno completas](#9-variables-de-entorno-completas)
10. [Solución de problemas](#10-solución-de-problemas)

---

## 1. Requisitos

| Herramienta | Versión mínima |
|------------|----------------|
| Node.js    | 18.x o superior |
| npm        | 9.x o superior  |
| Git        | cualquiera      |

Instalar Node.js en Ubuntu/Debian:
```bash
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs
node --version  # debe mostrar v20.x.x
```

---

## 2. Estructura del proyecto

```
whatsapp-agent-system/
├── backend/
│   ├── index.js                  ← Punto de entrada
│   ├── package.json
│   ├── .env                      ← Configuración (NO subir a git)
│   ├── data/                     ← Se crea automáticamente
│   │   ├── database.db           ← Base de datos SQLite
│   │   └── whatsapp-auth/        ← Sesión de WhatsApp
│   ├── models/
│   │   └── database.js
│   ├── middleware/
│   │   └── auth.js
│   ├── routes/
│   │   └── api.js
│   └── services/
│       ├── whatsappClient.js
│       ├── sheetsService.js
│       ├── faqService.js
│       ├── birthdayService.js
│       ├── conversationService.js
│       ├── agentService.js
│       └── analyticsService.js
│
└── frontend/
    ├── package.json
    ├── tailwind.config.js
    ├── .env
    ├── public/
    │   └── index.html
    └── src/
        ├── App.jsx
        ├── index.js
        ├── index.css
        ├── lib/api.js
        ├── store/
        │   ├── AuthContext.jsx
        │   └── SocketContext.jsx
        ├── components/layout/Layout.jsx
        └── pages/
            ├── Login.jsx
            ├── Conversations.jsx
            ├── Metrics.jsx
            ├── Agents.jsx
            ├── FAQ.jsx
            └── WhatsApp.jsx
```

---

## 3. Configurar Google Cloud y Sheets

### Paso 1 — Crear proyecto en Google Cloud Console

1. Ve a https://console.cloud.google.com
2. Crea un nuevo proyecto (ej: "WhatsApp Agent")
3. En el menú lateral → **APIs y servicios** → **Biblioteca**
4. Busca **Google Sheets API** → Habilitar
5. Busca **Google Drive API** → Habilitar

### Paso 2 — Crear cuenta de servicio

1. En **APIs y servicios** → **Credenciales**
2. Clic en **+ Crear credenciales** → **Cuenta de servicio**
3. Nombre: `whatsapp-agent-bot`
4. Rol: **Editor** (o "Visor" si solo leerás)
5. Finalizar

### Paso 3 — Descargar la clave JSON

1. Clic en la cuenta de servicio recién creada
2. Pestaña **Claves** → **Agregar clave** → **Crear clave nueva** → **JSON**
3. Se descargará un archivo como `proyecto-abc123.json`
4. Abre ese archivo, necesitarás dos valores:
   - `client_email` → es tu `GOOGLE_SERVICE_ACCOUNT_EMAIL`
   - `private_key`  → es tu `GOOGLE_PRIVATE_KEY`

### Paso 4 — Crear y compartir el Google Sheets

1. Ve a https://sheets.google.com
2. Crea una nueva hoja de cálculo
3. Renómbrala (ej: "WhatsApp Bot FAQ")
4. **Compartir** → pega el `client_email` de la cuenta de servicio
5. Dale permisos de **Editor**
6. Copia el **ID del spreadsheet** de la URL:
   ```
   https://docs.google.com/spreadsheets/d/ESTE_ES_EL_ID/edit
   ```

### Paso 5 — Crear las hojas con los nombres correctos

La hoja debe tener exactamente **dos pestañas**:

#### Hoja "FAQ" (pestaña 1)
| A (tema)    | B (pregunta)           | C (respuesta)                              |
|-------------|------------------------|--------------------------------------------|
| Pagos       | ¿Cómo puedo pagar?     | Aceptamos transferencia, efectivo y tarjeta |
| Pagos       | ¿Tienen meses sin intereses? | Sí, con tarjetas participantes...     |
| Ubicación   | ¿Dónde están ubicados? | Estamos en Calle Reforma 123, Col. Centro  |
| Horarios    | ¿Cuál es su horario?   | Lunes a viernes de 9am a 6pm              |

#### Hoja "Cumpleaños" (pestaña 2)
| A (nombre)      | B (telefono)   | C (fecha_cumpleaños) |
|-----------------|----------------|----------------------|
| Juan Pérez      | 5512345678     | 1990-03-15           |
| María González  | 5587654321     | 1985-07-22           |

> ⚠️ El teléfono debe ser solo números, sin espacios ni guiones.
> La fecha debe ser formato YYYY-MM-DD.

---

## 4. Instalar y configurar el backend

```bash
# Ir al directorio backend
cd backend

# Instalar dependencias
npm install

# Copiar variables de entorno
cp .env.example .env
```

Edita el archivo `.env`:
```env
PORT=3001
NODE_ENV=development
JWT_SECRET=cambia_esto_por_algo_muy_seguro_2024

# De la cuenta de servicio JSON descargada:
GOOGLE_SERVICE_ACCOUNT_EMAIL=tu-cuenta@proyecto.iam.gserviceaccount.com
GOOGLE_PRIVATE_KEY="-----BEGIN RSA PRIVATE KEY-----\nTODA_LA_CLAVE\n-----END RSA PRIVATE KEY-----\n"

# ID del Spreadsheet de la URL de Google Sheets:
GOOGLE_SPREADSHEET_ID=1BxiMVs0XRA5nFMdKvBdBZjgmUUqptlbs74OgVE2upms

DB_PATH=./data/database.db
FRONTEND_URL=http://localhost:3000

# Credenciales del primer admin:
ADMIN_EMAIL=admin@tuempresa.com
ADMIN_PASSWORD=Admin1234!
```

> ⚠️ La `GOOGLE_PRIVATE_KEY` debe conservar los `\n` literales.
> Copia el valor del campo `private_key` del JSON y pégalo entre comillas dobles.

```bash
# Iniciar en desarrollo
npm run dev

# Deberías ver:
# ✅ Base de datos inicializada
# ✅ Admin creado: admin@tuempresa.com / Admin1234!
# ✅ FAQ sincronizado
# 🚀 Backend corriendo en http://localhost:3001
# 📱 Escanea el QR desde el dashboard para conectar WhatsApp
```

---

## 5. Instalar y configurar el frontend

```bash
# Abrir nueva terminal
cd frontend

# Instalar dependencias
npm install

# Copiar variables de entorno
cp .env.example .env
```

El `.env` del frontend:
```env
REACT_APP_API_URL=http://localhost:3001/api
REACT_APP_BACKEND_URL=http://localhost:3001
```

```bash
# Iniciar en desarrollo
npm start
# Se abrirá http://localhost:3000
```

Ingresa con:
- Email: `admin@tuempresa.com`
- Password: `Admin1234!`

---

## 6. Conectar WhatsApp por QR

1. Inicia el backend (`npm run dev` en carpeta `backend`)
2. Inicia el frontend (`npm start` en carpeta `frontend`)
3. Abre http://localhost:3000 e inicia sesión
4. Ve al menú **WhatsApp** (ícono de QR en la barra lateral)
5. Verás el código QR generado en tiempo real
6. En tu teléfono: **WhatsApp** → **Configuración** → **Dispositivos vinculados** → **Vincular dispositivo**
7. Escanea el QR
8. El estado cambiará a "✅ WhatsApp conectado"

> 💡 La sesión se guarda en `backend/data/whatsapp-auth/` y persiste aunque reinicies el servidor.
> Si el QR expira, simplemente actualiza la página del dashboard.

---

## 7. Ejemplo de Google Sheets

Puedes usar este ejemplo directo:

**Hoja: FAQ**
```
tema         | pregunta                        | respuesta
-------------|--------------------------------|------------------------------------------
Pagos        | ¿Cómo puedo pagar?             | Aceptamos transferencia, efectivo y tarjeta de crédito/débito.
Pagos        | ¿Tienen meses sin intereses?   | Sí, 3, 6 y 12 meses con tarjetas participantes. Aplica restricciones.
Envíos       | ¿Cuánto tarda el envío?        | Los envíos tardan entre 2 y 5 días hábiles según tu ubicación.
Envíos       | ¿Hacen envíos a todo México?   | Sí, enviamos a toda la república mexicana.
Ubicación    | ¿Dónde están ubicados?         | Estamos en Av. Reforma 123, Col. Centro, CDMX. Horario L-V 9-18h.
Devoluciones | ¿Puedo devolver un producto?   | Sí, tienes 30 días para devolverlo en perfectas condiciones con ticket.
```

**Hoja: Cumpleaños**
```
nombre          | telefono    | fecha_cumpleaños
----------------|-------------|------------------
Juan Pérez      | 5512345678  | 1990-03-15
María González  | 5587654321  | 1985-07-22
Carlos López    | 5598765432  | 1992-12-01
```

---

## 8. Despliegue en VPS (producción)

### Servidor recomendado
- Ubuntu 22.04
- 2 GB RAM mínimo
- 20 GB disco
- Proveedor: DigitalOcean, Hetzner, Linode, Contabo

### Paso 1 — Preparar el servidor

```bash
# Actualizar sistema
sudo apt update && sudo apt upgrade -y

# Instalar Node.js 20
curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
sudo apt-get install -y nodejs

# Instalar PM2 (gestor de procesos)
sudo npm install -g pm2

# Instalar Nginx
sudo apt install -y nginx

# Instalar Certbot para SSL
sudo apt install -y certbot python3-certbot-nginx
```

### Paso 2 — Clonar el proyecto

```bash
cd /var/www
git clone https://github.com/tu-usuario/whatsapp-agent-system.git
cd whatsapp-agent-system
```

### Paso 3 — Configurar backend

```bash
cd backend
npm install --production
cp .env.example .env
nano .env   # Llenar con valores de producción

# Cambiar FRONTEND_URL a tu dominio real:
# FRONTEND_URL=https://dashboard.tudominio.com
```

### Paso 4 — Build del frontend

```bash
cd ../frontend
npm install
cp .env.example .env
# Editar .env con URLs de producción:
# REACT_APP_API_URL=https://api.tudominio.com/api
# REACT_APP_BACKEND_URL=https://api.tudominio.com
npm run build
```

### Paso 5 — Iniciar con PM2

```bash
cd ../backend
pm2 start index.js --name "whatsapp-agent-backend"
pm2 save
pm2 startup  # Ejecutar el comando que muestre
```

### Paso 6 — Configurar Nginx

```bash
sudo nano /etc/nginx/sites-available/whatsapp-agent
```

Contenido:
```nginx
# API Backend
server {
    server_name api.tudominio.com;

    location / {
        proxy_pass http://localhost:3001;
        proxy_http_version 1.1;
        proxy_set_header Upgrade $http_upgrade;
        proxy_set_header Connection 'upgrade';
        proxy_set_header Host $host;
        proxy_cache_bypass $http_upgrade;
        proxy_set_header X-Real-IP $remote_addr;
    }
}

# Dashboard Frontend
server {
    server_name dashboard.tudominio.com;
    root /var/www/whatsapp-agent-system/frontend/build;
    index index.html;

    location / {
        try_files $uri $uri/ /index.html;
    }
}
```

```bash
sudo ln -s /etc/nginx/sites-available/whatsapp-agent /etc/nginx/sites-enabled/
sudo nginx -t
sudo systemctl reload nginx

# SSL con Let's Encrypt (gratuito)
sudo certbot --nginx -d api.tudominio.com -d dashboard.tudominio.com
```

### Paso 7 — Verificar despliegue

```bash
pm2 status                    # Backend debe estar "online"
pm2 logs whatsapp-agent-backend  # Ver logs en tiempo real

# Probar API
curl https://api.tudominio.com/health
# Respuesta esperada: {"status":"ok","timestamp":"..."}
```

---

## 9. Variables de entorno completas

### Backend (.env)

| Variable                       | Descripción                          | Ejemplo                          |
|--------------------------------|--------------------------------------|----------------------------------|
| `PORT`                         | Puerto del servidor                  | `3001`                           |
| `NODE_ENV`                     | Entorno                              | `production`                     |
| `JWT_SECRET`                   | Clave secreta para JWT               | `cadena_aleatoria_32_chars`      |
| `GOOGLE_SERVICE_ACCOUNT_EMAIL` | Email de la cuenta de servicio       | `bot@proyecto.iam...`            |
| `GOOGLE_PRIVATE_KEY`           | Clave privada de la cuenta           | `"-----BEGIN RSA..."`            |
| `GOOGLE_SPREADSHEET_ID`        | ID del Google Sheets                 | `1BxiMVs0XRA5...`                |
| `DB_PATH`                      | Ruta de la base de datos SQLite      | `./data/database.db`             |
| `FRONTEND_URL`                 | URL del dashboard (para CORS)        | `https://dashboard.tudominio.com`|
| `ADMIN_EMAIL`                  | Email del admin inicial              | `admin@empresa.com`              |
| `ADMIN_PASSWORD`               | Contraseña del admin inicial         | `Admin1234!`                     |

### Frontend (.env)

| Variable                  | Descripción               | Ejemplo                           |
|---------------------------|---------------------------|-----------------------------------|
| `REACT_APP_API_URL`       | URL base del API          | `https://api.tudominio.com/api`   |
| `REACT_APP_BACKEND_URL`   | URL del backend (Socket)  | `https://api.tudominio.com`       |

---

## 10. Solución de problemas

### ❌ Error: "Session not found" al conectar WhatsApp
```bash
# Borrar sesión y volver a escanear QR
rm -rf backend/data/whatsapp-auth/
pm2 restart whatsapp-agent-backend
```

### ❌ FAQ no sincroniza desde Sheets
- Verifica que la hoja se llame exactamente **FAQ** (mayúsculas)
- Confirma que el email de la cuenta de servicio tiene acceso al Sheets
- Revisa que `GOOGLE_SPREADSHEET_ID` sea correcto (solo el ID, no la URL completa)
- Los logs mostrarán el error específico: `pm2 logs`

### ❌ CORS error en el dashboard
- Confirma que `FRONTEND_URL` en el backend `.env` coincide exactamente con donde corre el frontend
- En desarrollo: `http://localhost:3000`
- En producción: `https://dashboard.tudominio.com` (sin slash final)

### ❌ Bot no responde mensajes
1. Verifica que WhatsApp esté conectado (estado verde en dashboard)
2. Asegúrate de que hay FAQs cargadas (menú FAQ)
3. Revisa los logs: `pm2 logs` o en desarrollo la terminal del backend

### ❌ Los cumpleaños no se envían
- Verifica que la hoja se llame **Cumpleaños** (con tilde)
- El formato de fecha debe ser `YYYY-MM-DD`
- El teléfono debe tener solo dígitos (10 para México, ej: `5512345678`)
- WhatsApp debe estar conectado a las 9:00 AM

### 💡 Cambiar la hora del cron de cumpleaños
En `backend/services/birthdayService.js`, línea del cron:
```javascript
// Formato: minuto hora día mes día-semana
cron.schedule('0 9 * * *', ...)   // 9:00 AM
cron.schedule('0 8 * * *', ...)   // 8:00 AM
cron.schedule('30 9 * * *', ...)  // 9:30 AM
```

### 💡 Ajustar la sensibilidad de la búsqueda FAQ
En `backend/services/faqService.js`:
```javascript
threshold: 0.45,  // 0 = exacto, 1 = cualquier cosa
// Reducir a 0.3 para búsqueda más estricta
// Aumentar a 0.6 para búsqueda más flexible
```

---

## Flujo completo del sistema

```
Usuario de WhatsApp
       │
       ▼
 Mensaje entrante
       │
       ▼
 ¿Conversación activa con agente?
    │                    │
   SÍ                   NO
    │                    │
    ▼                    ▼
Notificar al         Buscar en FAQ
agente (Socket)           │
                    ┌─────┴─────┐
                   SÍ          NO
                    │           │
                    ▼           ▼
              Responder     Escalar a
              con FAQ       agente humano
                                │
                                ▼
                         Dashboard muestra
                         conversación en cola
                                │
                                ▼
                         Agente toma y responde
                                │
                                ▼
                    "Devolver al bot" O "Resolver"
```
