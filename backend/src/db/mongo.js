import { MongoClient } from "mongodb";
import { config } from "../config.js";

const client = new MongoClient(config.mongoUri, {
  maxPoolSize: 10,
  serverSelectionTimeoutMS: 5000
});

let db = null;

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
