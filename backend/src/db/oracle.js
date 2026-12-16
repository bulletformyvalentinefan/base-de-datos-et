// ============================================================
// ORACLE · CONEXIÓN Y HELPERS DE LLAMADA A PL/SQL
// - createPool: pool de conexiones hacia Oracle Free
// - conOracle: maneja commit/rollback y cierre de conexión
// - bindIn / bindOutNumero / bindOutTexto: bindings para llamar packages
// ============================================================
import oracledb from "oracledb";
import { config } from "../config.js";

oracledb.outFormat = oracledb.OUT_FORMAT_OBJECT;

let pool = null;

export async function conectarOracle() {
  pool = await oracledb.createPool({
    user: config.oracleUser,
    password: config.oraclePassword,
    connectString: config.oracleDsn,
    poolMin: 1,
    poolMax: 5,
    poolIncrement: 1
  });
}

function obtenerPool() {
  if (!pool) throw new Error("Oracle no está conectado.");
  return pool;
}

export async function conOracle(fn, { commit = false } = {}) {
  const conn = await obtenerPool().getConnection();
  try {
    const resultado = await fn(conn);
    if (commit) await conn.commit();
    return resultado;
  } catch (error) {
    if (commit) {
      try {
        await conn.rollback();
      } catch {
        // La conexión se descarta al cerrarse; se propaga el error original.
      }
    }
    throw error;
  } finally {
    await conn.close();
  }
}

export const bindIn = (valor) => ({
  dir: oracledb.BIND_IN,
  val: valor,
  type: oracledb.STRING
});

export const bindOutNumero = () => ({
  dir: oracledb.BIND_OUT,
  type: oracledb.NUMBER
});

export const bindOutTexto = (maxSize = 400) => ({
  dir: oracledb.BIND_OUT,
  type: oracledb.STRING,
  maxSize
});

export async function pingOracle() {
  await conOracle(async (conn) => {
    await conn.execute("SELECT 1 FROM DUAL");
  });
}

export async function cerrarOracle() {
  if (!pool) return;
  const poolActual = pool;
  pool = null;
  await poolActual.close(10);
}
