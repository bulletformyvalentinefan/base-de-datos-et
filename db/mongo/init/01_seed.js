// ============================================================
// MONGODB · 01_seed.js
// CONCEPTOS DE LA RÚBRICA QUE SE DEMUESTRAN AQUÍ:
//   • Modelo NoSQL documental: colección "recorridos"
//   • Datos embebidos (paradas, trazado, reportes, comentarios) en un solo documento
//   • Colección "contadores" para generar IDs secuenciales de forma atómica ($inc)
//   • Índices únicos: id_recorrido y nombre (collation "es")
//   • Operaciones base: deleteMany + insertMany + replaceOne
// JUSTIFICACIÓN DEL MODELO:
//   Todo lo que se consulta y actualiza junto vive en el mismo documento;
//   así cada cambio (agregar parada, comentario o reporte) es atómico sin JOIN.
// USO: mongosh "<uri>" db/mongo/init/01_seed.js
// ============================================================
const dbRecorrido = db.getSiblingDB("tu_recorrido");

// ============================================================
// BLOQUE 1 · USUARIO DE APLICACIÓN
// ============================================================
const appUser = process.env.MONGO_APP_USER || "tu_recorrido_app";
const appPass = process.env.MONGO_APP_PASSWORD;
if (!appPass) {
  throw new Error("Falta MONGO_APP_PASSWORD en el entorno.");
}

try {
  dbRecorrido.createUser({
    user: appUser,
    pwd: appPass,
    roles: [{ role: "readWrite", db: "tu_recorrido" }]
  });
  print(`Usuario ${appUser} creado.`);
} catch (error) {
  print(`Usuario ${appUser} ya existe: ${error.message}`);
}

// ============================================================
// BLOQUE 2 · TRAZADOS GEOGRÁFICOS
// Cada trazado es un arreglo embebido de pares [latitud, longitud].
// ============================================================
const trazados = {
  "104": [
    [-41.47674, -72.94979], [-41.47489, -72.94801], [-41.47411, -72.94863],
    [-41.47518, -72.95115], [-41.47435, -72.9526], [-41.4696, -72.95376],
    [-41.46228, -72.95424], [-41.46087, -72.95493], [-41.46025, -72.95442],
    [-41.45968, -72.95477], [-41.45837, -72.95446], [-41.44882, -72.95474],
    [-41.44925, -72.95726]
  ],
  "5": [
    [-41.48555, -72.96325], [-41.4839, -72.96251], [-41.48316, -72.95809],
    [-41.48126, -72.9562], [-41.48026, -72.9533], [-41.47783, -72.95121],
    [-41.47447, -72.94685], [-41.4726, -72.93898], [-41.47444, -72.9335],
    [-41.47488, -72.9322], [-41.47508, -72.92051], [-41.47755, -72.91718],
    [-41.4798, -72.91274], [-41.48546, -72.90717], [-41.48521, -72.90752]
  ],
  "13": [
    [-41.47706, -72.94936], [-41.47436, -72.94661], [-41.47305, -72.94139],
    [-41.46596, -72.94327], [-41.46529, -72.94108], [-41.46387, -72.94082],
    [-41.46332, -72.94201], [-41.46308, -72.94046], [-41.45501, -72.93551],
    [-41.45458, -72.93544], [-41.45385, -72.9367], [-41.45233, -72.93673],
    [-41.44641, -72.93552], [-41.44598, -72.93485], [-41.44546, -72.93542],
    [-41.44436, -72.93524], [-41.44486, -72.93], [-41.44499, -72.92865],
    [-41.44611, -72.92463], [-41.4477, -72.92537], [-41.44832, -72.92301],
    [-41.4482, -72.91584], [-41.44931, -72.9136], [-41.44072, -72.90865],
    [-41.42519, -72.91182], [-41.42241, -72.91389], [-41.41812, -72.91483],
    [-41.41557, -72.91467], [-41.41376, -72.91394], [-41.41062, -72.91546],
    [-41.40794, -72.91532], [-41.39593, -72.91928], [-41.39512, -72.91505],
    [-41.39406, -72.9154], [-41.39392, -72.91463]
  ]
};

// ============================================================
// BLOQUE 3 · COLECCIÓN "recorridos" (DATOS EMBEBIDOS)
// Cada documento contiene todo el recorrido y sus colecciones internas:
// paradas[], trazado[], reportes_hora_pico[] y comentarios[].
// ============================================================
const recorridos = [
  {
    id_recorrido: "104",
    nombre: "Carretera",
    color: "#C63A1F",
    conductor: { nombre: "Carlos Muñoz", patente: "HGFD-34" },
    tarifa_normal: 800,
    descuentos: { estudiante: 250, adulto_mayor: 150 },
    paradas: [
      { nombre: "Terminal de Buses", lat: -41.47674, lng: -72.94979 },
      { nombre: "Paso Nivel", lat: -41.46486, lng: -72.95407 },
      { nombre: "Hospital", lat: -41.44925, lng: -72.95726 }
    ],
    trazado: trazados["104"],
    reportes_hora_pico: [
      { parada: "Hospital", hora: "08:00" },
      { parada: "Paso Nivel", hora: "08:00" },
      { parada: "Hospital", hora: "18:00" }
    ],
    comentarios: [
      { usuario: "Pasajero_01", mensaje: "Puntual en Hospital.", sobre: "recorrido", fecha: "2026-12-10" },
      { usuario: "caro_88", mensaje: "El conductor espera en el paso nivel.", sobre: "conductor", fecha: "2026-12-12" }
    ]
  },
  {
    id_recorrido: "5",
    nombre: "Costanera",
    color: "#176B64",
    conductor: { nombre: "María Soto", patente: "KJTR-21" },
    tarifa_normal: 750,
    descuentos: { estudiante: 250, adulto_mayor: 150 },
    paradas: [
      { nombre: "Angelmó", lat: -41.48555, lng: -72.96325 },
      { nombre: "Costanera Centro", lat: -41.47444, lng: -72.9335 },
      { nombre: "Pelluco", lat: -41.48521, lng: -72.90752 }
    ],
    trazado: trazados["5"],
    reportes_hora_pico: [
      { parada: "Costanera Centro", hora: "13:00" },
      { parada: "Costanera Centro", hora: "13:00" },
      { parada: "Angelmó", hora: "18:00" }
    ],
    comentarios: [
      { usuario: "mara", mensaje: "A mediodía pasa lleno por la Costanera.", sobre: "recorrido", fecha: "2026-12-09" },
      { usuario: "Pasajero_07", mensaje: "María maneja con cuidado y saluda al subir.", sobre: "conductor", fecha: "2026-12-13" }
    ]
  },
  {
    id_recorrido: "13",
    nombre: "Alerce",
    color: "#96690A",
    conductor: { nombre: "Pedro González", patente: "LMRT-58" },
    tarifa_normal: 900,
    descuentos: { estudiante: 300, adulto_mayor: 150 },
    paradas: [
      { nombre: "Terminal de Buses", lat: -41.47706, lng: -72.94936 },
      { nombre: "Camino a Alerce", lat: -41.44486, lng: -72.93 },
      { nombre: "Alerce", lat: -41.39392, lng: -72.91463 }
    ],
    trazado: trazados["13"],
    reportes_hora_pico: [
      { parada: "Alerce", hora: "07:00" },
      { parada: "Camino a Alerce", hora: "08:00" },
      { parada: "Terminal de Buses", hora: "18:00" },
      { parada: "Terminal de Buses", hora: "18:00" }
    ],
    comentarios: [
      { usuario: "nulo", mensaje: "A las 18:00 en el Terminal no cabe nadie.", sobre: "recorrido", fecha: "2026-12-11" },
      { usuario: "pancho", mensaje: "Pedro avisa cuando el micro viene lleno.", sobre: "conductor", fecha: "2026-12-14" }
    ]
  }
];

// ============================================================
// BLOQUE 4 · CARGA INICIAL (DELETE + INSERT)
// ============================================================
dbRecorrido.recorridos.deleteMany({});
dbRecorrido.recorridos.insertMany(recorridos);

// ============================================================
// BLOQUE 5 · CONTADORES ATÓMICOS PARA IDs
// El backend usa findOneAndUpdate + $inc sobre este documento.
// ============================================================
dbRecorrido.contadores.replaceOne(
  { _id: "recorrido" },
  { _id: "recorrido", secuencia: 900 },
  { upsert: true }
);

// ============================================================
// BLOQUE 6 · ÍNDICES
// id_recorrido único y nombre único con collation en español.
// ============================================================
dbRecorrido.recorridos.createIndex(
  { id_recorrido: 1 },
  { unique: true, name: "uq_recorrido_id" }
);
dbRecorrido.recorridos.createIndex(
  { nombre: 1 },
  { unique: true, name: "uq_recorrido_nombre", collation: { locale: "es", strength: 2 } }
);

print("MongoDB tu_recorrido inicializado.");
