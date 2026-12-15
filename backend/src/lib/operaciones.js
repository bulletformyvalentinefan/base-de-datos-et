export function escaparRegex(texto) {
  return texto.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

export function opInsert(doc) {
  return `db.recorridos.insertOne(${JSON.stringify(doc, null, 2)})`;
}

export function opPush(id, campo, valor) {
  return "db.recorridos.updateOne(\n" +
    `  { id_recorrido: ${JSON.stringify(id)} },\n` +
    `  { $push: { ${campo}: ${JSON.stringify(valor)} } }\n` +
    ")";
}

export function opDelete(id) {
  return `db.recorridos.deleteOne({ id_recorrido: ${JSON.stringify(id)} })`;
}
