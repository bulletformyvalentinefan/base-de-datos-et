// ============================================================
// MONGODB · CONEXIÓN E ÍNDICES
// Conceptos: pool de conexiones, base tu_recorrido e índices únicos.
// El índice de nombre usa collation "es" para comparar sin distinguir
// mayúsculas/acentos (evita recorridos duplicados por nombre).
// ============================================================
import { MongoClient } from "mongodb";
import { config } from "../config.js";

const client = new MongoClient(config.mongoUri, {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 5000
});

let db = null;

// [ÍNDICES] Se reafirman al conectar para garantizar unicidad aunque la base ya exista.
async function asegurarIndices() {
  const recorridos = db.collection("recorridos");
  await recorridos.createIndex(
    { id_recorrido: 1 },
    { unique: true, name: "uq_recorrido_id" }
  );
  await recorridos.createIndex(
    { nombre: 1 },
    { unique: true, name: "uq_recorrido_nombre", collation: { locale: "es", strength: 2 } }
  );
}

export async function conectarMongo() {
  await client.connect();
  db = client.db(config.mongoDb);
  await asegurarIndices();
}

export function coleccion(nombre) {
  if (!db) throw new Error("MongoDB no está conectado.");
  return db.collection(nombre);
}

export async function pingMongo() {
  if (!db) throw new Error("MongoDB no está conectado.");
  await db.command({ ping: 1 });
}

export async function cerrarMongo() {
  await client.close();
}
