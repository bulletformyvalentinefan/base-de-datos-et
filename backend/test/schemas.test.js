import { describe, expect, test } from "bun:test";
import {
  comentarioBody,
  crearRecorridoBody,
  loginBody,
  mensajeValidacion,
  registroBody,
  reporteBody,
  restaurarBody
} from "../src/schemas.js";
import { escaparRegex, opPush } from "../src/lib/operaciones.js";

const parada = { nombre: "Hospital", lat: -41.44925, lng: -72.95726 };

describe("validación de recorridos", () => {
  test("acepta un recorrido nuevo válido y normaliza la patente", () => {
    const res = crearRecorridoBody.safeParse({
      nombre: "Línea 21",
      color: "#2F5FA8",
      conductor: { nombre: "Ana Pérez", patente: "abcd-12" },
      id_linea: "5",
      paradas: [parada, { nombre: "Terminal", lat: -41.47674, lng: -72.94979 }]
    });
    expect(res.success).toBe(true);
    expect(res.data.conductor.patente).toBe("ABCD-12");
  });

  test("rechaza recorridos con menos de dos paradas", () => {
    const res = crearRecorridoBody.safeParse({
      nombre: "Línea 21",
      color: "#2F5FA8",
      conductor: { nombre: "Ana Pérez", patente: "ABCD-12" },
      id_linea: "5",
      paradas: [parada]
    });
    expect(res.success).toBe(false);
  });

  test("exige la línea para calcular las tarifas", () => {
    const res = crearRecorridoBody.safeParse({
      nombre: "Línea 21",
      color: "#2F5FA8",
      conductor: { nombre: "Ana Pérez", patente: "ABCD-12" },
      paradas: [parada, { nombre: "Terminal", lat: -41.47674, lng: -72.94979 }]
    });
    expect(res.success).toBe(false);
    expect(mensajeValidacion(res.error)).toContain("id_linea");
  });

  test("valida hora y tipo de comentario", () => {
    expect(reporteBody.safeParse({ parada: "Hospital", hora: "10:00" }).success).toBe(false);
    expect(reporteBody.safeParse({ parada: "Hospital", hora: "08:00" }).success).toBe(true);
    expect(comentarioBody.safeParse({ mensaje: "Buen viaje", sobre: "empresa" }).success).toBe(false);
    expect(comentarioBody.safeParse({ mensaje: "Buen viaje", sobre: "conductor" }).success).toBe(true);
  });

  test("restaurar exige el documento dentro de recorrido", () => {
    expect(restaurarBody.safeParse({}).success).toBe(false);
    expect(mensajeValidacion(restaurarBody.safeParse({}).error)).toContain("recorrido");
  });
});

describe("validación de cuentas", () => {
  test("normaliza el RUT en login y registro", () => {
    const login = loginBody.safeParse({ nombre: "Pasajero Demo", rut: "11.111.111-1", clave: "pasajero123" });
    expect(login.success).toBe(true);
    expect(login.data.rut).toBe("11111111-1");

    const registro = registroBody.safeParse({ nombre: "Nuevo Pasajero", rut: "12.345.678-k", clave: "secreta1" });
    expect(registro.success).toBe(true);
    expect(registro.data.rut).toBe("12345678-K");
  });

  test("rechaza RUT inválidos y claves cortas", () => {
    expect(loginBody.safeParse({ nombre: "Pasajero", rut: "123", clave: "x" }).success).toBe(false);
    expect(registroBody.safeParse({ nombre: "Pasajero", rut: "11111111-1", clave: "123" }).success).toBe(false);
  });
});

describe("utilidades de operaciones", () => {
  test("escaparRegex neutraliza metacaracteres", () => {
    const patron = new RegExp(`^${escaparRegex("a.b(c)")}$`, "i");
    expect(patron.test("A.B(C)")).toBe(true);
    expect(patron.test("axb(c)")).toBe(false);
  });

  test("opPush describe la actualización real", () => {
    expect(opPush("104", "paradas", { nombre: "P4" })).toContain("$push");
    expect(opPush("104", "paradas", { nombre: "P4" })).toContain('"104"');
  });
});
