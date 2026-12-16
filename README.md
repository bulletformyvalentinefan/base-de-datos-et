# Tu Recorrido

Aplicación Full Stack para pasajeros del transporte público de Puerto Montt: mapa de recorridos, paradas, tarifas y descuentos, conductor asignado, ocupación por hora punta, comentarios sobre el recorrido o el conductor, y cuentas de usuario con bloqueo por intentos fallidos.

> Estado: proyecto dockerizado con 3 contenedores (app Bun con frontend+backend, MongoDB y Oracle). También se puede ejecutar sin Docker si ambas bases están disponibles localmente.

## Stack

- **Backend + frontend**: Bun + Hono + Zod (`backend/src/`) sirve la API y los archivos estáticos de `frontend/`.
- **MongoDB**: colección `recorridos` (documento completo con paradas, tarifas, trazado, reportes y comentarios) y `contadores` (secuencia atómica de IDs).
- **Oracle SQL**: 14 tablas, tipos compuestos, packages PL/SQL, cursores, excepciones y triggers.

## Levantar con Docker

Funciona igual en Linux, macOS (Intel o Apple Silicon) y Windows con Docker Desktop/WSL2. Solo necesitas Docker con el plugin `docker compose`; no hace falta instalar Oracle, MongoDB ni Bun en el sistema operativo.

1. Copiar `.env.example` a `.env` (las credenciales locales no se versionan):

```bash
# Linux / macOS / WSL
cp .env.example .env

# Windows PowerShell
Copy-Item .env.example .env
```

2. Levantar los 3 contenedores (app + MongoDB + Oracle):

```bash
docker compose up -d --build
docker compose ps            # los 3 contenedores deben quedar healthy
docker compose logs -f app   # logs del backend/frontend
docker compose down          # detener conservando los datos
docker compose down -v       # detener y borrar las bases (re-inicializa todo)
```

> Si ya habías levantado una versión anterior, ejecuta `docker compose down -v` una vez: los scripts de Oracle solo corren al crear la base y los packages cambiaron.

> En Windows clona el repositorio con los saltos de línea LF (`.gitattributes` ya los fuerza). Si lo clonaste antes de que existiera `.gitattributes`, vuelve a clonarlo o convierte los `.sh`/`.sql` a LF: con CRLF Oracle no inicializa.

> Las imágenes de Oracle Free y MongoDB son multi-arquitectura (`amd64` y `arm64`), por lo que también funcionan en Mac con Apple Silicon.

Abrir `http://localhost:8000`. La primera vez Oracle tarda ~1–2 minutos en inicializar el esquema; el contenedor `app` espera a que Oracle y MongoDB estén sanos. Oracle queda publicado en el puerto `1522` del equipo (`ORACLE_PORT`) para no chocar con una instalación local que use el `1521`. Las credenciales locales están en `.env` (cambiar antes de exponer el proyecto); las tablas se inicializan con `db/oracle/init/01_init.sh` + `db/oracle/scripts/*.sql` y MongoDB con `db/mongo/init/01_seed.js`.

## Ejecución local (sin Docker)

Requisitos: Bun, una instancia de MongoDB y una de Oracle accesibles. Esta vía es opcional; para cambiar de equipo o presentar se recomienda usar Docker.

1. Inicializar Oracle (como el usuario de la app, por ejemplo `tu_recorrido`) ejecutando en orden con SQL*Plus:
   - `db/oracle/scripts/01_schema.sql`
   - `db/oracle/scripts/02_plsql.sql`
   - `db/oracle/scripts/03_seed.sql`
2. Inicializar/resetear MongoDB:

```bash
export MONGO_APP_PASSWORD=tu_recorrido_app_dev
mongosh "mongodb://root:tu_clave@localhost:27017/admin" db/mongo/init/01_seed.js
```

3. Configurar `backend/.env` a partir de `backend/.env.example` (credenciales de MongoDB y Oracle).
4. Levantar la app:

```bash
cd backend
bun install
bun run start
bun test        # pruebas unitarias de validaciones y utilidades
```

Abrir `http://localhost:8000`.

Cuentas de prueba en Oracle (se ingresa con **RUT** y **Contraseña**):

- `11.111.111-1` · `pasajero123` (Pasajero Demo)
- `22.222.222-2` · `admin123` (Administrador)

## Qué hace

- **Mapa Leaflet + OpenStreetMap** con líneas estilo metro (104 Carretera, 5 Costanera, 13 Alerce) y recorridos nuevos creados desde el mapa.
- **Móvil primero**: acordeón inferior arrastrable 1:1, selector de recorrido en el panel y panel lateral en escritorio.
- **Ficha del recorrido**: tramo, conductor y patente, tarifas y descuentos, paradas numeradas, ocupación por franja (07–09, 12–14, 17–19) y comentarios filtrables por **Todos / Recorrido / Conductor**.
- **Acceso por roles**: sin cuenta se ven recorridos y tarifas; con cuenta de pasajero se comenta y reporta ocupación; el administrador además crea/elimina recorridos, agrega paradas y gestiona cuentas y auditoría.
- **CRUD real contra MongoDB**: crear recorrido, agregar parada, reportar micro lleno, publicar comentario, eliminar y deshacer. Cada mutación es atómica sobre un solo documento.
- **Cuenta en Oracle**: registro e inicio de sesión con **RUT y contraseña** vía `PKG_CUENTAS`; al tercer intento fallido el trigger `TRG_BLOQUEA_CUENTA` bloquea la cuenta y `TRG_AUDITORIA_CUENTA` registra el cambio.
- **Conductores y tarifas desde Oracle**: el formulario de nuevo recorrido usa `PKG_RECORRIDOS.PR_LISTAR_CONDUCTORES` y las tarifas se calculan con `FN_CALCULAR_TARIFA` según la línea del conductor elegido.
- **Resumen de líneas** (botón **Líneas**): conductores y turnos, paradas y tarifas de cada línea con `PR_RESUMEN_LINEAS`, y total de paradas con `FN_TOTAL_PARADAS`.
- **Cuentas y auditoría** (solo rol `ADMINISTRADOR`, desde la cuenta): estado de cada cuenta con `FN_ESTADO_CUENTA`, desbloqueo con `PR_DESBLOQUEAR_CUENTA`, registros de los triggers y limpieza con `PR_LIMPIAR_AUDITORIA`.

## API

Las respuestas de mutaciones de recorridos incluyen `operacion`, el texto de la operación MongoDB ejecutada.

| Método | Ruta | Descripción |
| --- | --- | --- |
| GET | `/api/health` | Estado de MongoDB y Oracle |
| GET | `/api/recorridos` | Lista de recorridos (cada uno con su `trazado`) |
| POST | `/api/recorridos` | Crea un recorrido (`insertOne`, ID atómico desde `contadores`, tarifas con `FN_CALCULAR_TARIFA` según `id_linea`) |
| POST | `/api/recorridos/restaurar` | Restaura `{ recorrido }` eliminado (deshacer) |
| POST | `/api/recorridos/:id/reportes` | Agrega reporte de hora punta (`$push`) |
| POST | `/api/recorridos/:id/paradas` | Agrega parada (`$push`) |
| POST | `/api/recorridos/:id/comentarios` | Agrega comentario con `sobre` y `fecha` (`$push`) |
| DELETE | `/api/recorridos/:id` | Elimina el recorrido (`findOneAndDelete`) |
| POST | `/api/auth/login` | Valida credenciales (`PKG_CUENTAS.PR_LOGIN` + trigger de bloqueo) y abre sesión con una cookie `HttpOnly` |
| POST | `/api/auth/logout` | Cierra la sesión |
| POST | `/api/auth/registro` | Crea usuario y cuenta en Oracle (`PR_REGISTRAR_USUARIO`) |
| GET | `/api/auth/estado/:usuario` | Estado de la cuenta (`FN_ESTADO_CUENTA`) |
| — | Login: `{ rut, clave }` · Registro: `{ nombre, rut, clave }` | La cuenta se identifica internamente por el RUT normalizado (`12345678-K`) |
| GET | `/api/admin/cuentas` | Cuentas con su estado (`FN_ESTADO_CUENTA` dentro de un `SELECT`) · solo administrador |
| POST | `/api/admin/cuentas/:usuario/desbloquear` | Desbloquea una cuenta (`PR_DESBLOQUEAR_CUENTA`) · solo administrador |
| GET | `/api/admin/auditoria` | Últimos 50 registros de `AUDITORIA` · solo administrador |
| POST | `/api/admin/auditoria/limpiar` | Depura auditoría antigua (`PR_LIMPIAR_AUDITORIA`, sin parámetros) · solo administrador |
| GET | `/api/catalogo/conductores` | Conductores y vehículos (`PR_LISTAR_CONDUCTORES`, cursor con parámetro + RECORD) |
| GET | `/api/catalogo/lineas` | Resumen de líneas, tarifas y paradas (`PR_RESUMEN_LINEAS`, cursores anidados + VARRAY + JSON_OBJECT_T) |
| GET | `/api/catalogo/tarifa/:linea/:tipo` | Tarifa calculada con descuentos (`FN_CALCULAR_TARIFA`) |
| GET | `/api/catalogo/estadisticas` | Total de paradas registradas (`FN_TOTAL_PARADAS`, sin parámetros) |

## Despliegue en k3s (Oracle Cloud)

La aplicación se publica en `https://turecorrido.plop.blog` mediante el túnel de Cloudflare y Traefik del clúster. El workflow `.github/workflows/deploy.yml` prueba el backend y publica la imagen multi-arquitectura `ghcr.io/bulletformyvalentinefan/tu-recorrido-app` en GHCR.

Manifiestos en `deploy/k8s/` (namespace `tu-recorrido`):

- `10-mongo.yaml`: MongoDB con PVC de 2 Gi.
- `20-oracle.yaml`: Oracle Free 23 con PVC de 15 Gi, usando los scripts de `db/` montados como ConfigMaps.
- `30-app.yaml`: app Bun (frontend + backend) con probes en `/api/health`.
- `40-ingress.yaml`: Traefik para `turecorrido.plop.blog`.

Crear los ConfigMaps y el Secret (no se versionan contraseñas) y aplicar:

```bash
kubectl create namespace tu-recorrido
kubectl -n tu-recorrido create secret generic tu-recorrido-secrets \
  --from-literal=ORACLE_PASSWORD='...' \
  --from-literal=ORACLE_PASSWORD_APP='...' \
  --from-literal=MONGO_ROOT_PASSWORD='...' \
  --from-literal=MONGO_APP_PASSWORD='...'
kubectl -n tu-recorrido create secret generic ghcr-auth \
  --from-file=.dockerconfigjson=/tmp/ghcr.json \
  --type=kubernetes.io/dockerconfigjson
kubectl -n tu-recorrido create configmap oracle-init --from-file=01_init.sh=db/oracle/init/01_init.sh
kubectl -n tu-recorrido create configmap oracle-scripts \
  --from-file=db/oracle/scripts/01_schema.sql \
  --from-file=db/oracle/scripts/02_plsql.sql \
  --from-file=db/oracle/scripts/03_seed.sql \
  --from-file=db/oracle/scripts/healthcheck.sh
kubectl -n tu-recorrido create configmap mongo-init --from-file=db/mongo/init/01_seed.js
kubectl apply -k deploy/k8s
kubectl -n tu-recorrido rollout status deploy/oracle
kubectl -n tu-recorrido rollout status deploy/mongo
kubectl -n tu-recorrido rollout status deploy/tu-recorrido-app
```

Si cambian los scripts de base de datos, hay que actualizar esos ConfigMaps y borrar el PVC correspondiente para reinicializar. Tras un nuevo push a `main`, el workflow publica `latest`; para desplegar la nueva imagen:

```bash
kubectl -n tu-recorrido rollout restart deploy/tu-recorrido-app
```

## Bases de datos

### MongoDB (`tu_recorrido`)

- `recorridos`: un documento por recorrido, con `id_recorrido`, `nombre`, `color`, `conductor`, `tarifa_normal`, `descuentos`, `paradas`, `trazado`, `reportes_hora_pico` y `comentarios`. Todo lo que se lee y actualiza junto vive en el mismo documento (escritura atómica).
- `contadores`: `{ _id: "recorrido", secuencia: 900 }` para generar IDs con `$inc`.
- Índices: `id_recorrido` único y `nombre` único con collation `es` (strength 2), creados por `db/mongo/init/01_seed.js` y reafirmados por el backend al iniciar.

### Oracle (esquema `tu_recorrido`)

14 tablas: `ROL`, `USUARIO`, `CUENTA`, `USUARIO_ROL`, `INTENTO_LOGIN`, `EMPRESA`, `CONDUCTOR`, `VEHICULO`, `LINEA`, `PARADA`, `TARIFA`, `DESCUENTO`, `ASIGNACION`, `AUDITORIA`.

Objetos PL/SQL en `db/oracle/scripts/02_plsql.sql`:

- Tipos compuestos: `T_CONDUCTOR_REC` (RECORD) y `T_LISTA_PARADAS` (VARRAY).
- `PKG_CUENTAS`: `PR_REGISTRAR_USUARIO`, `PR_LOGIN` (cursor con parámetro y excepción de usuario `E_CUENTA_BLOQUEADA`), `PR_DESBLOQUEAR_CUENTA`, `PR_LIMPIAR_AUDITORIA` (sin parámetros), `FN_ESTADO_CUENTA`, `FN_ES_ADMIN`.
- `PKG_RECORRIDOS`: `FN_CALCULAR_TARIFA`, `FN_TOTAL_PARADAS` (sin parámetros), `PR_LISTAR_CONDUCTORES` (cursor + RECORD + `JSON_OBJECT_T`/`JSON_ARRAY_T`), `PR_RESUMEN_LINEAS` (cursores anidados + VARRAY + `JSON_OBJECT_T`/`JSON_ARRAY_T`).
- Triggers: `TRG_BLOQUEA_CUENTA` y `TRG_AUDITORIA_CUENTA` (fila) y `TRG_AUDITORIA_USUARIO_INS` (sentencia).

Un administrador desbloquea cuentas desde la aplicación. Si la cuenta bloqueada es la del propio administrador, se hace por SQL:

```sql
DECLARE v_exito NUMBER; v_msg VARCHAR2(400);
BEGIN
  PKG_CUENTAS.PR_DESBLOQUEAR_CUENTA('admin', v_exito, v_msg);
  COMMIT;
  DBMS_OUTPUT.PUT_LINE(v_msg);
END;
/
```

## Estructura

```
backend/
  Dockerfile
  .env.example
  package.json / bun.lock
  src/
    index.js          servidor Hono, healthcheck, estáticos y cierre ordenado
    config.js         configuración por variables de entorno
    schemas.js        validaciones Zod
    db/mongo.js       cliente, índices y ping de MongoDB
    db/oracle.js      pool, bindings y helper transaccional de Oracle
    lib/http.js       lectura/validación de cuerpos
    lib/sesion.js     sesiones y acceso de administrador
    lib/operaciones.js texto de operaciones MongoDB y escape de regex
    routes/           admin, auth, catalogo, recorridos
  test/schemas.test.js
frontend/
  index.html, styles.css, app.js, vendor/leaflet/
db/
  mongo/init/01_seed.js
  oracle/init/01_init.sh
  oracle/scripts/01_schema.sql
  oracle/scripts/02_plsql.sql
  oracle/scripts/03_seed.sql
  oracle/scripts/healthcheck.sh
docker-compose.yml
.env / .env.example
```

## Límites conocidos

- El trazado por calles de recorridos nuevos (OSRM) y los tiles del mapa (OpenStreetMap) dependen de internet.
- La sesión solo protege las rutas de administración; la API de recorridos no la exige. Las sesiones viven en memoria y se pierden al reiniciar el servidor.
- La contraseña se almacena como hash SHA-256 sin sal (adecuado para el alcance académico; para producción usar PBKDF2/Argon2 con sal).
- Sin Docker, hay que tener MongoDB y Oracle disponibles localmente y cargar los scripts de `db/` antes de usar la app. La imagen de Oracle Free es pesada (~6.5 GB) y la primera inicialización demora ~1–2 minutos.
