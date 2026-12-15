import { randomUUID } from "node:crypto";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";
import { HTTPException } from "hono/http-exception";
import { bindIn, conOracle } from "../db/oracle.js";

const COOKIE = "sesion";
const DURACION_SEG = 8 * 60 * 60;

// Sesiones en memoria: token -> { usuario, expira }. Se pierden al reiniciar el servidor.
const sesiones = new Map();

export function abrirSesion(c, usuario) {
  sesiones.delete(getCookie(c, COOKIE));
  const token = randomUUID();
  sesiones.set(token, { usuario, expira: Date.now() + DURACION_SEG * 1000 });
  setCookie(c, COOKIE, token, { httpOnly: true, sameSite: "Strict", path: "/", maxAge: DURACION_SEG });
}

export function cerrarSesion(c) {
  sesiones.delete(getCookie(c, COOKIE));
  deleteCookie(c, COOKIE, { path: "/" });
}

function usuarioDeSesion(c) {
  const token = getCookie(c, COOKIE);
  const sesion = sesiones.get(token);
  if (!sesion) return null;
  if (sesion.expira < Date.now()) {
    sesiones.delete(token);
    return null;
  }
  return sesion.usuario;
}

export async function esAdmin(usuario) {
  return conOracle(async (conn) => {
    const res = await conn.execute(
      "SELECT PKG_CUENTAS.FN_ES_ADMIN(:usuario) AS es_admin FROM DUAL",
      { usuario: bindIn(usuario) }
    );
    return res.rows[0].ES_ADMIN === 1;
  });
}

// El rol se consulta en Oracle en cada solicitud: si cambia o la cuenta se bloquea, aplica de inmediato.
export async function soloAdmin(c, next) {
  const usuario = usuarioDeSesion(c);
  if (!usuario) throw new HTTPException(401, { message: "Inicia sesión para continuar." });
  if (!(await esAdmin(usuario))) {
    throw new HTTPException(403, { message: "Solo un administrador puede usar esta sección." });
  }
  await next();
}
