import { HTTPException } from "hono/http-exception";
import { mensajeValidacion } from "../schemas.js";

export async function leerBody(c, schema) {
  let raw;
  try {
    raw = await c.req.json();
  } catch {
    throw new HTTPException(400, { message: "El cuerpo debe ser JSON válido." });
  }
  const resultado = schema.safeParse(raw);
  if (!resultado.success) {
    throw new HTTPException(400, { message: mensajeValidacion(resultado.error) });
  }
  return resultado.data;
}

export function validar(valores, schema) {
  const resultado = schema.safeParse(valores);
  if (!resultado.success) {
    throw new HTTPException(400, { message: mensajeValidacion(resultado.error) });
  }
  return resultado.data;
}
