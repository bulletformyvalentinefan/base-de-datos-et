import { z } from "zod";

export const HORAS = ["07:00", "08:00", "09:00", "12:00", "13:00", "14:00", "17:00", "18:00", "19:00"];
export const SOBRE = ["recorrido", "conductor"];
export const TIPOS_PASAJERO = ["NORMAL", "ESTUDIANTE", "ADULTO_MAYOR"];
const COLOR_HEX = /^#[0-9A-Fa-f]{6}$/;

export const idParamsSchema = z.object({
  id: z.string().trim().min(1, "Identificador inválido.").max(10, "Identificador inválido.")
});

export const paradaSchema = z.object({
  nombre: z.string().trim().min(2, "El nombre de la parada debe tener al menos 2 caracteres.").max(60, "Máximo 60 caracteres."),
  lat: z.number().finite().min(-90, "Latitud inválida.").max(90, "Latitud inválida."),
  lng: z.number().finite().min(-180, "Longitud inválida.").max(180, "Longitud inválida.")
});

export const trazadoSchema = z
  .array(
    z.tuple([
      z.number().finite().min(-90, "Latitud inválida.").max(90, "Latitud inválida."),
      z.number().finite().min(-180, "Longitud inválida.").max(180, "Longitud inválida.")
    ])
  )
  .min(2, "El trazado necesita al menos 2 puntos.")
  .max(2000, "El trazado es demasiado largo.");

export const crearRecorridoBody = z.object({
  nombre: z.string().trim().min(2, "El nombre debe tener al menos 2 caracteres.").max(40, "Máximo 40 caracteres."),
  color: z.string().regex(COLOR_HEX, "Color inválido."),
  conductor: z.object({
    nombre: z.string().trim().min(2, "Conductor inválido.").max(80, "Conductor inválido."),
    patente: z.string().trim().min(4, "Patente inválida.").max(12, "Patente inválida.").transform((v) => v.toUpperCase())
  }),
  id_linea: z.string("Línea inválida.").trim().min(1, "Línea inválida.").max(10, "Línea inválida."),
  paradas: z.array(paradaSchema).min(2, "El recorrido necesita al menos 2 paradas.").max(12, "Máximo 12 paradas."),
  trazado: trazadoSchema.optional()
});

export const reporteBody = z.object({
  parada: z.string().trim().min(1, "Parada inválida.").max(100, "Parada inválida."),
  hora: z.enum(HORAS, { message: "Hora inválida." })
});

export const comentarioBody = z.object({
  usuario: z.string().trim().max(24, "Máximo 24 caracteres.").optional(),
  mensaje: z.string().trim().min(3, "El comentario debe tener al menos 3 caracteres.").max(280, "Máximo 280 caracteres."),
  sobre: z.enum(SOBRE, { message: "El comentario debe ser sobre el recorrido o el conductor." })
});

const reporteSchema = z.object({
  parada: z.string().trim().min(1).max(100),
  hora: z.enum(HORAS)
});

const comentarioSchema = z.object({
  usuario: z.string().trim().min(1).max(24),
  mensaje: z.string().trim().min(1).max(280),
  sobre: z.enum(SOBRE),
  fecha: z.string().trim().min(1).max(20)
});

const recorridoRestaurarSchema = z.object({
  id_recorrido: z.string().trim().min(1).max(10),
  nombre: z.string().trim().min(2).max(40),
  color: z.string().regex(COLOR_HEX).optional(),
  conductor: z.object({
    nombre: z.string().trim().min(2).max(80),
    patente: z.string().trim().min(4).max(12).transform((v) => v.toUpperCase())
  }),
  tarifa_normal: z.number().positive().optional(),
  descuentos: z.object({
    estudiante: z.number().nonnegative(),
    adulto_mayor: z.number().nonnegative()
  }).optional(),
  paradas: z.array(paradaSchema).min(2).max(20),
  trazado: trazadoSchema.optional(),
  reportes_hora_pico: z.array(reporteSchema).optional(),
  comentarios: z.array(comentarioSchema).optional()
});

export const restaurarBody = z.object({
  recorrido: recorridoRestaurarSchema
});

export function normalizarRut(valor) {
  const cuerpo = String(valor || "").trim().replace(/[.\s]/g, "").replace(/-/g, "").toUpperCase();
  if (!/^\d{7,8}[\dK]$/.test(cuerpo)) return null;
  return `${cuerpo.slice(0, -1)}-${cuerpo.slice(-1)}`;
}

const rutSchema = z
  .string()
  .trim()
  .min(1, "Ingresa tu RUT.")
  .max(20, "RUT inválido.")
  .transform((v) => normalizarRut(v) ?? v)
  .refine((v) => /^\d{7,8}-[\dK]$/.test(v), "RUT inválido.");

export const loginBody = z.object({
  nombre: z.string().trim().min(2, "Ingresa tu nombre.").max(80, "Nombre inválido."),
  rut: rutSchema,
  clave: z.string().min(1, "Ingresa tu contraseña.").max(80, "Contraseña inválida.")
});

export const registroBody = z.object({
  nombre: z.string().trim().min(2, "Ingresa tu nombre.").max(80, "Nombre inválido."),
  rut: rutSchema,
  clave: z.string().min(6, "La contraseña necesita al menos 6 caracteres.").max(80, "Contraseña inválida.")
});

export const usuarioParamsSchema = z.object({
  usuario: z.string().trim().min(1, "Usuario inválido.").max(40, "Usuario inválido.")
});

export const lineaQuerySchema = z.object({
  linea: z.string().trim().max(10, "Línea inválida.").optional()
});

export const tarifaParamsSchema = z.object({
  linea: z.string().trim().min(1, "Línea inválida.").max(10, "Línea inválida."),
  tipo: z.enum(TIPOS_PASAJERO, { message: "Tipo de pasajero inválido." })
});

export function mensajeValidacion(error) {
  const issue = error.issues[0];
  const campo = issue.path.length ? `${issue.path.join(".")}: ` : "";
  return `${campo}${issue.message}`;
}
