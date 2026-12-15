import path from "node:path";
import { fileURLToPath } from "node:url";

function requerido(nombre) {
  const valor = process.env[nombre]?.trim();
  if (!valor) throw new Error(`Falta la variable de entorno ${nombre}.`);
  return valor;
}

const puerto = Number(process.env.PORT || 8000);
if (!Number.isInteger(puerto) || puerto < 1 || puerto > 65535) {
  throw new Error("PORT debe ser un puerto válido.");
}

export const config = Object.freeze({
  port: puerto,
  frontendDir: process.env.FRONTEND_DIR
    ? path.resolve(process.env.FRONTEND_DIR)
    : fileURLToPath(new URL("../../frontend", import.meta.url)),
  mongoUri: requerido("MONGO_URI"),
  mongoDb: process.env.MONGO_DB?.trim() || "tu_recorrido",
  oracleUser: requerido("ORACLE_USER"),
  oraclePassword: requerido("ORACLE_PASSWORD"),
  oracleDsn: requerido("ORACLE_DSN")
});
