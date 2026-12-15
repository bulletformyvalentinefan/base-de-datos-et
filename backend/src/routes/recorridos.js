import { Hono } from "hono";
import { HTTPException } from "hono/http-exception";
import { coleccion } from "../db/mongo.js";
import { bindIn, conOracle } from "../db/oracle.js";
import { escaparRegex, opDelete, opInsert, opPush } from "../lib/operaciones.js";
import { leerBody, validar } from "../lib/http.js";
import {
  comentarioBody,
  crearRecorridoBody,
  idParamsSchema,
  paradaSchema,
  reporteBody,
  restaurarBody
} from "../schemas.js";

export const recorridosRouter = new Hono();

const recorridos = () => coleccion("recorridos");
const contadores = () => coleccion("contadores");
const sinId = (doc) => {
  if (!doc) return doc;
  const { _id, ...resto } = doc;
  return resto;
};
const hoyISO = () => new Date().toISOString().slice(0, 10);
const idDe = (c) => validar({ id: c.req.param("id") }, idParamsSchema).id;

function esDuplicado(error) {
  return Boolean(error && error.code === 11000);
}

function errorRecorridoDuplicado(error) {
  if (error?.keyPattern && Object.hasOwn(error.keyPattern, "nombre")) {
    return new HTTPException(409, { message: "Ya existe un recorrido con ese nombre." });
  }
  return new HTTPException(409, { message: "Ya existe un recorrido con ese identificador." });
}

// Las tarifas de un recorrido nuevo son las de la línea de su conductor, calculadas en Oracle.
async function tarifasDeLinea(linea) {
  const fila = await conOracle(async (conn) => {
    const res = await conn.execute(
      `SELECT PKG_RECORRIDOS.FN_CALCULAR_TARIFA(:linea, 'NORMAL') AS NORMAL,
              PKG_RECORRIDOS.FN_CALCULAR_TARIFA(:linea, 'ESTUDIANTE') AS ESTUDIANTE,
              PKG_RECORRIDOS.FN_CALCULAR_TARIFA(:linea, 'ADULTO_MAYOR') AS ADULTO_MAYOR
         FROM DUAL`,
      { linea: bindIn(linea) }
    );
    return res.rows[0];
  });
  return {
    tarifa_normal: fila.NORMAL,
    descuentos: { estudiante: fila.ESTUDIANTE, adulto_mayor: fila.ADULTO_MAYOR }
  };
}

recorridosRouter.get("/", async (c) => {
  const docs = await recorridos().find({}).sort({ _id: 1 }).toArray();
  return c.json({ recorridos: docs.map(sinId) });
});

recorridosRouter.post("/", async (c) => {
  const body = await leerBody(c, crearRecorridoBody);
  const tarifas = await tarifasDeLinea(body.id_linea);
  const contador = await contadores().findOneAndUpdate(
    { _id: "recorrido" },
    { $inc: { secuencia: 1 } },
    { upsert: true, returnDocument: "after" }
  );

  const doc = {
    id_recorrido: String(contador.secuencia),
    nombre: body.nombre,
    color: body.color,
    conductor: body.conductor,
    ...tarifas,
    paradas: body.paradas,
    trazado: body.trazado || body.paradas.map((p) => [p.lat, p.lng]),
    reportes_hora_pico: [],
    comentarios: []
  };

  try {
    await recorridos().insertOne({ ...doc });
  } catch (error) {
    if (!esDuplicado(error)) throw error;
    throw errorRecorridoDuplicado(error);
  }

  return c.json({ recorrido: doc, operacion: opInsert(doc) }, 201);
});

recorridosRouter.post("/restaurar", async (c) => {
  const { recorrido } = await leerBody(c, restaurarBody);
  const doc = {
    id_recorrido: recorrido.id_recorrido,
    nombre: recorrido.nombre,
    color: recorrido.color || "#2F5FA8",
    conductor: recorrido.conductor,
    tarifa_normal: recorrido.tarifa_normal ?? 800,
    descuentos: recorrido.descuentos ?? { estudiante: 250, adulto_mayor: 150 },
    paradas: recorrido.paradas,
    trazado: recorrido.trazado || recorrido.paradas.map((p) => [p.lat, p.lng]),
    reportes_hora_pico: recorrido.reportes_hora_pico ?? [],
    comentarios: recorrido.comentarios ?? []
  };

  try {
    await recorridos().insertOne({ ...doc });
  } catch (error) {
    if (!esDuplicado(error)) throw error;
    throw new HTTPException(409, { message: "El recorrido ya existe." });
  }

  return c.json({ recorrido: doc, operacion: opInsert(doc) }, 201);
});

recorridosRouter.post("/:id/reportes", async (c) => {
  const id = idDe(c);
  const body = await leerBody(c, reporteBody);
  const reporte = { parada: body.parada, hora: body.hora };

  const doc = await recorridos().findOneAndUpdate(
    { id_recorrido: id, "paradas.nombre": reporte.parada },
    { $push: { reportes_hora_pico: reporte } },
    { returnDocument: "after", projection: { _id: 0 } }
  );

  if (!doc) {
    const existe = await recorridos().findOne({ id_recorrido: id }, { projection: { _id: 1 } });
    if (!existe) throw new HTTPException(404, { message: "Recorrido no encontrado." });
    throw new HTTPException(400, { message: "La parada no pertenece a este recorrido." });
  }

  return c.json({ recorrido: doc, operacion: opPush(id, "reportes_hora_pico", reporte) });
});

recorridosRouter.post("/:id/paradas", async (c) => {
  const id = idDe(c);
  const parada = await leerBody(c, paradaSchema);

  const filtro = {
    id_recorrido: id,
    "paradas.nombre": { $not: { $regex: `^${escaparRegex(parada.nombre)}$`, $options: "i" } },
    $expr: { $lt: [{ $size: "$paradas" }, 20] }
  };

  const doc = await recorridos().findOneAndUpdate(
    filtro,
    { $push: { paradas: parada } },
    { returnDocument: "after", projection: { _id: 0 } }
  );

  if (!doc) {
    const existe = await recorridos().findOne({ id_recorrido: id });
    if (!existe) throw new HTTPException(404, { message: "Recorrido no encontrado." });
    if (existe.paradas.length >= 20) {
      throw new HTTPException(400, { message: "El recorrido alcanzó el máximo de 20 paradas." });
    }
    throw new HTTPException(409, { message: "Ya existe una parada con ese nombre en este recorrido." });
  }

  return c.json({ recorrido: doc, operacion: opPush(id, "paradas", parada) });
});

recorridosRouter.post("/:id/comentarios", async (c) => {
  const id = idDe(c);
  const body = await leerBody(c, comentarioBody);
  const comentario = {
    usuario: body.usuario || "Pasajero",
    mensaje: body.mensaje,
    sobre: body.sobre,
    fecha: hoyISO()
  };

  const doc = await recorridos().findOneAndUpdate(
    { id_recorrido: id },
    { $push: { comentarios: comentario } },
    { returnDocument: "after", projection: { _id: 0 } }
  );

  if (!doc) throw new HTTPException(404, { message: "Recorrido no encontrado." });

  return c.json({ recorrido: doc, comentario, operacion: opPush(id, "comentarios", comentario) });
});

recorridosRouter.delete("/:id", async (c) => {
  const id = idDe(c);
  const doc = await recorridos().findOneAndDelete({ id_recorrido: id });
  if (!doc) throw new HTTPException(404, { message: "Recorrido no encontrado." });
  return c.json({ recorrido: sinId(doc), operacion: opDelete(id) });
});
