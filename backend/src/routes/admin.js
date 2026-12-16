// ============================================================
// ORACLE · ADMINISTRACIÓN DE CUENTAS Y AUDITORÍA
//   GET  /cuentas              -> FN_ESTADO_CUENTA por cada cuenta
//   POST /cuentas/:usuario/... -> PR_DESBLOQUEAR_CUENTA (procedure)
//   GET  /auditoria            -> registros generados por los triggers
//   POST /auditoria/limpiar    -> PR_LIMPIAR_AUDITORIA (procedure sin parámetros)
// ============================================================
import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { bindIn, bindOutNumero, bindOutTexto, conOracle } from "../db/oracle.js";
import { validar } from "../lib/http.js";
import { soloAdmin } from "../lib/sesion.js";
import { usuarioParamsSchema } from "../schemas.js";

export const adminRouter = new Hono();

adminRouter.use("*", soloAdmin);

adminRouter.get("/cuentas", async (c) => {
  const cuentas = await conOracle(async (conn) => {
    const res = await conn.execute(
      `SELECT c.usuario, u.nombre, c.estado, PKG_CUENTAS.FN_ESTADO_CUENTA(c.usuario) AS detalle
         FROM CUENTA c
         JOIN USUARIO u ON u.id_usuario = c.id_usuario
        ORDER BY c.estado DESC, c.usuario`
    );
    return res.rows.map((f) => ({
      usuario: f.USUARIO,
      nombre: f.NOMBRE,
      bloqueada: f.ESTADO === "BLOQUEADA",
      detalle: f.DETALLE
    }));
  });
  return c.json({ cuentas });
});

adminRouter.post("/cuentas/:usuario/desbloquear", async (c) => {
  const { usuario } = validar({ usuario: c.req.param("usuario") }, usuarioParamsSchema);
  const out = await conOracle(async (conn) => {
    const res = await conn.execute(
      "BEGIN PKG_CUENTAS.PR_DESBLOQUEAR_CUENTA(:usuario, :exito, :mensaje); END;",
      { usuario: bindIn(usuario), exito: bindOutNumero(), mensaje: bindOutTexto(400) }
    );
    return res.outBinds;
  }, { commit: true });

  if (Number(out.exito) !== 1) throw new HTTPException(404, { message: out.mensaje });
  return c.json({ ok: true, mensaje: out.mensaje });
});

adminRouter.get("/auditoria", async (c) => {
  const auditoria = await conOracle(async (conn) => {
    const res = await conn.execute(
      `SELECT tabla, accion, detalle, fecha
         FROM AUDITORIA
        ORDER BY fecha DESC, id_auditoria DESC
        FETCH FIRST 50 ROWS ONLY`
    );
    return res.rows.map((f) => ({ tabla: f.TABLA, accion: f.ACCION, detalle: f.DETALLE, fecha: f.FECHA }));
  });
  return c.json({ auditoria });
});

adminRouter.post("/auditoria/limpiar", async (c) => {
  const eliminados = await conOracle(async (conn) => {
    const contar = async () => {
      const res = await conn.execute("SELECT COUNT(*) AS total FROM AUDITORIA");
      return res.rows[0].TOTAL;
    };
    const antes = await contar();
    await conn.execute("BEGIN PKG_CUENTAS.PR_LIMPIAR_AUDITORIA; END;");
    return antes - await contar();
  }, { commit: true });
  return c.json({ ok: true, eliminados });
});
