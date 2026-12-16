SET DEFINE OFF
SET SQLBLANKLINES ON
WHENEVER SQLERROR EXIT SQL.SQLCODE

-- ============================================================
-- ORACLE · 03_seed.sql
-- CONCEPTO: carga inicial de datos fijos y cuentas de prueba.
--   • No se escriben IDs IDENTITY: las FK se resuelven por clave natural.
--   • Las claves se guardan como SHA-256 de ejemplo (alcance académico).
--   • El registro de auditoría antiguo permite probar PR_LIMPIAR_AUDITORIA.
-- CUENTAS DE PRUEBA:
--   • 11.111.111-1 / pasajero123  -> rol PASAJERO
--   • 22.222.222-2 / admin123     -> rol ADMINISTRADOR
-- ============================================================

-- [DATOS] Roles del sistema.
INSERT INTO ROL (nombre, descripcion) VALUES ('PASAJERO', 'Consulta recorridos, reporta ocupación y comenta');
INSERT INTO ROL (nombre, descripcion) VALUES ('ADMINISTRADOR', 'Gestiona cuentas y datos fijos del sistema');
INSERT INTO ROL (nombre, descripcion) VALUES ('CONDUCTOR', 'Conductor registrado en el sistema');

-- [DATOS] Cuentas de prueba y asignación de roles (login por RUT).
INSERT INTO USUARIO (nombre, rut, correo) VALUES ('Pasajero Demo', '11111111-1', 'pasajero@turecorrido.cl');
INSERT INTO CUENTA (id_usuario, usuario, clave_hash, estado)
SELECT id_usuario, 'pasajero', LOWER(RAWTOHEX(STANDARD_HASH('pasajero123', 'SHA256'))), 'ACTIVA'
  FROM USUARIO
 WHERE correo = 'pasajero@turecorrido.cl';
INSERT INTO USUARIO_ROL (id_usuario, id_rol)
SELECT u.id_usuario, r.id_rol
  FROM USUARIO u, ROL r
 WHERE u.correo = 'pasajero@turecorrido.cl' AND r.nombre = 'PASAJERO';

INSERT INTO USUARIO (nombre, rut, correo) VALUES ('Administrador', '22222222-2', 'admin@turecorrido.cl');
INSERT INTO CUENTA (id_usuario, usuario, clave_hash, estado)
SELECT id_usuario, 'admin', LOWER(RAWTOHEX(STANDARD_HASH('admin123', 'SHA256'))), 'ACTIVA'
  FROM USUARIO
 WHERE correo = 'admin@turecorrido.cl';
INSERT INTO USUARIO_ROL (id_usuario, id_rol)
SELECT u.id_usuario, r.id_rol
  FROM USUARIO u, ROL r
 WHERE u.correo = 'admin@turecorrido.cl' AND r.nombre = 'ADMINISTRADOR';

-- ============================================================
-- BLOQUE OPERACIÓN · Empresa, conductores, vehículos, líneas y paradas.
-- ============================================================

INSERT INTO EMPRESA (nombre, rut) VALUES ('Transportes Puerto Montt', '76.123.456-7');

-- [DATOS] Conductores y vehículos de la empresa.
INSERT INTO CONDUCTOR (id_empresa, rut, nombre, telefono, licencia, estado)
SELECT id_empresa, '12.345.678-9', 'Carlos Muñoz', '+56 9 1111 1111', 'A2-10234', 'ACTIVO'
  FROM EMPRESA WHERE rut = '76.123.456-7';

INSERT INTO CONDUCTOR (id_empresa, rut, nombre, telefono, licencia, estado)
SELECT id_empresa, '13.456.789-0', 'María Soto', '+56 9 2222 2222', 'A2-20456', 'ACTIVO'
  FROM EMPRESA WHERE rut = '76.123.456-7';

INSERT INTO CONDUCTOR (id_empresa, rut, nombre, telefono, licencia, estado)
SELECT id_empresa, '14.567.890-1', 'Pedro González', '+56 9 3333 3333', 'A2-30789', 'ACTIVO'
  FROM EMPRESA WHERE rut = '76.123.456-7';

INSERT INTO CONDUCTOR (id_empresa, rut, nombre, telefono, licencia, estado)
SELECT id_empresa, '15.678.901-2', 'Juan Pérez', '+56 9 4444 4444', 'A2-40112', 'ACTIVO'
  FROM EMPRESA WHERE rut = '76.123.456-7';

INSERT INTO VEHICULO (id_empresa, patente, modelo, capacidad, estado)
SELECT id_empresa, 'HGFD-34', 'Mercedes-Benz Accelo', 45, 'OPERATIVO'
  FROM EMPRESA WHERE rut = '76.123.456-7';

INSERT INTO VEHICULO (id_empresa, patente, modelo, capacidad, estado)
SELECT id_empresa, 'KJTR-21', 'Chevrolet NPR', 40, 'OPERATIVO'
  FROM EMPRESA WHERE rut = '76.123.456-7';

INSERT INTO VEHICULO (id_empresa, patente, modelo, capacidad, estado)
SELECT id_empresa, 'LMRT-58', 'Hyundai County', 42, 'OPERATIVO'
  FROM EMPRESA WHERE rut = '76.123.456-7';

INSERT INTO VEHICULO (id_empresa, patente, modelo, capacidad, estado)
SELECT id_empresa, 'BCDF-11', 'Foton View', 38, 'OPERATIVO'
  FROM EMPRESA WHERE rut = '76.123.456-7';

-- [DATOS] Líneas y paradas base usadas por PKG_RECORRIDOS.PR_RESUMEN_LINEAS.
INSERT INTO LINEA (id_linea, id_empresa, nombre, color, estado)
SELECT '104', id_empresa, 'Carretera', '#C63A1F', 'ACTIVA' FROM EMPRESA WHERE rut = '76.123.456-7';
INSERT INTO LINEA (id_linea, id_empresa, nombre, color, estado)
SELECT '5', id_empresa, 'Costanera', '#176B64', 'ACTIVA' FROM EMPRESA WHERE rut = '76.123.456-7';
INSERT INTO LINEA (id_linea, id_empresa, nombre, color, estado)
SELECT '13', id_empresa, 'Alerce', '#96690A', 'ACTIVA' FROM EMPRESA WHERE rut = '76.123.456-7';

INSERT INTO PARADA (id_linea, nombre, orden, latitud, longitud) VALUES ('104', 'Terminal de Buses', 1, -41.47674, -72.94979);
INSERT INTO PARADA (id_linea, nombre, orden, latitud, longitud) VALUES ('104', 'Paso Nivel', 2, -41.46486, -72.95407);
INSERT INTO PARADA (id_linea, nombre, orden, latitud, longitud) VALUES ('104', 'Hospital', 3, -41.44925, -72.95726);

INSERT INTO PARADA (id_linea, nombre, orden, latitud, longitud) VALUES ('5', 'Angelmó', 1, -41.48555, -72.96325);
INSERT INTO PARADA (id_linea, nombre, orden, latitud, longitud) VALUES ('5', 'Costanera Centro', 2, -41.47444, -72.93350);
INSERT INTO PARADA (id_linea, nombre, orden, latitud, longitud) VALUES ('5', 'Pelluco', 3, -41.48521, -72.90752);

INSERT INTO PARADA (id_linea, nombre, orden, latitud, longitud) VALUES ('13', 'Terminal de Buses', 1, -41.47674, -72.94979);
INSERT INTO PARADA (id_linea, nombre, orden, latitud, longitud) VALUES ('13', 'Camino a Alerce', 2, -41.44486, -72.93000);
INSERT INTO PARADA (id_linea, nombre, orden, latitud, longitud) VALUES ('13', 'Alerce', 3, -41.39392, -72.91463);

-- [DATOS] Tarifas normales y porcentajes de descuento.
INSERT INTO TARIFA (id_linea, tipo_pasajero, precio) VALUES ('104', 'NORMAL', 800);
INSERT INTO TARIFA (id_linea, tipo_pasajero, precio) VALUES ('5', 'NORMAL', 750);
INSERT INTO TARIFA (id_linea, tipo_pasajero, precio) VALUES ('13', 'NORMAL', 900);

INSERT INTO DESCUENTO (id_linea, tipo_pasajero, porcentaje, descripcion) VALUES ('104', 'ESTUDIANTE', 68.75, 'Tarifa estudiante línea Carretera');
INSERT INTO DESCUENTO (id_linea, tipo_pasajero, porcentaje, descripcion) VALUES ('104', 'ADULTO_MAYOR', 81.25, 'Tarifa adulto mayor línea Carretera');
INSERT INTO DESCUENTO (id_linea, tipo_pasajero, porcentaje, descripcion) VALUES ('5', 'ESTUDIANTE', 66.67, 'Tarifa estudiante línea Costanera');
INSERT INTO DESCUENTO (id_linea, tipo_pasajero, porcentaje, descripcion) VALUES ('5', 'ADULTO_MAYOR', 80.00, 'Tarifa adulto mayor línea Costanera');
INSERT INTO DESCUENTO (id_linea, tipo_pasajero, porcentaje, descripcion) VALUES ('13', 'ESTUDIANTE', 66.67, 'Tarifa estudiante línea Alerce');
INSERT INTO DESCUENTO (id_linea, tipo_pasajero, porcentaje, descripcion) VALUES ('13', 'ADULTO_MAYOR', 83.33, 'Tarifa adulto mayor línea Alerce');

-- [DATOS] Asignaciones conductor-vehículo-línea consultadas por cursores de PKG_RECORRIDOS.
INSERT INTO ASIGNACION (id_linea, id_conductor, id_vehiculo, turno)
SELECT '104', c.id_conductor, v.id_vehiculo, 'COMPLETO'
  FROM CONDUCTOR c, VEHICULO v
 WHERE c.rut = '12.345.678-9' AND v.patente = 'HGFD-34';

INSERT INTO ASIGNACION (id_linea, id_conductor, id_vehiculo, turno)
SELECT '5', c.id_conductor, v.id_vehiculo, 'COMPLETO'
  FROM CONDUCTOR c, VEHICULO v
 WHERE c.rut = '13.456.789-0' AND v.patente = 'KJTR-21';

INSERT INTO ASIGNACION (id_linea, id_conductor, id_vehiculo, turno)
SELECT '13', c.id_conductor, v.id_vehiculo, 'COMPLETO'
  FROM CONDUCTOR c, VEHICULO v
 WHERE c.rut = '14.567.890-1' AND v.patente = 'LMRT-58';

INSERT INTO ASIGNACION (id_linea, id_conductor, id_vehiculo, turno)
SELECT '104', c.id_conductor, v.id_vehiculo, 'TARDE'
  FROM CONDUCTOR c, VEHICULO v
 WHERE c.rut = '15.678.901-2' AND v.patente = 'BCDF-11';

-- [AUDITORÍA] Registro antiguo de ejemplo: permite ver el efecto de PR_LIMPIAR_AUDITORIA (>90 días).
INSERT INTO AUDITORIA (tabla, accion, detalle, fecha)
VALUES ('CUENTA', 'UPDATE', 'Registro de ejemplo con más de 90 días', SYSTIMESTAMP - INTERVAL '120' DAY(3));

COMMIT;
