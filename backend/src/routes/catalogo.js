// ============================================================
// ORACLE · INTEGRACIÓN DE PKG_RECORRIDOS DESDE LA API
//   GET /conductores      -> PR_LISTAR_CONDUCTORES (cursor + RECORD + JSON)
//   GET /lineas           -> PR_RESUMEN_LINEAS (cursores anidados + VARRAY)
//   GET /tarifa/:linea/:tipo -> FN_CALCULAR_TARIFA (función)
//   GET /estadisticas     -> FN_TOTAL_PARADAS (función sin parámetros)
// ============================================================
import { Hono } from "hono";
import { bindIn, bindOutTexto, conOracle } from "../db/oracle.js";
import { validar } from "../lib/http.js";
import { lineaQuerySchema, tarifaParamsSchema } from "../schemas.js";

export const catalogoRouter = new Hono();

catalogoRouter.get("/conductores", async (c) => {
  const { linea } = validar({ linea: c.req.query("linea") || undefined }, lineaQuerySchema);
  const json = await conOracle(async (conn) => {
    const res = await conn.execute(
      "BEGIN PKG_RECORRIDOS.PR_LISTAR_CONDUCTORES(:linea, :json); END;",
      { linea: bindIn(linea ?? ""), json: bindOutTexto(32767) }
    );
    return res.outBinds.json;
  });
  return c.json(JSON.parse(json));
});

catalogoRouter.get("/lineas", async (c) => {
  const json = await conOracle(async (conn) => {
    const res = await conn.execute(
      "BEGIN PKG_RECORRIDOS.PR_RESUMEN_LINEAS(:json); END;",
      { json: bindOutTexto(32767) }
    );
    return res.outBinds.json;
  });
  return c.json(JSON.parse(json));
});

catalogoRouter.get("/tarifa/:linea/:tipo", async (c) => {
  const { linea, tipo } = validar(
    { linea: c.req.param("linea"), tipo: c.req.param("tipo").toUpperCase() },
    tarifaParamsSchema
  );
  const valor = await conOracle(async (conn) => {
    const res = await conn.execute(
      "SELECT PKG_RECORRIDOS.FN_CALCULAR_TARIFA(:linea, :tipo) AS valor FROM DUAL",
      { linea: bindIn(linea), tipo: bindIn(tipo) }
    );
    return res.rows[0].VALOR;
  });
  return c.json({ id_linea: linea, tipo, valor });
});

catalogoRouter.get("/estadisticas", async (c) => {
  const total = await conOracle(async (conn) => {
    const res = await conn.execute(
      "SELECT PKG_RECORRIDOS.FN_TOTAL_PARADAS AS total_paradas FROM DUAL"
    );
    return res.rows[0].TOTAL_PARADAS;
  });
  return c.json({ total_paradas: Number(total) });
});
