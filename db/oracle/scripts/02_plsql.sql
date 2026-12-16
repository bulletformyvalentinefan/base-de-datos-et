SET DEFINE OFF
SET SQLBLANKLINES ON
WHENEVER SQLERROR EXIT SQL.SQLCODE

-- ============================================================
-- ORACLE · 02_plsql.sql
-- GUÍA RÁPIDA DE CONCEPTOS PARA LA DEFENSA:
--   PKG_CUENTAS
--     ├─ PR_REGISTRAR_USUARIO : INSERT + SAVEPOINT + excepciones predefinidas
--     ├─ PR_LOGIN             : cursor con parámetro + excepción definida E_CUENTA_BLOQUEADA
--     ├─ PR_DESBLOQUEAR_CUENTA, PR_LIMPIAR_AUDITORIA
--     └─ FN_ESTADO_CUENTA, FN_ES_ADMIN : funciones almacenadas
--   TRIGGERS
--     ├─ TRG_BLOQUEA_CUENTA        : trigger de fila (regla de 3 intentos)
--     ├─ TRG_AUDITORIA_CUENTA      : trigger de fila (auditoría de cambios)
--     └─ TRG_AUDITORIA_USUARIO_INS : trigger de sentencia (audita INSERT masivo)
--   PKG_RECORRIDOS
--     ├─ T_CONDUCTOR_REC      : RECORD compuesto
--     ├─ T_LISTA_PARADAS      : VARRAY (definido en 01_schema.sql)
--     ├─ FN_CALCULAR_TARIFA   : función con excepciones y RAISE_APPLICATION_ERROR
--     ├─ PR_LISTAR_CONDUCTORES: cursor con parámetro + RECORD + LOOP + JSON
--     └─ PR_RESUMEN_LINEAS    : cursor sin parámetro + 2 cursores con parámetro +
--                               loops anidados + VARRAY + JSON_OBJECT_T/ARRAY_T
-- ============================================================




-- ============================================================
-- PACKAGE 1 · PKG_CUENTAS
-- Especificación: declara procedimientos, funciones y la excepción propia.
-- ============================================================
CREATE OR REPLACE PACKAGE PKG_CUENTAS AS
  -- [EXCEPCIÓN DEFINIDA POR USUARIO] Se lanza cuando la cuenta está bloqueada.
  E_CUENTA_BLOQUEADA EXCEPTION;

  PROCEDURE PR_REGISTRAR_USUARIO(
    p_nombre  IN  VARCHAR2,
    p_rut     IN  VARCHAR2,
    p_correo  IN  VARCHAR2,
    p_clave   IN  VARCHAR2,
    p_exito   OUT NUMBER,
    p_mensaje OUT VARCHAR2
  );

  PROCEDURE PR_LOGIN(


    p_rut         IN  VARCHAR2,
    p_clave       IN  VARCHAR2,
    p_exito       OUT NUMBER,
    p_mensaje     OUT VARCHAR2,
    p_nombre_out  OUT VARCHAR2,
    p_usuario_out OUT VARCHAR2
  );

  PROCEDURE PR_DESBLOQUEAR_CUENTA(
    p_usuario IN  VARCHAR2,
    p_exito   OUT NUMBER,
    p_mensaje OUT VARCHAR2
  );

  PROCEDURE PR_LIMPIAR_AUDITORIA;

  FUNCTION FN_ESTADO_CUENTA(p_usuario IN VARCHAR2) RETURN VARCHAR2;

  FUNCTION FN_ES_ADMIN(p_usuario IN VARCHAR2) RETURN NUMBER;
END PKG_CUENTAS;
/

-- ============================================================
-- CUERPO DE PKG_CUENTAS
-- ============================================================
CREATE OR REPLACE PACKAGE BODY PKG_CUENTAS AS

  -- [FUNCIÓN AUXILIAR] Calcula el hash SHA-256 de la contraseña.
  FUNCTION FN_HASH(p_clave IN VARCHAR2) RETURN VARCHAR2 IS
    v_hash VARCHAR2(64);
  BEGIN
    -- STANDARD_HASH es función SQL; se invoca con SELECT para usarla desde PL/SQL.
    SELECT LOWER(RAWTOHEX(STANDARD_HASH(p_clave, 'SHA256'))) INTO v_hash FROM DUAL;
    RETURN v_hash;
  END FN_HASH;

  -- [FUNCIÓN AUXILIAR] Normaliza el RUT a la forma sin puntos: 12345678-9 / 12345678-K.
  FUNCTION FN_NORMALIZAR_RUT(p_rut IN VARCHAR2) RETURN VARCHAR2 IS
    v_sin VARCHAR2(30) := UPPER(REPLACE(REPLACE(REPLACE(TRIM(p_rut), '.', ''), ' ', ''), '-', ''));
  BEGIN
    IF LENGTH(v_sin) < 2 THEN
      RETURN v_sin;
    END IF;
    RETURN SUBSTR(v_sin, 1, LENGTH(v_sin) - 1) || '-' || SUBSTR(v_sin, -1);
  END FN_NORMALIZAR_RUT;

  -- [PROCEDURE] Registra usuario + cuenta + rol en una transacción con SAVEPOINT.
  -- Excepciones predefinidas usadas: DUP_VAL_ON_INDEX y NO_DATA_FOUND.
  PROCEDURE PR_REGISTRAR_USUARIO(
    p_nombre  IN  VARCHAR2,
    p_rut     IN  VARCHAR2,
    p_correo  IN  VARCHAR2,
    p_clave   IN  VARCHAR2,
    p_exito   OUT NUMBER,
    p_mensaje OUT VARCHAR2
  ) IS
    v_id_usuario USUARIO.id_usuario%TYPE;
    v_id_rol     ROL.id_rol%TYPE;
    v_nombre     VARCHAR2(80)  := TRIM(p_nombre);
    v_rut        VARCHAR2(20)  := FN_NORMALIZAR_RUT(p_rut);
    v_correo     VARCHAR2(120) := LOWER(TRIM(p_correo));
    v_hash       VARCHAR2(64);
  BEGIN
    p_exito := 0;
    p_mensaje := '';

    IF LENGTH(v_nombre) < 2 OR LENGTH(p_clave) < 6
       OR NOT REGEXP_LIKE(v_rut, '^[0-9]{7,8}-[0-9K]$')
       OR INSTR(v_correo, '@') = 0 OR INSTR(v_correo, '.') = 0 THEN
      p_mensaje := 'Revisa los datos: nombre, RUT válido, clave (6+) y correo válido.';
      RETURN;
    END IF;

    SAVEPOINT sp_registro;
    INSERT INTO USUARIO (nombre, rut, correo)
    VALUES (v_nombre, v_rut, v_correo)
    RETURNING id_usuario INTO v_id_usuario;

    v_hash := FN_HASH(p_clave);
    INSERT INTO CUENTA (id_usuario, usuario, clave_hash, estado)
    VALUES (v_id_usuario, v_rut, v_hash, 'ACTIVA');

    SELECT id_rol INTO v_id_rol FROM ROL WHERE nombre = 'PASAJERO';

    INSERT INTO USUARIO_ROL (id_usuario, id_rol)
    VALUES (v_id_usuario, v_id_rol);

    p_exito := 1;
    p_mensaje := 'Cuenta creada. Ya puedes ingresar con tu RUT y contraseña.';
  EXCEPTION
    -- [EXCEPCIONES PREDEFINIDAS] Deshacen solo hasta el savepoint del registro.
    WHEN DUP_VAL_ON_INDEX THEN
      ROLLBACK TO sp_registro;
      p_exito := 0;
      p_mensaje := 'El RUT o el correo ya están registrados.';
    WHEN NO_DATA_FOUND THEN
      ROLLBACK TO sp_registro;
      p_exito := 0;
      p_mensaje := 'Falta configurar el rol PASAJERO en el sistema.';
    WHEN OTHERS THEN
      ROLLBACK TO sp_registro;
      RAISE;
  END PR_REGISTRAR_USUARIO;

  -- [PROCEDURE] Valida login por RUT + contraseña, registra intentos y bloquea cuenta.
  -- Usa [CURSOR CON PARÁMETRO] c_cuenta(p_rut) y [EXCEPCIÓN DEFINIDA] E_CUENTA_BLOQUEADA.
  PROCEDURE PR_LOGIN(
    p_rut         IN  VARCHAR2,
    p_clave       IN  VARCHAR2,
    p_exito       OUT NUMBER,
    p_mensaje     OUT VARCHAR2,
    p_nombre_out  OUT VARCHAR2,
    p_usuario_out OUT VARCHAR2
  ) IS
    -- [CURSOR CON PARÁMETRO] Devuelve la cuenta asociada a un RUT.
    CURSOR c_cuenta(p_rut VARCHAR2) IS
      SELECT c.id_cuenta, c.usuario, c.clave_hash, c.estado, c.intentos_fallidos, u.nombre
        FROM CUENTA c
        JOIN USUARIO u ON u.id_usuario = c.id_usuario
       WHERE u.rut = p_rut;

    v_cuenta   c_cuenta%ROWTYPE;
    v_estado   CUENTA.estado%TYPE;
    v_intentos CUENTA.intentos_fallidos%TYPE;
    v_hash     VARCHAR2(64);
    v_rut      VARCHAR2(20) := FN_NORMALIZAR_RUT(p_rut);
  BEGIN
    p_exito := 0;
    p_nombre_out := NULL;
    p_usuario_out := NULL;

    OPEN c_cuenta(v_rut);
    FETCH c_cuenta INTO v_cuenta;
    IF c_cuenta%NOTFOUND THEN
      CLOSE c_cuenta;
      p_mensaje := 'RUT o contraseña incorrectos.';
      RETURN;
    END IF;
    CLOSE c_cuenta;

    -- [EXCEPCIÓN DEFINIDA POR USUARIO] Se captura en el bloque EXCEPTION de abajo.
    IF v_cuenta.estado = 'BLOQUEADA' THEN
      RAISE E_CUENTA_BLOQUEADA;
    END IF;

    v_hash := FN_HASH(p_clave);
    IF v_cuenta.clave_hash = v_hash THEN
      INSERT INTO INTENTO_LOGIN (id_cuenta, exito) VALUES (v_cuenta.id_cuenta, 1);
      UPDATE CUENTA
         SET intentos_fallidos = 0,
             ultimo_acceso = SYSTIMESTAMP
       WHERE id_cuenta = v_cuenta.id_cuenta;

      p_exito := 1;
      p_nombre_out := v_cuenta.nombre;
      p_usuario_out := v_cuenta.usuario;
      p_mensaje := 'Bienvenido/a, ' || v_cuenta.nombre || '.';
    ELSE
      INSERT INTO INTENTO_LOGIN (id_cuenta, exito) VALUES (v_cuenta.id_cuenta, 0);

      -- TRG_BLOQUEA_CUENTA cambia el estado a BLOQUEADA al llegar a 3 intentos.
      UPDATE CUENTA
         SET intentos_fallidos = LEAST(intentos_fallidos + 1, 3)
       WHERE id_cuenta = v_cuenta.id_cuenta;

      SELECT estado, intentos_fallidos
        INTO v_estado, v_intentos
        FROM CUENTA
       WHERE id_cuenta = v_cuenta.id_cuenta;

      IF v_estado = 'BLOQUEADA' THEN
        p_mensaje := 'Cuenta bloqueada tras 3 intentos fallidos.';
      ELSE
        p_mensaje := 'Credenciales incorrectas. Te quedan ' || TO_CHAR(3 - v_intentos) || ' intento(s).';
      END IF;
    END IF;
  EXCEPTION
    WHEN E_CUENTA_BLOQUEADA THEN
      p_exito := 0;
      p_mensaje := 'Cuenta bloqueada tras 3 intentos fallidos. Contacta a un administrador para desbloquearla.';
  END PR_LOGIN;

  -- [PROCEDURE] Desbloquea una cuenta y reinicia intentos fallidos.
  PROCEDURE PR_DESBLOQUEAR_CUENTA(
    p_usuario IN  VARCHAR2,
    p_exito   OUT NUMBER,
    p_mensaje OUT VARCHAR2
  ) IS
  BEGIN
    UPDATE CUENTA
       SET estado = 'ACTIVA',
           intentos_fallidos = 0,
           fecha_bloqueo = NULL
     WHERE usuario = LOWER(TRIM(p_usuario));

    IF SQL%ROWCOUNT = 0 THEN
      p_exito := 0;
      p_mensaje := 'No existe la cuenta indicada.';
    ELSE
      p_exito := 1;
      p_mensaje := 'Cuenta desbloqueada.';
    END IF;
  END PR_DESBLOQUEAR_CUENTA;

  -- [PROCEDURE] Limpia registros de auditoría de más de 90 días.
  PROCEDURE PR_LIMPIAR_AUDITORIA IS
  BEGIN
    DELETE FROM AUDITORIA
     WHERE fecha < SYSTIMESTAMP - INTERVAL '90' DAY;
  END PR_LIMPIAR_AUDITORIA;

  -- [FUNCTION] Devuelve texto con estado e intentos fallidos de una cuenta.
  FUNCTION FN_ESTADO_CUENTA(p_usuario IN VARCHAR2) RETURN VARCHAR2 IS
    v_estado   CUENTA.estado%TYPE;
    v_intentos CUENTA.intentos_fallidos%TYPE;
  BEGIN
    SELECT estado, intentos_fallidos
      INTO v_estado, v_intentos
      FROM CUENTA
     WHERE usuario = LOWER(TRIM(p_usuario));

    RETURN v_estado || ' (' || v_intentos || ' intentos fallidos)';
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RETURN 'NO_EXISTE';
  END FN_ESTADO_CUENTA;

  -- [FUNCTION] Devuelve 1 si la cuenta está activa y tiene el rol ADMINISTRADOR; 0 en otro caso.
  FUNCTION FN_ES_ADMIN(p_usuario IN VARCHAR2) RETURN NUMBER IS
    v_total NUMBER;
  BEGIN
    SELECT COUNT(*)
      INTO v_total
      FROM CUENTA c
      JOIN USUARIO_ROL ur ON ur.id_usuario = c.id_usuario
      JOIN ROL r          ON r.id_rol = ur.id_rol
     WHERE c.usuario = LOWER(TRIM(p_usuario))
       AND c.estado = 'ACTIVA'
       AND r.nombre = 'ADMINISTRADOR';

    RETURN v_total;
  END FN_ES_ADMIN;

END PKG_CUENTAS;
/

-- ============================================================
-- TRIGGERS · REGLAS DE NEGOCIO Y AUDITORÍA
-- ============================================================

-- [TRIGGER DE FILA] BEFORE UPDATE: bloquea la cuenta al tercer intento fallido.
CREATE OR REPLACE TRIGGER TRG_BLOQUEA_CUENTA
BEFORE UPDATE ON CUENTA
FOR EACH ROW
BEGIN
  IF :NEW.intentos_fallidos >= 3 AND :OLD.estado = 'ACTIVA' THEN
    :NEW.intentos_fallidos := 3;
    :NEW.estado := 'BLOQUEADA';
    :NEW.fecha_bloqueo := SYSTIMESTAMP;
  ELSIF :NEW.intentos_fallidos = 0 AND :NEW.estado = 'ACTIVA' THEN
    :NEW.fecha_bloqueo := NULL;
  END IF;
END;
/

-- [TRIGGER DE FILA] AFTER UPDATE: audita cada cambio de estado/intentos de CUENTA.
CREATE OR REPLACE TRIGGER TRG_AUDITORIA_CUENTA
AFTER UPDATE ON CUENTA
FOR EACH ROW
BEGIN
  IF :OLD.estado <> :NEW.estado
     OR :OLD.intentos_fallidos <> :NEW.intentos_fallidos
     OR (:OLD.fecha_bloqueo IS NULL AND :NEW.fecha_bloqueo IS NOT NULL)
     OR (:OLD.fecha_bloqueo IS NOT NULL AND :NEW.fecha_bloqueo IS NULL) THEN
    INSERT INTO AUDITORIA (tabla, accion, detalle)
    VALUES (
      'CUENTA',
      'UPDATE',
      'usuario=' || :OLD.usuario ||
      ' estado=' || :OLD.estado || '->' || :NEW.estado ||
      ' intentos=' || :NEW.intentos_fallidos ||
      ' bloqueo=' || NVL(TO_CHAR(:NEW.fecha_bloqueo, 'YYYY-MM-DD HH24:MI:SS'), 'ninguno')
    );
  END IF;
END;
/

-- [TRIGGER DE SENTENCIA] AFTER INSERT: audita una inserción en USUARIO una sola vez.
CREATE OR REPLACE TRIGGER TRG_AUDITORIA_USUARIO_INS
AFTER INSERT ON USUARIO
BEGIN
  INSERT INTO AUDITORIA (tabla, accion, detalle)
  VALUES ('USUARIO', 'INSERT', 'Alta de usuario en tabla USUARIO');
END;
/

  -- ============================================================
-- PACKAGE 2 · PKG_RECORRIDOS
-- Especificación: tipos compuestos, funciones y procedimientos de consulta.
-- ============================================================
CREATE OR REPLACE PACKAGE PKG_RECORRIDOS AS
  -- [RECORD] Estructura compuesta que representa un conductor con su vehículo y línea.
  TYPE T_CONDUCTOR_REC IS RECORD (
    id_conductor CONDUCTOR.id_conductor%TYPE,
    nombre       CONDUCTOR.nombre%TYPE,
    rut          CONDUCTOR.rut%TYPE,
    patente      VEHICULO.patente%TYPE,
    id_vehiculo  VEHICULO.id_vehiculo%TYPE,
    id_linea     LINEA.id_linea%TYPE,
    nombre_linea LINEA.nombre%TYPE
  );

  -- [FUNCTION] Calcula tarifa normal/estudiante/adulto mayor con descuentos.
  FUNCTION FN_CALCULAR_TARIFA(
    p_id_linea      IN VARCHAR2,
    p_tipo_pasajero IN VARCHAR2
  ) RETURN NUMBER;

  -- [FUNCTION SIN PARÁMETROS] Cuenta todas las paradas registradas.
  FUNCTION FN_TOTAL_PARADAS RETURN NUMBER;

  -- [PROCEDURE] Lista conductores activos usando cursor + RECORD + JSON.
  PROCEDURE PR_LISTAR_CONDUCTORES(
    p_id_linea IN  VARCHAR2,
    p_json     OUT VARCHAR2
  );

  -- [PROCEDURE] Genera resumen de líneas usando cursores anidados y VARRAY.
  PROCEDURE PR_RESUMEN_LINEAS(
    p_json OUT VARCHAR2
  );
END PKG_RECORRIDOS;
/

-- ============================================================
-- CUERPO DE PKG_RECORRIDOS
-- ============================================================
CREATE OR REPLACE PACKAGE BODY PKG_RECORRIDOS AS

  -- [FUNCTION] Calcula la tarifa final aplicando el porcentaje de descuento.
  -- [EXCEPCIONES] Usa NO_DATA_FOUND / TOO_MANY_ROWS y RAISE_APPLICATION_ERROR.
  FUNCTION FN_CALCULAR_TARIFA(
    p_id_linea      IN VARCHAR2,
    p_tipo_pasajero IN VARCHAR2
  ) RETURN NUMBER IS
    v_tipo VARCHAR2(20) := UPPER(TRIM(p_tipo_pasajero));
    v_base TARIFA.precio%TYPE;
    v_desc DESCUENTO.porcentaje%TYPE := 0;
  BEGIN
    IF v_tipo NOT IN ('NORMAL', 'ESTUDIANTE', 'ADULTO_MAYOR') THEN
      RAISE_APPLICATION_ERROR(-20011, 'Tipo de pasajero no válido: ' || p_tipo_pasajero, TRUE);
    END IF;

    SELECT precio
      INTO v_base
      FROM TARIFA
     WHERE id_linea = p_id_linea
       AND tipo_pasajero = 'NORMAL';

    IF v_tipo <> 'NORMAL' THEN
      BEGIN
        SELECT porcentaje
          INTO v_desc
          FROM DESCUENTO
         WHERE id_linea = p_id_linea
           AND tipo_pasajero = v_tipo;
      EXCEPTION
        WHEN NO_DATA_FOUND THEN
          v_desc := 0;
      END;
    END IF;

    RETURN ROUND(v_base * (1 - v_desc / 100));
  EXCEPTION
    WHEN NO_DATA_FOUND THEN
      RAISE_APPLICATION_ERROR(-20010, 'No existe tarifa base para la línea ' || p_id_linea, TRUE);
    WHEN TOO_MANY_ROWS THEN
      RAISE_APPLICATION_ERROR(-20012, 'Hay más de una tarifa base para la línea ' || p_id_linea, TRUE);
  END FN_CALCULAR_TARIFA;

  -- [FUNCTION SIN PARÁMETROS] Devuelve COUNT(*) de la tabla PARADA.
  FUNCTION FN_TOTAL_PARADAS RETURN NUMBER IS
    v_total NUMBER;
  BEGIN
    SELECT COUNT(*) INTO v_total FROM PARADA;
    RETURN v_total;
  END FN_TOTAL_PARADAS;

  -- [PROCEDURE] Recorre el cursor, carga cada fila en un RECORD y arma un JSON.
  PROCEDURE PR_LISTAR_CONDUCTORES(
    p_id_linea IN  VARCHAR2,
    p_json     OUT VARCHAR2
  ) IS
    -- [CURSOR CON PARÁMETRO] Filtra opcionalmente por línea.
    CURSOR c_conductores(p_linea VARCHAR2) IS
      SELECT c.id_conductor, c.nombre, c.rut, v.patente, v.id_vehiculo, l.id_linea, l.nombre AS nombre_linea
        FROM CONDUCTOR c
        JOIN ASIGNACION a ON a.id_conductor = c.id_conductor
        JOIN VEHICULO v   ON v.id_vehiculo = a.id_vehiculo
        JOIN LINEA l      ON l.id_linea = a.id_linea
       WHERE c.estado = 'ACTIVO'
         AND (p_linea IS NULL OR a.id_linea = p_linea)
       ORDER BY l.id_linea, c.nombre;

    -- [RECORD] Variable compuesta del tipo T_CONDUCTOR_REC.
    v_rec   T_CONDUCTOR_REC;
    v_item  JSON_OBJECT_T;
    v_lista JSON_ARRAY_T := JSON_ARRAY_T();
  BEGIN
    OPEN c_conductores(p_id_linea);
    LOOP
      -- [LOOP + RECORD] Cada fila del cursor se guarda en el RECORD v_rec.
      FETCH c_conductores INTO v_rec;
      EXIT WHEN c_conductores%NOTFOUND;

      v_item := JSON_OBJECT_T();
      v_item.put('id_conductor', v_rec.id_conductor);
      v_item.put('nombre', v_rec.nombre);
      v_item.put('rut', v_rec.rut);
      v_item.put('patente', v_rec.patente);
      v_item.put('id_vehiculo', v_rec.id_vehiculo);
      v_item.put('id_linea', v_rec.id_linea);
      v_item.put('nombre_linea', v_rec.nombre_linea);
      v_lista.append(v_item);
    END LOOP;
    CLOSE c_conductores;

    p_json := v_lista.to_string;
  EXCEPTION
    -- [EXCEPCIÓN] Garantiza cerrar el cursor explícito antes de propagar el error.
    WHEN OTHERS THEN
      IF c_conductores%ISOPEN THEN
        CLOSE c_conductores;
      END IF;
      RAISE;
  END PR_LISTAR_CONDUCTORES;

  -- [PROCEDURE] Genera JSON de todas las líneas con conductores, paradas y tarifas.
  -- Usa: 1 cursor sin parámetro + 2 cursores con parámetro + 2 loops anidados y un VARRAY.
  PROCEDURE PR_RESUMEN_LINEAS(p_json OUT VARCHAR2) IS
    -- [CURSOR SIN PARÁMETRO] Recorre todas las líneas activas.
    CURSOR c_lineas IS
      SELECT id_linea, nombre, color
        FROM LINEA
       WHERE estado = 'ACTIVA'
       ORDER BY id_linea;

    -- [CURSOR CON PARÁMETRO] Paradas de una línea determinada.
    CURSOR c_paradas(p_linea VARCHAR2) IS
      SELECT nombre
        FROM PARADA
       WHERE id_linea = p_linea
       ORDER BY orden;

    -- [CURSOR CON PARÁMETRO] Conductores/vehículos asignados a una línea.
    CURSOR c_asignacion(p_linea VARCHAR2) IS
      SELECT c.nombre AS conductor, v.patente, a.turno
        FROM ASIGNACION a
        JOIN CONDUCTOR c ON c.id_conductor = a.id_conductor
        JOIN VEHICULO v  ON v.id_vehiculo = a.id_vehiculo
       WHERE a.id_linea = p_linea
       ORDER BY a.id_asignacion;

    -- [VARRAY] Almacena los nombres de las paradas de una línea.
    v_paradas     T_LISTA_PARADAS;
    v_linea_obj   JSON_OBJECT_T;
    v_tarifas     JSON_OBJECT_T;
    v_conductor   JSON_OBJECT_T;
    v_conductores JSON_ARRAY_T;
    v_arr_paradas JSON_ARRAY_T;
    v_resultado   JSON_ARRAY_T := JSON_ARRAY_T();
  BEGIN
    -- [LOOP EXTERNO] Una iteración por cada línea activa (cursor sin parámetro).
    FOR rl IN c_lineas LOOP
      -- [VARRAY] Se inicializa y llena con EXTEND; luego se convierte a JSON_ARRAY_T.
      v_paradas := T_LISTA_PARADAS();
      -- [LOOP ANIDADO 1] Paradas de la línea actual (cursor con parámetro).
      FOR rp IN c_paradas(rl.id_linea) LOOP
        v_paradas.EXTEND;
        v_paradas(v_paradas.COUNT) := rp.nombre;
      END LOOP;

      -- Una línea puede tener varios conductores asignados en distintos turnos.
      v_conductores := JSON_ARRAY_T();
      -- [LOOP ANIDADO 2] Conductores de la línea actual (cursor con parámetro).
      FOR ra IN c_asignacion(rl.id_linea) LOOP
        v_conductor := JSON_OBJECT_T();
        v_conductor.put('nombre', ra.conductor);
        v_conductor.put('patente', ra.patente);
        v_conductor.put('turno', ra.turno);
        v_conductores.append(v_conductor);
      END LOOP;

      -- [FUNCIÓN] Reutiliza FN_CALCULAR_TARIFA dentro del package.
      v_tarifas := JSON_OBJECT_T();
      v_tarifas.put('normal', FN_CALCULAR_TARIFA(rl.id_linea, 'NORMAL'));
      v_tarifas.put('estudiante', FN_CALCULAR_TARIFA(rl.id_linea, 'ESTUDIANTE'));
      v_tarifas.put('adulto_mayor', FN_CALCULAR_TARIFA(rl.id_linea, 'ADULTO_MAYOR'));

      -- [VARRAY] Se recorre el arreglo por índice para pasarlo a JSON.
      v_arr_paradas := JSON_ARRAY_T();
      FOR i IN 1 .. v_paradas.COUNT LOOP
        v_arr_paradas.append(v_paradas(i));
      END LOOP;

      v_linea_obj := JSON_OBJECT_T();
      v_linea_obj.put('id_linea', rl.id_linea);
      v_linea_obj.put('nombre', rl.nombre);
      v_linea_obj.put('color', rl.color);
      v_linea_obj.put('conductores', v_conductores);
      v_linea_obj.put('tarifas', v_tarifas);
      v_linea_obj.put('paradas', v_arr_paradas);
      v_resultado.append(v_linea_obj);
    END LOOP;

    p_json := v_resultado.to_string;
  END PR_RESUMEN_LINEAS;

END PKG_RECORRIDOS;
/
