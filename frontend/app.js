(() => {
  "use strict";

  const REDUCED = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

  const CENTRO = [-41.468, -72.945];
  const FRANJAS = [
    { label: "07–09", horas: [7, 8, 9] },
    { label: "12–14", horas: [12, 13, 14] },
    { label: "17–19", horas: [17, 18, 19] }
  ];
  const HORAS = ["07:00", "08:00", "09:00", "12:00", "13:00", "14:00", "17:00", "18:00", "19:00"];
  const PALETA = ["#2F5FA8", "#3E6B35", "#7A4E9E", "#0F7C86", "#A8532A", "#5B6470"];
  const MAX_PARADAS_NUEVAS = 12;

  const state = {
    recorridos: [],
    geometria: new Map(),
    selectedId: null,
    stopIndex: null,
    view: "route",
    loading: true,
    loadError: "",
    pendingStop: null,
    pendingName: "",
    flash: null,
    lastOp: "",
    docOpen: false,
    nuevo: null,
    formError: "",
    comentarioAlias: "",
    comentarioTexto: "",
    comentarioSobre: "recorrido",
    filtroComentarios: "todos",
    deleted: null,
    panelOpen: window.innerWidth > 860,
    usuario: null,
    authModo: "login",
    authRut: "",
    authClave: "",
    authNombre: "",
    authMensaje: "",
    catalogoConductores: [],
    catalogoError: "",
    lineas: null,
    lineasError: "",
    admin: null,
    adminError: ""
  };

  // ---------- referencias y mapa ----------
  const $ = (sel, root = document) => root.querySelector(sel);

  const appEl = $("#app");
  const panelEl = $("#panel");
  const routeBarEl = $("#route-bar");
  const hintEl = $("#map-hint");
  const toastEl = $("#toast");
  const mapEl = $("#map");
  const accountBtn = $("#account-btn");

  const map = L.map("map", {
    center: CENTRO,
    zoom: 13,
    zoomControl: false,
    attributionControl: false,
    minZoom: 11,
    maxZoom: 17,
    zoomSnap: 1,
    zoomDelta: 1,
    wheelPxPerZoomLevel: 110
  });

  L.tileLayer("https://tile.openstreetmap.org/{z}/{x}/{y}.png", {
    maxZoom: 19,
    attribution: "© OpenStreetMap"
  }).addTo(map);

  const lineasLayer = L.layerGroup().addTo(map);
  const paradasLayer = L.layerGroup().addTo(map);
  const pendientesLayer = L.layerGroup().addTo(map);
  let ghostMarker = null;

  // ---------- utilidades ----------
  const esc = (s) => String(s == null ? "" : s).replace(/[&<>"']/g, (c) => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;"
  }[c]));

  const clp = (n) => "$" + Number(n).toLocaleString("es-CL");
  const r5 = (n) => Math.round(n * 1e5) / 1e5;

  function formatearFechaCorta(fecha) {
    if (!fecha) return "";
    const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(fecha));
    if (!m) return String(fecha);
    const meses = ["ene", "feb", "mar", "abr", "may", "jun", "jul", "ago", "sep", "oct", "nov", "dic"];
    return `${parseInt(m[3], 10)} ${meses[parseInt(m[2], 10) - 1] || ""}`.trim();
  }

  function formatearFechaHora(iso) {
    return new Date(iso).toLocaleString("es-CL", { dateStyle: "short", timeStyle: "medium" });
  }

  function fechaHoyISO() {
    const d = new Date();
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
  }

  async function api(ruta, opciones = {}) {
    const headers = { ...(opciones.body ? { "Content-Type": "application/json" } : {}), ...(opciones.headers || {}) };
    let res;
    try {
      res = await fetch(ruta, { ...opciones, headers });
    } catch (err) {
      throw new Error("No se pudo conectar con el servidor.");
    }
    let data = null;
    try { data = await res.json(); } catch { /* respuesta sin JSON */ }
    if (!res.ok) throw new Error((data && (data.error || data.mensaje)) || `Error HTTP ${res.status}`);
    return data;
  }

  // El trazado vive dentro del documento en MongoDB; la interfaz lo separa para dibujar el mapa.
  function normalizarRecorrido(doc) {
    if (!doc) return null;
    const { trazado, _id, ...recorrido } = doc;
    if (Array.isArray(trazado) && trazado.length >= 2) {
      state.geometria.set(recorrido.id_recorrido, trazado);
    }
    return recorrido;
  }

  function reemplazarRecorrido(doc) {
    const recorrido = normalizarRecorrido(doc);
    if (!recorrido) return null;
    const i = state.recorridos.findIndex((r) => r.id_recorrido === recorrido.id_recorrido);
    if (i >= 0) state.recorridos[i] = recorrido;
    else state.recorridos.push(recorrido);
    return recorrido;
  }

  function actualizarBotonCuenta() {
    if (!accountBtn) return;
    if (state.usuario) {
      const nombre = state.usuario.nombre || state.usuario.usuario;
      accountBtn.textContent = nombre;
      accountBtn.setAttribute("aria-label", `Cuenta de ${nombre}`);
      accountBtn.classList.add("account-btn--on");
    } else {
      accountBtn.textContent = "Ingresar";
      accountBtn.setAttribute("aria-label", "Ingresar a tu cuenta");
      accountBtn.classList.remove("account-btn--on");
    }
  }
  const rutaSel = () => state.recorridos.find((r) => r.id_recorrido === state.selectedId) || null;
  const coordsDe = (ruta) => state.geometria.get(ruta.id_recorrido) || ruta.paradas.map((p) => [p.lat, p.lng]);

  function franjaDeHora(hora) {
    const h = parseInt(String(hora).split(":")[0], 10);
    return FRANJAS.findIndex((f) => f.horas.includes(h));
  }

  function estadoFranja(count) {
    if (count <= 0) return { texto: "Sin reportes", nivel: "none" };
    if (count === 1) return { texto: "Algunos asientos", nivel: "low" };
    if (count === 2) return { texto: "Medio lleno", nivel: "mid" };
    return { texto: "Lleno", nivel: "full" };
  }

  function conteoPorFranja(ruta) {
    const counts = [0, 0, 0];
    ruta.reportes_hora_pico.forEach((rep) => {
      const i = franjaDeHora(rep.hora);
      if (i >= 0) counts[i] += 1;
    });
    return counts;
  }

  function highlightJson(obj) {
    const raw = JSON.stringify(obj, null, 2);
    return raw.replace(
      /("(?:\\u[a-fA-F0-9]{4}|\\[^u]|[^\\"])*")(\s*:)?|\b(true|false|null)\b|(-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?)/g,
      (match, str, colon, lit, num) => {
        if (str) {
          const escaped = esc(str);
          return colon ? `<span class="j-key">${escaped}</span>${colon}` : `<span class="j-str">${escaped}</span>`;
        }
        if (lit) return `<span class="j-lit">${lit}</span>`;
        if (num) return `<span class="j-num">${num}</span>`;
        return esc(match);
      }
    );
  }

  // Consulta de referencia para la ficha; las mutaciones usan la operación que devuelve el backend.
  function opFind(ruta) {
    return `db.recorridos.findOne({ id_recorrido: ${JSON.stringify(ruta.id_recorrido)} })`;
  }

  // ---------- trazado por calles (OSRM público, con respaldo en línea recta) ----------
  async function obtenerTrazadoPorCalles(paradas) {
    if (!paradas || paradas.length < 2) return (paradas || []).map((p) => [p.lat, p.lng]);
    const coords = paradas.map((p) => `${p.lng.toFixed(5)},${p.lat.toFixed(6)}`).join(";");
    const url = "https://router.project-osrm.org/route/v1/driving/" + coords +
      "?overview=full&geometries=geojson&steps=false";
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 6500);
    try {
      const res = await fetch(url, { signal: ctrl.signal });
      if (!res.ok) throw new Error("HTTP " + res.status);
      const data = await res.json();
      const ruta = data && data.routes && data.routes[0];
      if (!ruta || !ruta.geometry || !Array.isArray(ruta.geometry.coordinates) || ruta.geometry.coordinates.length < 2) {
        throw new Error("sin trazado");
      }
      return ruta.geometry.coordinates.map(([lng, lat]) => [r5(lat), r5(lng)]);
    } finally {
      clearTimeout(timer);
    }
  }

  // ---------- avisos (toast) ----------
  let toastTimer = null;
  let toastAction = null;

  function clearToast() {
    if (toastTimer) {
      clearTimeout(toastTimer);
      toastTimer = null;
    }
    toastAction = null;
    toastEl.hidden = true;
    toastEl.innerHTML = "";
  }

  function showToast(text, opts = {}) {
    clearToast();
    const action = opts.actionLabel
      ? `<button type="button" class="toast-action">${esc(opts.actionLabel)}</button>`
      : "";
    toastEl.innerHTML = `<span class="toast-text">${esc(text)}</span>${action}`;
    toastEl.hidden = false;
    if (opts.actionLabel && typeof opts.onAction === "function") {
      toastAction = opts.onAction;
      toastEl.querySelector("button").addEventListener("click", () => {
        const fn = toastAction;
        clearToast();
        if (fn) fn();
      });
    }
    toastTimer = setTimeout(clearToast, opts.duration || 3000);
  }

  // ---------- barra de recorridos ----------
  function renderRouteBar() {
    const chips = state.recorridos.map((r) => {
      const activo = state.view !== "new" && state.view !== "lineas" && r.id_recorrido === state.selectedId;
      return `<button type="button" class="route-chip" data-route="${esc(r.id_recorrido)}" aria-pressed="${activo}">
        <span class="chip-num" style="--c:${esc(r.color)}">${esc(r.id_recorrido)}</span>
        <span>${esc(r.nombre)}</span>
      </button>`;
    }).join("");

    routeBarEl.innerHTML = `<h2 class="route-bar-title">Recorridos</h2>` +
      `<div class="route-scroll" id="route-scroll">${chips}</div>` +
      `<button type="button" class="route-chip route-chip--new route-chip--crear" data-action="new" aria-pressed="${state.view === "new"}">
        <span class="chip-plus" aria-hidden="true">＋</span><span>Nuevo recorrido</span>
      </button>` +
      `<button type="button" class="route-chip route-chip--new route-chip--lineas" data-action="open-lineas" aria-pressed="${state.view === "lineas"}">
        <span class="chip-plus" aria-hidden="true">≡</span><span>Líneas</span>
      </button>`;

    const sc = routeBarEl.querySelector(".route-scroll");
    if (sc) sc.addEventListener("scroll", actualizarDesvanecidoRutas, { passive: true });
    actualizarDesvanecidoRutas();
  }

  // Difumina los bordes del carril cuando hay recorridos ocultos a izquierda o derecha.
  function actualizarDesvanecidoRutas() {
    const sc = routeBarEl.querySelector(".route-scroll");
    if (!sc) return;
    const max = sc.scrollWidth - sc.clientWidth;
    sc.classList.toggle("fade-left", sc.scrollLeft > 2);
    sc.classList.toggle("fade-right", max - sc.scrollLeft > 2);
  }

  // ---------- vistas del panel ----------
  function panelRecorrido() {
    if (state.loading) {
      return `<div class="panel-scroll"><div class="panel-view empty">
          <p class="eyebrow">Conectando</p>
          <h2 class="route-title" tabindex="-1">Cargando recorridos…</h2>
          <p class="hint" style="margin-top:12px">Consultando MongoDB y Oracle para traer los recorridos y sus datos.</p>
        </div></div>`;
    }
    if (state.loadError) {
      return `<div class="panel-scroll"><div class="panel-view empty">
          <p class="eyebrow">Sin conexión</p>
          <h2 class="route-title" tabindex="-1">No se pudieron cargar los recorridos</h2>
          <p class="hint" style="margin-top:12px">${esc(state.loadError)}</p>
        </div></div>
        <div class="panel-foot">
          <button class="btn btn-primary" data-action="reload" type="button">Reintentar</button>
        </div>`;
    }

    const r = rutaSel();
    if (!r) {
      return `<div class="panel-scroll"><div class="panel-view empty">
          <p class="eyebrow">Sin recorridos</p>
          <h2 class="route-title" tabindex="-1">No hay recorridos en el mapa</h2>
          <p class="hint" style="margin-top:12px">Aún no hay recorridos guardados. Crea el primero marcando sus paradas en el mapa.</p>
        </div></div>
        <div class="panel-foot">
          <button class="btn btn-primary" data-action="new" type="button">＋ Nuevo recorrido</button>
        </div>`;
    }

    const counts = conteoPorFranja(r);
    const bands = FRANJAS.map((f, i) => {
      const est = estadoFranja(counts[i]);
      const pct = Math.min(100, Math.round((counts[i] / 3) * 100));
      const count = counts[i];
      return `<div class="band band--${est.nivel}">
        <span class="band-time">${f.label}</span>
        <span class="band-track" aria-hidden="true"><span class="band-fill" style="width:${pct}%"></span></span>
        <span class="band-state">
          <span class="band-status">${est.texto}</span>
          ${count ? `<span class="band-count">${count} ${count === 1 ? "reporte" : "reportes"}</span>` : ""}
        </span>
      </div>`;
    }).join("");

    const stops = r.paradas.map((p, i) => `<button type="button" class="stop-chip" data-action="select-stop" data-index="${i}">
        <span class="stop-chip-num" aria-hidden="true">${i + 1}</span>${esc(p.nombre)}
      </button>`).join("");

    const comentarios = r.comentarios || [];
    const filtro = state.filtroComentarios || "todos";
    const sobreDe = (c) => (c.sobre === "conductor" ? "conductor" : "recorrido");
    const conteoCom = {
      todos: comentarios.length,
      recorrido: comentarios.filter((c) => sobreDe(c) === "recorrido").length,
      conductor: comentarios.filter((c) => sobreDe(c) === "conductor").length
    };
    const filtros = [
      ["todos", "Todos"],
      ["recorrido", "Recorrido"],
      ["conductor", "Conductor"]
    ].map(([valor, etiqueta]) => `<button type="button" class="filter-chip" data-action="filtrar-comentarios" data-filtro="${valor}" aria-pressed="${filtro === valor}">${etiqueta} (${conteoCom[valor]})</button>`).join("");
    const visibles = comentarios
      .filter((c) => filtro === "todos" || sobreDe(c) === filtro)
      .slice()
      .reverse();
    const comments = visibles.length
      ? `<ul class="comment-list">${visibles.map((c) => {
          const sobre = sobreDe(c);
          const fecha = formatearFechaCorta(c.fecha);
          return `<li class="comment-record">
            <p class="comment-meta">
              <span class="comment-kind">${sobre === "conductor" ? "CONDUCTOR" : "RECORRIDO"}</span>
              <span class="comment-author">${esc(c.usuario)}</span>${fecha ? `<span class="comment-date">· ${esc(fecha)}</span>` : ""}
            </p>
            <p class="comment-msg">${esc(c.mensaje)}</p>
          </li>`;
        }).join("")}</ul>`
      : `<p class="hint" style="margin:0">${filtro === "conductor"
          ? "No hay comentarios sobre el conductor todavía."
          : filtro === "recorrido"
            ? "No hay comentarios sobre el recorrido todavía."
            : "Todavía no hay comentarios en este recorrido."}</p>`;

    const tramo = r.paradas.length > 1
      ? `${esc(r.paradas[0].nombre)} <span class="trip-arrow" aria-hidden="true">→</span> ${esc(r.paradas[r.paradas.length - 1].nombre)}`
      : esc(r.paradas[0] ? r.paradas[0].nombre : "Sin paradas");

    return `<div class="panel-scroll">
        <div class="panel-view" style="--route:${esc(r.color)}">
          <p class="eyebrow">Recorrido ${esc(r.id_recorrido)}</p>
          <h1 class="route-title" tabindex="-1">${esc(r.nombre)}</h1>
          <p class="driver"><span>Conductor · <strong>${esc(r.conductor.nombre)}</strong></span><span class="plate">${esc(r.conductor.patente)}</span></p>
          <p class="trip"><span class="trip-label">Tramo</span>${tramo}</p>

          <section class="section" aria-label="Tarifas">
            <h3 class="section-title">Tarifas</h3>
            <div class="fares">
              <div class="fare"><span class="fare-label">Normal</span><span class="fare-value">${clp(r.tarifa_normal)}</span></div>
              <div class="fare"><span class="fare-label">Estudiante</span><span class="fare-value">${clp(r.descuentos.estudiante)}</span></div>
              <div class="fare"><span class="fare-label">Adulto mayor</span><span class="fare-value">${clp(r.descuentos.adulto_mayor)}</span></div>
            </div>
          </section>

          <section class="section" aria-label="Paradas">
            <h3 class="section-title">Paradas <span class="section-note">${r.paradas.length} en el mapa</span></h3>
            <div class="stop-chips">${stops}</div>
          </section>

          <section class="section" aria-label="Ocupación por franja horaria">
            <h3 class="section-title">Ocupación <span class="section-note">según reportes de pasajeros</span></h3>
            ${bands}
          </section>

          <section class="section comments-section" aria-label="Comentarios de pasajeros">
            <h3 class="section-title comments-title">Comentarios <button class="comment-write" type="button" data-action="open-comment">＋ Escribir comentario</button></h3>
            <div class="comment-filters" role="group" aria-label="Filtrar comentarios">${filtros}</div>
            ${comments}
          </section>

          <details class="doc"${state.docOpen ? " open" : ""}>
            <summary>Ver documento</summary>
            <div class="doc-body">
              <p class="code-label">Última operación</p>
              <pre class="code-block" tabindex="0">${esc(state.lastOp || opFind(r))}</pre>
              <p class="code-label">Documento actual · colección recorridos</p>
              <pre class="code-block" tabindex="0">${highlightJson(r)}</pre>
            </div>
          </details>

          <button class="btn-link btn-link--danger" type="button" data-action="delete-route">Eliminar recorrido</button>
        </div>
      </div>
      <div class="panel-foot">
        <button class="btn btn-primary" type="button" data-action="open-report">Reportar micro lleno</button>
        <button class="btn btn-secondary" type="button" data-action="open-add-stop">＋ Agregar parada</button>
      </div>`;
  }

  function panelParada() {
    const r = rutaSel();
    if (!r || !r.paradas[state.stopIndex]) return panelRecorrido();
    const i = state.stopIndex;
    const p = r.paradas[i];

    const reps = r.reportes_hora_pico
      .filter((rep) => rep.parada === p.nombre)
      .slice()
      .sort((a, b) => a.hora.localeCompare(b.hora));

    const list = reps.length
      ? `<ul class="report-list">${reps.map((rep) => {
          const f = FRANJAS[franjaDeHora(rep.hora)];
          return `<li class="report-item">
            <span class="report-hour">${esc(rep.hora)}</span>
            <span class="report-band">${f ? f.label : "Fuera de rango"} · micro llena</span>
          </li>`;
        }).join("")}</ul>`
      : `<p class="hint">Nadie ha reportado esta parada todavía.</p>`;

    return `<div class="panel-scroll">
        <div class="panel-view" style="--route:${esc(r.color)}">
          <button class="btn-link back" type="button" data-action="back-route">← ${esc(r.id_recorrido)} · ${esc(r.nombre)}</button>
          <p class="eyebrow">Parada ${i + 1} de ${r.paradas.length}</p>
          <h2 class="route-title stop-title" tabindex="-1">${esc(p.nombre)}</h2>
          <section class="section">
            <h3 class="section-title">Reportes en esta parada</h3>
            ${list}
          </section>
          <p class="hint" style="margin-top:14px">Los reportes son aportes de pasajeros. No son información oficial de la empresa.</p>
        </div>
      </div>
      <div class="panel-foot">
        <button class="btn btn-primary" type="button" data-action="open-report" data-stop="${i}">Reportar micro lleno aquí</button>
        <button class="btn btn-secondary" type="button" data-action="back-route">Volver al recorrido</button>
      </div>`;
  }

  function panelReporte() {
    const r = rutaSel();
    if (!r) return panelRecorrido();
    const pre = state.stopIndex != null && r.paradas[state.stopIndex] ? state.stopIndex : 0;
    const paradasOpts = r.paradas.map((p, i) =>
      `<option value="${i}"${i === pre ? " selected" : ""}>${esc(p.nombre)}</option>`
    ).join("");
    const horasOpts = HORAS.map((h) =>
      `<option value="${h}"${h === "08:00" ? " selected" : ""}>${h}</option>`
    ).join("");

    return `<div class="panel-scroll">
        <div class="panel-view" style="--route:${esc(r.color)}">
          <button class="btn-link back" type="button" data-action="back-route">← ${esc(r.id_recorrido)} · ${esc(r.nombre)}</button>
          <p class="eyebrow">Nuevo reporte</p>
          <h2 class="route-title stop-title" tabindex="-1">¿Dónde va lleno?</h2>
          <p class="hint" style="margin-top:8px">Cuéntale a otros pasajeros en qué parada y hora el micro va lleno.</p>
          <form id="report-form" novalidate>
            <div class="field">
              <label for="rep-parada">Parada</label>
              <select id="rep-parada" name="parada">${paradasOpts}</select>
            </div>
            <div class="field">
              <label for="rep-hora">Hora aproximada</label>
              <select id="rep-hora" name="hora">${horasOpts}</select>
            </div>
            ${state.formError ? `<p class="form-error" role="alert">${esc(state.formError)}</p>` : ""}
          </form>
        </div>
      </div>
      <div class="panel-foot">
        <div class="btn-row">
          <button class="btn btn-primary" type="submit" form="report-form">Guardar reporte</button>
          <button class="btn btn-secondary" type="button" data-action="back-route">Cancelar</button>
        </div>
      </div>`;
  }

  function panelComentario() {
    const r = rutaSel();
    if (!r) return panelRecorrido();
    return `<div class="panel-scroll">
        <div class="panel-view" style="--route:${esc(r.color)}">
          <button class="btn-link back" type="button" data-action="back-route">← ${esc(r.id_recorrido)} · ${esc(r.nombre)}</button>
          <p class="eyebrow">Nuevo comentario</p>
          <h2 class="route-title stop-title" tabindex="-1">Comparte tu experiencia</h2>
          <p class="hint" style="margin-top:8px">Cuenta cómo va el recorrido o cómo maneja el conductor. Tu comentario queda fechado y visible para otros pasajeros.</p>
          <form id="comment-form" novalidate>
            <div class="field">
              <label for="com-alias">Tu nombre o alias</label>
              <input id="com-alias" name="alias" type="text" maxlength="24" autocomplete="off" placeholder="Pasajero" value="${esc(state.comentarioAlias)}">
            </div>
            <div class="field">
              <label for="com-sobre">¿Sobre qué quieres comentar?</label>
              <select id="com-sobre" name="sobre">
                <option value="recorrido"${state.comentarioSobre !== "conductor" ? " selected" : ""}>El recorrido</option>
                <option value="conductor"${state.comentarioSobre === "conductor" ? " selected" : ""}>El conductor · ${esc(r.conductor.nombre)}</option>
              </select>
            </div>
            <div class="field">
              <label for="com-mensaje">Comentario</label>
              <textarea id="com-mensaje" name="mensaje" rows="3" maxlength="280" placeholder="Ej: Puntual y buena conducción" required>${esc(state.comentarioTexto)}</textarea>
            </div>
            ${state.formError ? `<p class="form-error" role="alert">${esc(state.formError)}</p>` : ""}
          </form>
        </div>
      </div>
      <div class="panel-foot">
        <div class="btn-row">
          <button class="btn btn-primary" type="submit" form="comment-form">Publicar</button>
          <button class="btn btn-secondary" type="button" data-action="back-route">Cancelar</button>
        </div>
      </div>`;
  }

  function panelCuenta() {
    if (state.usuario) {
      const nombre = state.usuario.nombre || state.usuario.usuario;
      return `<div class="panel-scroll">
          <div class="panel-view">
            <p class="eyebrow">Cuenta</p>
            <h2 class="route-title stop-title" tabindex="-1">Hola, ${esc(nombre)}</h2>
            <p class="hint" style="margin-top:8px">Sesión iniciada con RUT <strong>${esc(state.usuario.rut || state.usuario.usuario)}</strong>. Tu cuenta se valida en Oracle SQL; los recorridos, reportes y comentarios se guardan en MongoDB.</p>
          </div>
        </div>
        <div class="panel-foot">
          ${state.usuario.admin ? `<button class="btn btn-primary" type="button" data-action="open-admin">Cuentas y auditoría</button>` : ""}
          <button class="btn ${state.usuario.admin ? "btn-secondary" : "btn-primary"}" type="button" data-action="logout">Cerrar sesión</button>
          <button class="btn btn-secondary" type="button" data-action="back-route">Volver al mapa</button>
        </div>`;
    }

    const modo = state.authModo === "registro" ? "registro" : "login";
    const tabs = `<div class="comment-filters" role="group" aria-label="Acceso a la cuenta">
        <button type="button" class="filter-chip" data-action="auth-mode" data-modo="login" aria-pressed="${modo === "login"}">Ingresar</button>
        <button type="button" class="filter-chip" data-action="auth-mode" data-modo="registro" aria-pressed="${modo === "registro"}">Crear cuenta</button>
      </div>`;
    const form = modo === "login"
      ? `<form id="login-form" novalidate>
          <div class="field">
            <label for="log-nombre">Nombre</label>
            <input id="log-nombre" name="nombre" type="text" maxlength="80" autocomplete="name" placeholder="Pasajero Demo" value="${esc(state.authNombre)}">
          </div>
          <div class="field">
            <label for="log-rut">RUT</label>
            <input id="log-rut" name="rut" type="text" maxlength="20" autocomplete="username" placeholder="11.111.111-1" value="${esc(state.authRut)}">
          </div>
          <div class="field">
            <label for="log-clave">Contraseña</label>
            <input id="log-clave" name="clave" type="password" maxlength="80" autocomplete="current-password" placeholder="Tu contraseña" value="${esc(state.authClave)}">
          </div>
        </form>`
      : `<form id="registro-form" novalidate>
          <div class="field">
            <label for="reg-nombre">Nombre</label>
            <input id="reg-nombre" name="nombre" type="text" maxlength="80" autocomplete="name" placeholder="Tu nombre" value="${esc(state.authNombre)}">
          </div>
          <div class="field">
            <label for="reg-rut">RUT</label>
            <input id="reg-rut" name="rut" type="text" maxlength="20" autocomplete="username" placeholder="11.111.111-1" value="${esc(state.authRut)}">
          </div>
          <div class="field">
            <label for="reg-clave">Contraseña</label>
            <input id="reg-clave" name="clave" type="password" maxlength="80" autocomplete="new-password" placeholder="Mínimo 6 caracteres" value="${esc(state.authClave)}">
          </div>
        </form>`;
    const mensaje = state.formError
      ? `<p class="form-error" role="alert">${esc(state.formError)}</p>`
      : state.authMensaje
        ? `<p class="form-ok" role="status">${esc(state.authMensaje)}</p>`
        : "";
    return `<div class="panel-scroll">
        <div class="panel-view">
          <p class="eyebrow">Cuenta</p>
          <h2 class="route-title stop-title" tabindex="-1">${modo === "login" ? "Ingresa a Tu Recorrido" : "Crea tu cuenta"}</h2>
          <p class="hint" style="margin-top:8px">${modo === "login"
            ? "Si fallas 3 veces la contraseña, Oracle bloquea la cuenta automáticamente mediante un trigger."
            : "Tu cuenta se guarda en Oracle SQL. Después podrás ingresar con tu nombre, RUT y contraseña."}</p>
          ${tabs}
          ${mensaje}
          ${form}
        </div>
      </div>
      <div class="panel-foot">
        <div class="btn-row">
          <button class="btn btn-primary" type="submit" form="${modo === "login" ? "login-form" : "registro-form"}">${modo === "login" ? "Ingresar" : "Crear cuenta"}</button>
          <button class="btn btn-secondary" type="button" data-action="back-route">Cancelar</button>
        </div>
      </div>`;
  }

  async function submitLogin(form) {
    const fd = new FormData(form);
    const nombre = String(fd.get("nombre") || "").trim();
    const rut = String(fd.get("rut") || "").trim();
    const clave = String(fd.get("clave") || "");
    if (!nombre || !rut || !clave) {
      state.formError = "Ingresa tu nombre, RUT y contraseña.";
      renderPanel({ focus: true });
      return;
    }
    state.authNombre = nombre;
    state.authRut = rut;
    state.authClave = clave;
    state.formError = "";
    state.authMensaje = "";

    let data;
    try {
      data = await api("/api/auth/login", { method: "POST", body: JSON.stringify({ nombre, rut, clave }) });
    } catch (err) {
      state.formError = err.message;
      renderPanel({ focus: true });
      return;
    }
    if (!data.ok) {
      state.formError = data.mensaje || "No se pudo iniciar sesión.";
      state.authClave = "";
      renderPanel({ focus: true });
      return;
    }

    state.usuario = {
      usuario: data.usuario || rut,
      rut: data.rut || rut,
      nombre: data.nombre || nombre,
      admin: data.admin === true
    };
    state.authClave = "";
    state.authMensaje = "";
    state.formError = "";
    state.view = "route";
    renderAll();
    showToast(`Sesión iniciada: ${state.usuario.nombre}`);
  }

  async function submitRegistro(form) {
    const fd = new FormData(form);
    const payload = {
      nombre: String(fd.get("nombre") || "").trim(),
      rut: String(fd.get("rut") || "").trim(),
      clave: String(fd.get("clave") || "")
    };
    state.authNombre = payload.nombre;
    state.authRut = payload.rut;
    state.authClave = payload.clave;
    state.formError = "";
    state.authMensaje = "";

    let data;
    try {
      data = await api("/api/auth/registro", { method: "POST", body: JSON.stringify(payload) });
    } catch (err) {
      state.formError = err.message;
      renderPanel({ focus: true });
      return;
    }
    if (!data.ok) {
      state.formError = data.mensaje || "No se pudo crear la cuenta.";
      renderPanel({ focus: true });
      return;
    }

    state.authModo = "login";
    state.authMensaje = data.mensaje || "Cuenta creada. Ya puedes ingresar.";
    state.authRut = payload.rut;
    state.authClave = "";
    state.formError = "";
    renderPanel({ focus: true });
  }

  function panelLineas() {
    const lineas = state.lineas;
    let cuerpo;
    if (state.lineasError) {
      cuerpo = `<p class="form-error" role="alert">${esc(state.lineasError)}</p>`;
    } else if (!lineas) {
      cuerpo = `<p class="hint">Consultando Oracle…</p>`;
    } else {
      cuerpo = lineas.lista.map((l) => `<section class="section" aria-label="Línea ${esc(l.id_linea)}">
          <h3 class="line-head"><span class="chip-num" style="--c:${esc(l.color)}">${esc(l.id_linea)}</span>${esc(l.nombre)}</h3>
          ${l.conductores.map((c) => `<p class="driver"><span><strong>${esc(c.nombre)}</strong> · turno ${esc(c.turno.toLowerCase())}</span><span class="plate">${esc(c.patente)}</span></p>`).join("")}
          <p class="trip"><span class="trip-label">Paradas</span>${l.paradas.map(esc).join(' <span class="trip-arrow" aria-hidden="true">→</span> ')}</p>
          <div class="fares line-fares">
            <div class="fare"><span class="fare-label">Normal</span><span class="fare-value">${clp(l.tarifas.normal)}</span></div>
            <div class="fare"><span class="fare-label">Estudiante</span><span class="fare-value">${clp(l.tarifas.estudiante)}</span></div>
            <div class="fare"><span class="fare-label">Adulto mayor</span><span class="fare-value">${clp(l.tarifas.adulto_mayor)}</span></div>
          </div>
        </section>`).join("");
    }
    const resumen = lineas
      ? `${lineas.lista.length} líneas activas y ${lineas.totalParadas} paradas registradas por la empresa en Oracle. Las paradas que agregan los pasajeros en el mapa no se cuentan aquí.`
      : "Datos registrados por la empresa en Oracle.";

    return `<div class="panel-scroll">
        <div class="panel-view">
          <p class="eyebrow">Datos de la empresa</p>
          <h2 class="route-title stop-title" tabindex="-1">Resumen de líneas</h2>
          <p class="hint" style="margin-top:8px">${resumen}</p>
          ${cuerpo}
        </div>
      </div>
      <div class="panel-foot">
        <button class="btn btn-secondary" type="button" data-action="back-route">Volver al mapa</button>
      </div>`;
  }

  function panelAdmin() {
    const datos = state.admin;
    const error = state.adminError ? `<p class="form-error" role="alert">${esc(state.adminError)}</p>` : "";
    let cuerpo = "";
    if (datos) {
      const cuentas = datos.cuentas.map((c) => `<li class="comment-record account-row">
          <div>
            <p class="comment-meta"><span class="comment-author">${esc(c.usuario)}</span><span class="comment-date">· ${esc(c.nombre)}</span></p>
            <p class="account-state${c.bloqueada ? " account-state--blocked" : ""}">${esc(c.detalle)}</p>
          </div>
          ${c.bloqueada ? `<button class="filter-chip" type="button" data-action="desbloquear" data-usuario="${esc(c.usuario)}">Desbloquear</button>` : ""}
        </li>`).join("");
      const registros = datos.auditoria.map((a) => `<li class="comment-record">
          <p class="comment-meta"><span class="comment-kind">${esc(a.tabla)} · ${esc(a.accion)}</span><span class="comment-date">· ${esc(formatearFechaHora(a.fecha))}</span></p>
          <p class="audit-msg">${esc(a.detalle)}</p>
        </li>`).join("");
      cuerpo = `<section class="section" aria-label="Cuentas">
          <h3 class="section-title">Cuentas <span class="section-note">${datos.cuentas.length} registradas</span></h3>
          <ul class="comment-list">${cuentas}</ul>
        </section>
        <section class="section" aria-label="Auditoría">
          <h3 class="section-title">Auditoría <span class="section-note">últimos ${datos.auditoria.length} registros</span></h3>
          ${registros ? `<ul class="comment-list">${registros}</ul>` : `<p class="hint">No hay registros de auditoría.</p>`}
          <button class="btn-link btn-link--danger" type="button" data-action="limpiar-auditoria">Eliminar registros de más de 90 días</button>
        </section>`;
    } else if (!error) {
      cuerpo = `<p class="hint">Consultando Oracle…</p>`;
    }

    return `<div class="panel-scroll">
        <div class="panel-view">
          <p class="eyebrow">Administración</p>
          <h2 class="route-title stop-title" tabindex="-1">Cuentas y auditoría</h2>
          <p class="hint" style="margin-top:8px">Una cuenta se bloquea sola al tercer intento fallido. Cada cambio queda registrado en la auditoría.</p>
          ${error}
          ${cuerpo}
        </div>
      </div>
      <div class="panel-foot">
        <div class="btn-row">
          <button class="btn btn-primary" type="button" data-action="open-admin">Actualizar</button>
          <button class="btn btn-secondary" type="button" data-action="back-route">Volver al mapa</button>
        </div>
      </div>`;
  }

  function panelAgregarParada() {
    const r = rutaSel();
    if (!r) return panelRecorrido();
    const tienePunto = !!state.pendingStop;

    const form = tienePunto
      ? `<form id="stop-form" novalidate>
          <div class="field">
            <label for="stop-nombre">Nombre de la parada</label>
            <input id="stop-nombre" name="nombre" type="text" maxlength="60" autocomplete="off" placeholder="Ej: Parada 4 · Costanera" value="${esc(state.pendingName)}">
          </div>
          ${state.formError ? `<p class="form-error" role="alert">${esc(state.formError)}</p>` : ""}
          <button class="btn-link" type="button" data-action="reset-stop">Elegir otro punto en el mapa</button>
        </form>`
      : "";

    return `<div class="panel-scroll">
        <div class="panel-view" style="--route:${esc(r.color)}">
          <button class="btn-link back" type="button" data-action="cancel-form">← ${esc(r.id_recorrido)} · ${esc(r.nombre)}</button>
          <p class="eyebrow">Desvío o nueva parada</p>
          <h2 class="route-title stop-title" tabindex="-1">Agregar parada</h2>
          <p class="hint" style="margin-top:8px">${tienePunto
            ? "Punto elegido en el mapa. Ponle un nombre para guardarlo."
            : "Haz clic sobre la línea del recorrido en el mapa. El punto se ajustará a la ruta."}</p>
          ${form}
        </div>
      </div>
      <div class="panel-foot">
        ${tienePunto
          ? `<div class="btn-row">
              <button class="btn btn-primary" type="submit" form="stop-form">Agregar parada</button>
              <button class="btn btn-secondary" type="button" data-action="cancel-form">Cancelar</button>
            </div>`
          : '<button class="btn btn-secondary" type="button" data-action="cancel-form">Cancelar</button>'}
      </div>`;
  }

  function panelNuevo() {
    const n = state.nuevo;
    const conductores = state.catalogoConductores || [];
    const opcionesConductor = conductores.length
      ? `<option value="">Selecciona un conductor</option>` + conductores.map((c) => `<option value="${c.id_conductor}"${String(n.conductorId) === String(c.id_conductor) ? " selected" : ""}>${esc(c.nombre)} · ${esc(c.nombre_linea)} · ${esc(c.patente)}</option>`).join("")
      : `<option value="">${state.catalogoError ? "No se pudieron cargar los conductores" : "Cargando conductores…"}</option>`;
    const stops = n.paradas.length
      ? `<ol class="stop-list">${n.paradas.map((ll, i) => `<li class="stop-item">
            <span class="stop-num">${i + 1}</span>
            <span>Parada ${i + 1}</span>
            <span class="stop-coords">${ll.lat.toFixed(4)}, ${ll.lng.toFixed(4)}</span>
            <button type="button" class="icon-x" data-action="remove-new-stop" data-index="${i}" aria-label="Quitar parada ${i + 1}">×</button>
          </li>`).join("")}</ol>`
      : `<p class="hint" style="margin:2px 0 0">Aún no hay paradas. Haz clic en el mapa para marcarlas: el trazado seguirá las calles.</p>`;

    const swatches = PALETA.map((c) => `<button type="button" class="swatch" data-action="pick-color" data-color="${c}" style="--c:${c}" aria-pressed="${n.color === c}" aria-label="Color ${c}"></button>`).join("");

    return `<div class="panel-scroll">
        <div class="panel-view" style="--route:${esc(n.color)}">
          <button class="btn-link back" type="button" data-action="cancel-form">← Cancelar</button>
          <p class="eyebrow">Nuevo recorrido</p>
          <h2 class="route-title stop-title" tabindex="-1">Crea tu recorrido</h2>
          <form id="new-form" novalidate>
            <div class="field">
              <label for="nr-nombre">Nombre del recorrido</label>
              <input id="nr-nombre" name="nombre" data-field="nombre" type="text" maxlength="40" autocomplete="off" placeholder="Ej: Línea 21 · Mirasol" value="${esc(n.nombre)}">
            </div>
            <div class="field">
              <label for="nr-conductor">Conductor y vehículo</label>
              <select id="nr-conductor" name="conductor" data-field="conductorId">${opcionesConductor}</select>
              <span class="trazo-status">Oracle calcula las tarifas según la línea del conductor.</span>
            </div>
            <div class="field">
              <span class="field-label">Color en el mapa</span>
              <div class="swatches">${swatches}</div>
            </div>
            <div class="field">
              <span class="field-label">Paradas en el mapa <span class="field-count">${n.paradas.length}</span></span>
              ${stops}
            </div>
            <p id="trazo-status" class="trazo-status" role="status" hidden></p>
            ${n.error ? `<p class="form-error" role="alert">${esc(n.error)}</p>` : ""}
          </form>
        </div>
      </div>
      <div class="panel-foot">
        <div class="btn-row">
          <button class="btn btn-primary" type="submit" form="new-form"${n.creando ? " disabled" : ""}>${n.creando ? "Guardando…" : "Crear recorrido"}</button>
          <button class="btn btn-secondary" type="button" data-action="cancel-form">Cancelar</button>
        </div>
      </div>`;
  }

  function sheetInfo() {
    const r = rutaSel();
    if (state.view === "account") {
      return state.usuario
        ? { color: "#172026", badge: "ID", title: "Cuenta", sub: `${state.usuario.nombre || state.usuario.usuario} · sesión activa` }
        : { color: "#172026", badge: "ID", title: "Cuenta", sub: state.authModo === "registro" ? "Crea tu cuenta de pasajero" : "Ingresa a tu cuenta" };
    }
    if (state.view === "lineas") {
      return { color: "#172026", badge: "≡", title: "Resumen de líneas", sub: "Datos de la empresa en Oracle" };
    }
    if (state.view === "admin") {
      return { color: "#172026", badge: "ID", title: "Cuentas y auditoría", sub: "Administración" };
    }
    if (state.loading) {
      return { color: "#172026", badge: "…", title: "Cargando recorridos", sub: "Conectando con las bases de datos" };
    }
    if (state.loadError) {
      return { color: "#172026", badge: "!", title: "Sin conexión", sub: "No se pudo consultar el servidor" };
    }
    if (state.view === "new" && state.nuevo) {
      const n = state.nuevo.paradas.length;
      return {
        color: state.nuevo.color,
        badge: "＋",
        title: "Nuevo recorrido",
        sub: n === 0
          ? "Toca el mapa para marcar paradas"
          : `${n} ${n === 1 ? "parada marcada" : "paradas marcadas"}`
      };
    }
    if (!r) {
      return { color: "#172026", badge: "＋", title: "Sin recorridos", sub: "Crea un recorrido nuevo" };
    }
    if (state.view === "report") {
      return { color: r.color, badge: r.id_recorrido, title: "Reportar micro lleno", sub: `${r.nombre} · elige parada y hora` };
    }
    if (state.view === "comment") {
      return { color: r.color, badge: r.id_recorrido, title: "Nuevo comentario", sub: `${r.nombre} · comparte tu experiencia` };
    }
    if (state.view === "add-stop") {
      return {
        color: r.color,
        badge: r.id_recorrido,
        title: "Agregar parada",
        sub: state.pendingStop ? "Punto elegido · toca para nombrar" : "Toca la línea en el mapa"
      };
    }
    if (state.stopIndex != null && r.paradas[state.stopIndex]) {
      return {
        color: r.color,
        badge: r.id_recorrido,
        title: r.paradas[state.stopIndex].nombre,
        sub: `Parada ${state.stopIndex + 1} de ${r.paradas.length} · ${r.nombre}`
      };
    }
    return {
      color: r.color,
      badge: r.id_recorrido,
      title: r.nombre,
      sub: `${r.paradas.length} paradas · ${clp(r.tarifa_normal)}`
    };
  }

  function syncPanelState() {
    panelEl.classList.toggle("is-collapsed", !state.panelOpen);
    appEl.classList.toggle("is-collapsed", !state.panelOpen);
  }

  function setPanelOpen(open) {
    if (state.panelOpen === open) return;
    state.panelOpen = open;
    syncPanelState();
    const toggle = panelEl.querySelector(".sheet-toggle");
    if (toggle) toggle.setAttribute("aria-expanded", String(open));
    renderHint();
    refitActual();
  }

  // Si el acordeón está plegado en móvil, lo abre y avisa si hubo cambio.
  function abrirPanel() {
    if (state.panelOpen) return false;
    state.panelOpen = true;
    syncPanelState();
    const toggle = panelEl.querySelector(".sheet-toggle");
    if (toggle) toggle.setAttribute("aria-expanded", "true");
    return true;
  }

  function renderPanel({ focus = false } = {}) {
    let html = "";
    if (state.view === "account") html = panelCuenta();
    else if (state.view === "lineas") html = panelLineas();
    else if (state.view === "admin") html = panelAdmin();
    else if (state.view === "new") html = panelNuevo();
    else if (state.view === "report") html = panelReporte();
    else if (state.view === "comment") html = panelComentario();
    else if (state.view === "add-stop") html = panelAgregarParada();
    else if (state.stopIndex != null) html = panelParada();
    else html = panelRecorrido();

    const info = sheetInfo();
    const header = `<button class="sheet-toggle" type="button" data-action="toggle-panel" aria-expanded="${state.panelOpen}" aria-controls="panel-content" style="--route:${esc(info.color)}">
        <span class="sheet-grip" aria-hidden="true"></span>
        <span class="sheet-badge">${esc(info.badge)}</span>
        <span class="sheet-toggle-text">
          <span class="sheet-toggle-title">${esc(info.title)}</span>
          <span class="sheet-toggle-sub">${esc(info.sub)}</span>
        </span>
        <span class="sheet-chevron" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none"><path d="M3.5 6 8 10.5 12.5 6" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>
        </span>
      </button>`;

    panelEl.innerHTML = header + `<div id="panel-content" class="panel-content">${html}</div>`;

    const details = panelEl.querySelector("details.doc");
    if (details) {
      details.addEventListener("toggle", () => { state.docOpen = details.open; });
    }

    actualizarEstadoTrazo();

    if (focus && state.panelOpen) {
      const target = panelEl.querySelector("input:not([type=hidden]), select, textarea") || panelEl.querySelector(".route-title");
      if (target) target.focus({ preventScroll: true });
    }
  }

  function actualizarEstadoTrazo() {
    const el = panelEl.querySelector("#trazo-status");
    const n = state.nuevo;
    if (!el || !n) return;
    let texto = "";
    if (n.paradas.length >= 2) {
      if (n.creando) texto = "Guardando recorrido…";
      else if (n.trazando) texto = "Calculando trazado por calles…";
      else if (n.trazado) texto = "Trazado por calles listo.";
      else if (n.trazoFallo) texto = "Sin conexión al trazador: se usará una línea recta.";
    }
    el.textContent = texto;
    el.hidden = !texto;
    el.classList.toggle("trazo-status--error", !!n.trazoFallo && !n.trazando && !n.creando);
  }

  // ---------- mapa: líneas, paradas y fantasmas ----------
  function mostrarGhost(latlng) {
    if (!ghostMarker) {
      ghostMarker = L.marker(latlng, {
        icon: L.divIcon({
          className: "ghost-icon",
          iconSize: [22, 22],
          iconAnchor: [11, 11],
          html: '<span class="ghost-dot"></span>'
        }),
        interactive: false,
        keyboard: false,
        zIndexOffset: 650
      }).addTo(map);
    } else {
      ghostMarker.setLatLng(latlng);
      if (!map.hasLayer(ghostMarker)) ghostMarker.addTo(map);
    }
  }

  function quitarGhost() {
    if (ghostMarker) {
      map.removeLayer(ghostMarker);
      ghostMarker = null;
    }
  }

  function renderMap() {
    lineasLayer.clearLayers();
    paradasLayer.clearLayers();
    pendientesLayer.clearLayers();

    const flash = state.flash;
    state.flash = null;

    const picking = state.view === "add-stop" || state.view === "new";
    mapEl.classList.toggle("is-picking", picking);

    const sel = rutaSel();

    state.recorridos.forEach((r) => {
      const coords = coordsDe(r);
      if (coords.length < 2) return;
      const esSel = state.view !== "new" && r.id_recorrido === state.selectedId;

      // Estilo de línea de metro: trazo grueso con borde claro y color legible.
      const casing = L.polyline(coords, {
        color: "#fffdf8",
        weight: esSel ? 12 : 8.5,
        opacity: esSel ? 0.96 : 0.8,
        lineCap: "round",
        lineJoin: "round",
        interactive: false
      });

      const linea = L.polyline(coords, {
        color: r.color,
        weight: esSel ? 7.5 : 4.5,
        opacity: esSel ? 1 : 0.85,
        lineCap: "round",
        lineJoin: "round",
        interactive: !picking,
        bubblingMouseEvents: false
      });

      if (!picking) {
        linea.on("click", () => {
          if (!esSel) selectRoute(r.id_recorrido);
        });
      }

      lineasLayer.addLayer(casing);
      lineasLayer.addLayer(linea);
    });

    if (sel && state.view !== "new") {
      const lastIdx = sel.paradas.length - 1;
      sel.paradas.forEach((p, i) => {
        const badge = i === 0 || i === lastIdx
          ? `<span class="line-badge" aria-hidden="true">${esc(sel.id_recorrido)}</span>`
          : "";
        const icon = L.divIcon({
          className: "stop-icon",
          iconSize: [34, 34],
          iconAnchor: [17, 17],
          html: `<button type="button" class="stop-marker${state.stopIndex === i ? " is-selected" : ""}" data-stop-index="${i}" aria-label="Parada ${i + 1}: ${esc(p.nombre)}" style="--route:${esc(sel.color)}"><span class="dot"></span><span class="stop-label">${esc(p.nombre)}</span>${badge}</button>`
        });

        const marker = L.marker([p.lat, p.lng], {
          icon,
          keyboard: false,
          interactive: !picking,
          zIndexOffset: state.stopIndex === i ? 400 : flash && flash.index === i ? 500 : 0
        });

        if (!picking) marker.on("click", () => selectStop(i));
        paradasLayer.addLayer(marker);
      });

      if (flash && flash.id === sel.id_recorrido) {
        const idx = flash.index;
        requestAnimationFrame(() => {
          const layer = paradasLayer.getLayers()[idx];
          const el = layer && layer.getElement ? layer.getElement() : null;
          const btn = el ? el.querySelector(".stop-marker") : null;
          if (btn) {
            btn.classList.add("pulse");
            setTimeout(() => btn.classList.remove("pulse"), 2400);
          }
        });
      }
    }

    if (state.view === "new" && state.nuevo) {
      const stops = state.nuevo.paradas;
      const trazado = state.nuevo.trazado;
      if (trazado && trazado.length >= 2) {
        pendientesLayer.addLayer(L.polyline(trazado, {
          color: "#fffdf8", weight: 10, opacity: 0.92, lineCap: "round", lineJoin: "round", interactive: false
        }));
        pendientesLayer.addLayer(L.polyline(trazado, {
          color: state.nuevo.color, weight: 6, opacity: 0.95, lineCap: "round", lineJoin: "round", interactive: false
        }));
      } else if (stops.length >= 2) {
        // Guía recta punteada mientras se calcula el trazado por calles (o si no hay conexión).
        pendientesLayer.addLayer(L.polyline(stops.map((s) => [s.lat, s.lng]), {
          color: state.nuevo.color, weight: 3.5, opacity: 0.75, dashArray: "2 9", lineCap: "round", interactive: false
        }));
      }
      stops.forEach((s, i) => {
        const icon = L.divIcon({
          className: "pending-icon",
          iconSize: [26, 26],
          iconAnchor: [13, 13],
          html: `<span class="pending-num" style="--c:${esc(state.nuevo.color)}">${i + 1}</span>`
        });
        pendientesLayer.addLayer(L.marker([s.lat, s.lng], { icon, interactive: false, keyboard: false }));
      });
    }

    if (state.view !== "add-stop") {
      quitarGhost();
    } else if (state.pendingStop) {
      mostrarGhost([state.pendingStop.lat, state.pendingStop.lng]);
    }
  }

  function renderHint() {
    let texto = "";
    // En móvil las instrucciones viven en la cabecera del acordeón y en el panel:
    // así no queda un aviso flotante tapando el mapa ni los botones.
    if (window.innerWidth > 860) {
      if (state.view === "add-stop" && state.selectedId) {
        texto = state.pendingStop
          ? "Punto elegido · escribe el nombre en el panel"
          : "Haz clic sobre la línea para ubicar la parada · Esc para cancelar";
      } else if (state.view === "new") {
        texto = state.nuevo && state.nuevo.paradas.length >= 2
          ? "Sigue agregando paradas o crea el recorrido desde el panel"
          : "Haz clic en el mapa para marcar las paradas en orden · Esc para cancelar";
      }
    }
    hintEl.hidden = !texto;
    hintEl.textContent = texto;
  }

  function renderAll({ focusPanel = false } = {}) {
    actualizarBotonCuenta();
    renderRouteBar();
    renderPanel({ focus: focusPanel });
    renderMap();
    renderHint();
  }

  // ---------- encuadre del mapa ----------
  function paddingMapa() {
    if (window.innerWidth <= 860) {
      // En móvil el área visible cambia según el acordeón esté abierto o plegado.
      const bottom = state.panelOpen
        ? Math.round(window.innerHeight * 0.56) + 28
        : 98;
      return {
        paddingTopLeft: [28, 164],
        paddingBottomRight: [28, bottom]
      };
    }
    return {
      paddingTopLeft: [44, 172],
      paddingBottomRight: [408, 56]
    };
  }

  function encuadrarCoords(coords, maxZoom = 15) {
    if (!coords || !coords.length) return;
    const bounds = L.latLngBounds(coords);
    const padding = paddingMapa();
    if (REDUCED) {
      map.fitBounds(bounds, { ...padding, maxZoom, animate: false });
    } else {
      map.flyToBounds(bounds, { ...padding, maxZoom, duration: 0.55 });
    }
  }

  function encuadrarRuta(r, maxZoom = 15) {
    if (!r) return;
    encuadrarCoords(coordsDe(r), maxZoom);
  }

  function refitActual() {
    if (state.view === "new" && state.nuevo && state.nuevo.paradas.length) {
      encuadrarCoords(state.nuevo.paradas.map((s) => [s.lat, s.lng]), 15);
      return;
    }
    const r = rutaSel();
    if (r) {
      encuadrarRuta(r);
    } else if (REDUCED) {
      map.setView(CENTRO, 13, { animate: false });
    } else {
      map.flyTo(CENTRO, 13, { duration: 0.5 });
    }
  }

  function puntoMasCercanoEnCoords(coords, latlng) {
    if (!coords || !coords.length) return L.latLng(latlng);
    if (coords.length === 1) return L.latLng(coords[0][0], coords[0][1]);

    const zoom = map.getZoom();
    const p = map.project(latlng, zoom);
    let best = null;
    let bestD = Infinity;

    for (let i = 0; i < coords.length - 1; i++) {
      const a = map.project(L.latLng(coords[i][0], coords[i][1]), zoom);
      const b = map.project(L.latLng(coords[i + 1][0], coords[i + 1][1]), zoom);
      const ab = b.subtract(a);
      const len2 = ab.x * ab.x + ab.y * ab.y;
      let t = len2 === 0 ? 0 : ((p.x - a.x) * ab.x + (p.y - a.y) * ab.y) / len2;
      t = Math.max(0, Math.min(1, t));
      const q = L.point(a.x + ab.x * t, a.y + ab.y * t);
      const d = q.distanceTo(p);
      if (d < bestD) {
        bestD = d;
        best = q;
      }
    }
    return map.unproject(best, zoom);
  }

  function puntoMasCercano(ruta, latlng) {
    return puntoMasCercanoEnCoords(coordsDe(ruta), latlng);
  }

  // Pega las paradas al trazado real por calles para que las estaciones queden sobre la línea.
  function ajustarParadasATrazado(paradas, trazado) {
    if (!trazado || trazado.length < 2) return paradas;
    return paradas.map((s) => {
      const q = puntoMasCercanoEnCoords(trazado, L.latLng(s.lat, s.lng));
      return { lat: r5(q.lat), lng: r5(q.lng) };
    });
  }

  // ---------- acciones ----------
  function nuevoVacio() {
    const usados = new Set(state.recorridos.map((r) => r.color));
    const patentesUsadas = new Set(state.recorridos.map((r) => r.conductor && r.conductor.patente));
    const libre = state.catalogoConductores.find((c) => !patentesUsadas.has(c.patente)) || state.catalogoConductores[0];
    return {
      nombre: "",
      conductorId: libre ? String(libre.id_conductor) : "",
      color: PALETA.find((c) => !usados.has(c)) || PALETA[0],
      paradas: [],
      trazado: null,
      trazando: false,
      trazoFallo: false,
      creando: false,
      error: ""
    };
  }

  let nuevoTrazoSeq = 0;

  // Pide a OSRM un trazado por calles para las paradas actuales del recorrido nuevo.
  function pedirTrazadoNuevo() {
    const n = state.nuevo;
    if (!n) return;
    const seq = ++nuevoTrazoSeq;
    n.trazado = null;
    n.trazoFallo = false;

    if (n.paradas.length < 2) {
      n.trazando = false;
      n.trazoPromesa = null;
      actualizarEstadoTrazo();
      return;
    }

    n.trazando = true;
    const paradas = n.paradas.map((s) => ({ lat: s.lat, lng: s.lng }));
    n.trazoPromesa = obtenerTrazadoPorCalles(paradas)
      .then((trazado) => {
        if (state.nuevo !== n || seq !== nuevoTrazoSeq) return null;
        n.trazado = trazado;
        n.paradas = ajustarParadasATrazado(paradas, trazado);
        n.trazando = false;
        n.trazoFallo = false;
        if (state.view === "new") {
          renderMap();
          actualizarEstadoTrazo();
        }
        return trazado;
      })
      .catch(() => {
        if (state.nuevo !== n || seq !== nuevoTrazoSeq) return null;
        n.trazando = false;
        n.trazoFallo = true;
        if (state.view === "new") {
          renderMap();
          actualizarEstadoTrazo();
        }
        return null;
      });
    actualizarEstadoTrazo();
  }

  // ---------- carga desde el backend ----------
  async function recargarSilencioso() {
    try {
      const data = await api("/api/recorridos");
      state.geometria = new Map();
      state.recorridos = (data.recorridos || []).map(normalizarRecorrido);
    } catch { /* se reintenta en la próxima acción */ }
  }

  async function cargarConductores() {
    try {
      const lista = await api("/api/catalogo/conductores");
      state.catalogoConductores = Array.isArray(lista) ? lista : [];
      state.catalogoError = "";
    } catch (err) {
      state.catalogoError = err.message || "No se pudo consultar Oracle.";
    }
  }

  async function abrirLineas() {
    prepararVista("lineas");
    state.lineasError = "";
    renderAll({ focusPanel: true });
    try {
      const [lista, estadisticas] = await Promise.all([
        api("/api/catalogo/lineas"),
        api("/api/catalogo/estadisticas")
      ]);
      state.lineas = { lista, totalParadas: estadisticas.total_paradas };
    } catch (err) {
      state.lineasError = err.message;
    }
    if (state.view === "lineas") renderPanel();
  }

  async function abrirAdmin() {
    prepararVista("admin");
    renderAll({ focusPanel: true });
    await cargarAdmin();
  }

  async function cargarAdmin() {
    state.adminError = "";
    try {
      const [{ cuentas }, { auditoria }] = await Promise.all([
        api("/api/admin/cuentas"),
        api("/api/admin/auditoria")
      ]);
      state.admin = { cuentas, auditoria };
    } catch (err) {
      state.admin = null;
      state.adminError = err.message;
    }
    if (state.view !== "admin") return;
    const scroller = panelEl.querySelector(".panel-scroll");
    const top = scroller ? scroller.scrollTop : 0;
    renderPanel();
    panelEl.querySelector(".panel-scroll").scrollTop = top;
  }

  async function desbloquearCuenta(usuario) {
    try {
      const data = await api(`/api/admin/cuentas/${encodeURIComponent(usuario)}/desbloquear`, { method: "POST" });
      showToast(`${usuario}: ${data.mensaje}`);
    } catch (err) {
      showToast(`No se pudo desbloquear: ${err.message}`);
    }
    await cargarAdmin();
  }

  async function limpiarAuditoria() {
    try {
      const { eliminados } = await api("/api/admin/auditoria/limpiar", { method: "POST" });
      showToast(eliminados === 1 ? "1 registro antiguo eliminado" : `${eliminados} registros antiguos eliminados`);
    } catch (err) {
      showToast(`No se pudo limpiar la auditoría: ${err.message}`);
    }
    await cargarAdmin();
  }

  async function cerrarSesion() {
    try {
      await api("/api/auth/logout", { method: "POST" });
    } catch (err) {
      showToast(`No se pudo cerrar la sesión: ${err.message}`);
      return;
    }
    state.usuario = null;
    state.admin = null;
    state.authRut = "";
    state.authNombre = "";
    state.authClave = "";
    state.authMensaje = "";
    state.formError = "";
    state.authModo = "login";
    state.view = "route";
    renderAll();
    showToast("Sesión cerrada");
  }

  // Deja limpio cualquier formulario a medias antes de abrir una vista de consulta.
  function prepararVista(vista) {
    clearToast();
    abrirPanel();
    nuevoTrazoSeq++;
    state.view = vista;
    state.stopIndex = null;
    state.pendingStop = null;
    state.pendingName = "";
    state.nuevo = null;
    state.formError = "";
    quitarGhost();
  }

  async function cargarDatosIniciales() {
    state.loading = true;
    state.loadError = "";
    renderAll();
    try {
      const data = await api("/api/recorridos");
      state.geometria = new Map();
      state.recorridos = (data.recorridos || []).map(normalizarRecorrido);
      if (state.recorridos.length) {
        const actual = state.recorridos.find((r) => r.id_recorrido === state.selectedId) || state.recorridos[0];
        state.selectedId = actual.id_recorrido;
        state.lastOp = opFind(actual);
      } else {
        state.selectedId = null;
      }
    } catch (err) {
      state.loadError = err.message || "No se pudo conectar con el servidor.";
    }
    state.loading = false;
    renderAll();
    const r = rutaSel();
    if (r) {
      const coords = coordsDe(r);
      if (coords.length) map.fitBounds(L.latLngBounds(coords), { ...paddingMapa(), maxZoom: 14, animate: false });
    }
  }

  function selectRoute(id) {
    const r = state.recorridos.find((x) => x.id_recorrido === id);
    if (!r) return;
    clearToast();
    state.selectedId = id;
    state.stopIndex = null;
    state.view = "route";
    state.pendingStop = null;
    state.pendingName = "";
    state.formError = "";
    state.nuevo = null;
    state.filtroComentarios = "todos";
    state.comentarioSobre = "recorrido";
    state.lastOp = opFind(r);
    renderAll();
    encuadrarRuta(r);
  }

  function selectStop(i) {
    if (state.view === "add-stop" || state.view === "new") return;
    const abrio = abrirPanel();
    state.stopIndex = i;
    state.view = "route";
    state.formError = "";
    renderMap();
    renderPanel({ focus: true });
    const r = rutaSel();
    if (abrio && r) encuadrarRuta(r);
  }

  async function startNewRoute() {
    clearToast();
    abrirPanel();
    nuevoTrazoSeq++;
    if (!state.catalogoConductores.length) await cargarConductores();
    state.view = "new";
    state.stopIndex = null;
    state.pendingStop = null;
    state.pendingName = "";
    state.formError = "";
    state.docOpen = false;
    state.nuevo = nuevoVacio();
    quitarGhost();
    renderAll({ focusPanel: true });
  }

  function cancelarFormulario() {
    clearToast();
    nuevoTrazoSeq++;
    state.view = "route";
    state.pendingStop = null;
    state.pendingName = "";
    state.nuevo = null;
    state.formError = "";
    state.authMensaje = "";
    state.comentarioAlias = "";
    state.comentarioTexto = "";
    state.comentarioSobre = "recorrido";
    quitarGhost();
    renderAll();
  }

  async function submitReport(form) {
    const r = rutaSel();
    if (!r) return;
    const paradaIdx = parseInt(form.elements.parada.value, 10);
    const parada = r.paradas[paradaIdx];
    const hora = form.elements.hora.value;
    if (!parada || !HORAS.includes(hora)) {
      state.formError = "Elige una parada y una hora válidas.";
      renderPanel();
      return;
    }

    const reporte = { parada: parada.nombre, hora };
    let data;
    try {
      data = await api(`/api/recorridos/${encodeURIComponent(r.id_recorrido)}/reportes`, {
        method: "POST",
        body: JSON.stringify(reporte)
      });
      reemplazarRecorrido(data.recorrido);
    } catch (err) {
      state.formError = err.message;
      renderPanel();
      return;
    }

    state.lastOp = data.operacion;
    state.formError = "";

    const veniaDeParada = state.stopIndex != null ? state.stopIndex : null;
    state.view = "route";
    state.stopIndex = veniaDeParada;
    state.flash = { id: r.id_recorrido, index: paradaIdx };

    renderAll();
    showToast(`Reporte guardado: ${parada.nombre} · ${hora}`);
  }

  async function submitComment(form) {
    const r = rutaSel();
    if (!r) return;
    const fd = new FormData(form);
    const alias = String(fd.get("alias") || "").trim().slice(0, 24) || "Pasajero";
    const mensaje = String(fd.get("mensaje") || "").trim();

    if (mensaje.length < 3) {
      state.formError = "Escribe un comentario breve (mínimo 3 caracteres).";
      renderPanel({ focus: true });
      return;
    }

    const sobre = fd.get("sobre") === "conductor" ? "conductor" : "recorrido";
    let data;
    try {
      data = await api(`/api/recorridos/${encodeURIComponent(r.id_recorrido)}/comentarios`, {
        method: "POST",
        body: JSON.stringify({ usuario: alias, mensaje: mensaje.slice(0, 280), sobre })
      });
      reemplazarRecorrido(data.recorrido);
    } catch (err) {
      state.formError = err.message;
      renderPanel({ focus: true });
      return;
    }

    state.lastOp = data.operacion;
    state.view = "route";
    state.stopIndex = null;
    state.formError = "";
    state.comentarioAlias = "";
    state.comentarioTexto = "";
    state.comentarioSobre = "recorrido";
    state.filtroComentarios = "todos";

    renderAll();

    // Llevar el scroll del panel a los comentarios para que se vea el recién publicado.
    const scroller = panelEl.querySelector(".panel-scroll");
    const seccion = panelEl.querySelector(".comments-section");
    if (scroller && seccion) {
      const top = seccion.getBoundingClientRect().top - scroller.getBoundingClientRect().top + scroller.scrollTop - 12;
      scroller.scrollTop = Math.max(0, top);
    }
    showToast(`Comentario publicado sobre ${sobre === "conductor" ? "el conductor" : "el recorrido"}`);
  }

  async function submitAddStop(form) {
    const r = rutaSel();
    if (!r) return;
    if (!state.pendingStop) {
      state.formError = "Elige primero un punto en el mapa.";
      renderAll();
      return;
    }

    const nombre = String(form.elements.nombre.value || "").trim();
    if (!nombre) {
      state.formError = "Escribe un nombre para la parada.";
      renderPanel({ focus: true });
      return;
    }
    if (r.paradas.some((p) => p.nombre.toLowerCase() === nombre.toLowerCase())) {
      state.formError = "Ya existe una parada con ese nombre en este recorrido.";
      renderPanel({ focus: true });
      return;
    }

    const parada = { nombre, lat: r5(state.pendingStop.lat), lng: r5(state.pendingStop.lng) };
    let data;
    try {
      data = await api(`/api/recorridos/${encodeURIComponent(r.id_recorrido)}/paradas`, {
        method: "POST",
        body: JSON.stringify(parada)
      });
      reemplazarRecorrido(data.recorrido);
    } catch (err) {
      state.formError = err.message;
      renderPanel({ focus: true });
      return;
    }

    const idx = data.recorrido.paradas.length - 1;
    state.lastOp = data.operacion;
    state.view = "route";
    state.stopIndex = null;
    state.pendingStop = null;
    state.pendingName = "";
    state.formError = "";
    quitarGhost();
    state.flash = { id: r.id_recorrido, index: idx };

    renderAll();
    showToast(`Parada agregada: ${nombre}`);
  }

  async function submitNewRoute(form) {
    const n = state.nuevo;
    if (!n || n.creando) return;
    const fd = new FormData(form);
    const nombre = String(fd.get("nombre") || "").trim();
    const cond = state.catalogoConductores.find((c) => String(c.id_conductor) === String(n.conductorId));

    const faltan = [];
    if (nombre.length < 2) faltan.push("el nombre del recorrido");
    if (!cond) faltan.push("un conductor registrado");
    if (n.paradas.length < 2) faltan.push("al menos 2 paradas en el mapa");

    if (faltan.length) {
      n.error = "Falta completar: " + faltan.join(", ") + ".";
      renderPanel();
      return;
    }
    if (state.recorridos.some((r) => r.nombre.toLowerCase() === nombre.toLowerCase())) {
      n.error = "Ya existe un recorrido con ese nombre.";
      renderPanel();
      return;
    }

    // Si el trazado por calles aún no está listo, se intenta una vez más antes de crear.
    if (!n.trazado) {
      const paradasBase = n.paradas.map((s) => ({ lat: s.lat, lng: s.lng }));
      n.creando = true;
      n.error = "";
      renderPanel();
      try {
        const trazado = await obtenerTrazadoPorCalles(paradasBase);
        n.paradas = ajustarParadasATrazado(paradasBase, trazado);
        n.trazado = trazado;
        n.trazoFallo = false;
      } catch (err) {
        n.trazoFallo = true;
      }
      if (state.nuevo !== n || state.view !== "new") return;
      n.creando = false;
      n.trazando = false;
    }

    const porCalles = !!(n.trazado && n.trazado.length >= 2);
    const trazadoFinal = porCalles ? n.trazado : n.paradas.map((s) => [r5(s.lat), r5(s.lng)]);
    const paradasPayload = n.paradas.map((s, i) => ({
      nombre: `Parada ${i + 1}`,
      lat: r5(s.lat),
      lng: r5(s.lng)
    }));

    n.creando = true;
    n.error = "";
    renderPanel();

    let data;
    try {
      data = await api("/api/recorridos", {
        method: "POST",
        body: JSON.stringify({
          nombre,
          color: n.color,
          conductor: { nombre: cond.nombre, patente: cond.patente },
          id_linea: cond.id_linea,
          paradas: paradasPayload,
          trazado: trazadoFinal
        })
      });
    } catch (err) {
      if (state.nuevo !== n || state.view !== "new") return;
      n.creando = false;
      n.error = err.message;
      renderPanel();
      return;
    }

    if (state.nuevo !== n || state.view !== "new") {
      // El usuario canceló mientras el servidor guardaba: sincronizamos la lista al volver.
      await recargarSilencioso();
      if (state.view === "route") renderAll();
      return;
    }

    const doc = normalizarRecorrido(data.recorrido);
    state.recorridos.push(doc);
    state.selectedId = doc.id_recorrido;
    state.stopIndex = null;
    state.view = "route";
    state.nuevo = null;
    state.filtroComentarios = "todos";
    state.lastOp = data.operacion;

    renderAll();
    encuadrarRuta(doc);
    showToast(porCalles
      ? `Recorrido ${doc.id_recorrido} creado`
      : `Recorrido ${doc.id_recorrido} creado · sin conexión al trazador, se usó línea recta`);
  }

  async function deleteSelected() {
    const r = rutaSel();
    if (!r) return;
    const idx = state.recorridos.findIndex((x) => x.id_recorrido === r.id_recorrido);

    let data;
    try {
      data = await api(`/api/recorridos/${encodeURIComponent(r.id_recorrido)}`, { method: "DELETE" });
    } catch (err) {
      showToast(`No se pudo eliminar: ${err.message}`);
      return;
    }

    const ruta = normalizarRecorrido(data.recorrido);
    state.deleted = {
      ruta,
      trazado: data.recorrido.trazado || state.geometria.get(r.id_recorrido) || [],
      idx
    };

    state.recorridos.splice(idx, 1);
    state.geometria.delete(r.id_recorrido);
    state.lastOp = data.operacion;

    const siguiente = state.recorridos[Math.min(idx, state.recorridos.length - 1)] || null;
    state.selectedId = siguiente ? siguiente.id_recorrido : null;
    state.stopIndex = null;
    state.view = "route";
    state.docOpen = false;

    renderAll();
    if (siguiente) encuadrarRuta(siguiente);

    showToast(`Recorrido ${r.nombre} eliminado`, {
      actionLabel: "Deshacer",
      duration: 6000,
      onAction: undoDelete
    });
  }

  async function undoDelete() {
    const b = state.deleted;
    if (!b) return;
    state.deleted = null;

    let data;
    try {
      data = await api("/api/recorridos/restaurar", {
        method: "POST",
        body: JSON.stringify({ recorrido: { ...b.ruta, trazado: b.trazado } })
      });
    } catch (err) {
      showToast(`No se pudo restaurar: ${err.message}`);
      return;
    }

    const doc = normalizarRecorrido(data.recorrido);
    state.recorridos.splice(Math.min(b.idx, state.recorridos.length), 0, doc);

    state.selectedId = doc.id_recorrido;
    state.stopIndex = null;
    state.view = "route";
    state.lastOp = data.operacion;

    renderAll();
    encuadrarRuta(doc);
    showToast(`Recorrido ${doc.nombre} restaurado`);
  }

  // ---------- eventos del panel ----------
  let sheetSwipedAt = 0;

  panelEl.addEventListener("click", (e) => {
    const btn = e.target.closest("[data-action]");
    if (!btn) return;
    const action = btn.dataset.action;

    if (action === "toggle-panel") {
      // Un swipe ya resolvió el cambio; ignoramos el click que dispara el botón después.
      if (Date.now() - sheetSwipedAt < 450) return;
      setPanelOpen(!state.panelOpen);
      return;
    }

    // Cualquier acción nueva descarta el aviso anterior (salvo el propio botón Deshacer).
    clearToast();

    if (action === "back-route") {
      state.stopIndex = null;
      state.view = "route";
      state.formError = "";
      state.authMensaje = "";
      state.authClave = "";
      renderAll();
    } else if (action === "auth-mode") {
      const modo = btn.dataset.modo === "registro" ? "registro" : "login";
      if (state.authModo !== modo) {
        state.authModo = modo;
        state.formError = "";
        state.authMensaje = "";
        state.authClave = "";
        renderPanel({ focus: true });
      }
    } else if (action === "logout") {
      cerrarSesion();
    } else if (action === "open-admin") {
      abrirAdmin();
    } else if (action === "desbloquear") {
      desbloquearCuenta(btn.dataset.usuario);
    } else if (action === "limpiar-auditoria") {
      limpiarAuditoria();
    } else if (action === "reload") {
      cargarDatosIniciales();
    } else if (action === "open-report") {
      abrirPanel();
      if (btn.dataset.stop != null) state.stopIndex = parseInt(btn.dataset.stop, 10);
      state.view = "report";
      state.formError = "";
      state.pendingStop = null;
      quitarGhost();
      renderAll({ focusPanel: true });
    } else if (action === "open-comment") {
      abrirPanel();
      state.view = "comment";
      state.stopIndex = null;
      state.pendingStop = null;
      state.formError = "";
      state.comentarioAlias = state.usuario ? state.usuario.nombre || state.usuario.usuario : "";
      state.comentarioTexto = "";
      state.comentarioSobre = "recorrido";
      quitarGhost();
      renderAll({ focusPanel: true });
    } else if (action === "filtrar-comentarios") {
      const f = btn.dataset.filtro;
      if (["todos", "recorrido", "conductor"].includes(f)) {
        const scroller = panelEl.querySelector(".panel-scroll");
        const top = scroller ? scroller.scrollTop : 0;
        state.filtroComentarios = f;
        renderPanel();
        const sc2 = panelEl.querySelector(".panel-scroll");
        if (sc2) sc2.scrollTop = top;
        const nb = panelEl.querySelector(`[data-action="filtrar-comentarios"][data-filtro="${f}"]`);
        if (nb) nb.focus({ preventScroll: true });
      }
    } else if (action === "open-add-stop") {
      if (!rutaSel()) return;
      abrirPanel();
      state.view = "add-stop";
      state.stopIndex = null;
      state.pendingStop = null;
      state.pendingName = "";
      state.formError = "";
      quitarGhost();
      renderAll();
    } else if (action === "new") {
      startNewRoute();
    } else if (action === "cancel-form") {
      cancelarFormulario();
    } else if (action === "reset-stop") {
      state.pendingStop = null;
      state.pendingName = "";
      state.formError = "";
      quitarGhost();
      renderAll();
    } else if (action === "remove-new-stop" && state.nuevo) {
      const i = parseInt(btn.dataset.index, 10);
      if (!Number.isNaN(i) && !state.nuevo.creando) {
        state.nuevo.paradas.splice(i, 1);
        state.nuevo.error = "";
        pedirTrazadoNuevo();
        renderAll();
      }
    } else if (action === "pick-color" && state.nuevo) {
      state.nuevo.color = btn.dataset.color;
      state.nuevo.error = "";
      renderAll();
    } else if (action === "select-stop") {
      const i = parseInt(btn.dataset.index, 10);
      if (!Number.isNaN(i)) selectStop(i);
    } else if (action === "delete-route") {
      deleteSelected();
    }
  });

  panelEl.addEventListener("submit", (e) => {
    e.preventDefault();
    clearToast();
    if (e.target.id === "report-form") submitReport(e.target);
    else if (e.target.id === "comment-form") submitComment(e.target);
    else if (e.target.id === "stop-form") submitAddStop(e.target);
    else if (e.target.id === "new-form") submitNewRoute(e.target);
    else if (e.target.id === "login-form") submitLogin(e.target);
    else if (e.target.id === "registro-form") submitRegistro(e.target);
  });

  panelEl.addEventListener("input", (e) => {
    const t = e.target;
    if (t.dataset && t.dataset.field && state.nuevo) {
      state.nuevo[t.dataset.field] = t.value;
    } else if (t.id === "stop-nombre") {
      state.pendingName = t.value;
    } else if (t.id === "com-alias") {
      state.comentarioAlias = t.value;
    } else if (t.id === "com-mensaje") {
      state.comentarioTexto = t.value;
    } else if (t.id === "log-rut" || t.id === "reg-rut") {
      state.authRut = t.value;
    } else if (t.id === "log-clave" || t.id === "reg-clave") {
      state.authClave = t.value;
    } else if (t.id === "log-nombre" || t.id === "reg-nombre") {
      state.authNombre = t.value;
    } else if (t.id === "nr-conductor" && state.nuevo) {
      state.nuevo.conductorId = t.value;
    }
  });

  panelEl.addEventListener("change", (e) => {
    if (e.target && e.target.id === "com-sobre") {
      state.comentarioSobre = e.target.value === "conductor" ? "conductor" : "recorrido";
    } else if (e.target && e.target.id === "nr-conductor" && state.nuevo) {
      state.nuevo.conductorId = e.target.value;
    }
  });

  // ---------- cuenta ----------
  accountBtn.addEventListener("click", () => {
    clearToast();
    abrirPanel();
    state.view = "account";
    state.stopIndex = null;
    state.pendingStop = null;
    state.formError = "";
    state.authMensaje = "";
    state.authClave = "";
    if (!state.usuario) state.authModo = "login";
    quitarGhost();
    renderAll({ focusPanel: true });
  });

  // ---------- eventos de la barra de recorridos ----------
  // Arrastre horizontal con mouse/lápiz; en táctil el scroll nativo hace lo mismo.
  let routeDrag = null;
  let routeDragMovedAt = 0;

  function iniciarArrastreRutas(e) {
    if (e.pointerType === "touch" || routeDrag) return;
    const sc = e.target.closest(".route-scroll");
    if (!sc || sc.scrollWidth <= sc.clientWidth + 1) return;
    routeDrag = { sc, id: e.pointerId, x: e.clientX, left: sc.scrollLeft, movido: false };
    window.addEventListener("pointermove", moverArrastreRutas);
    window.addEventListener("pointerup", soltarArrastreRutas);
    window.addEventListener("pointercancel", soltarArrastreRutas);
  }

  function moverArrastreRutas(e) {
    if (!routeDrag || e.pointerId !== routeDrag.id) return;
    const d = routeDrag;
    const dx = e.clientX - d.x;
    if (!d.movido && Math.abs(dx) < 4) return;
    if (!d.movido) {
      d.movido = true;
      d.sc.classList.add("is-dragging");
    }
    e.preventDefault();
    d.sc.scrollLeft = d.left - dx;
    actualizarDesvanecidoRutas();
  }

  function soltarArrastreRutas(e) {
    if (!routeDrag || e.pointerId !== routeDrag.id) return;
    const d = routeDrag;
    routeDrag = null;
    window.removeEventListener("pointermove", moverArrastreRutas);
    window.removeEventListener("pointerup", soltarArrastreRutas);
    window.removeEventListener("pointercancel", soltarArrastreRutas);
    d.sc.classList.remove("is-dragging");
    if (d.movido) routeDragMovedAt = Date.now();
  }

  routeBarEl.addEventListener("pointerdown", iniciarArrastreRutas);

  routeBarEl.addEventListener("click", (e) => {
    if (Date.now() - routeDragMovedAt < 350) return;
    const routeBtn = e.target.closest("[data-route]");
    if (routeBtn) {
      selectRoute(routeBtn.dataset.route);
      return;
    }
    const newBtn = e.target.closest('[data-action="new"]');
    if (newBtn) startNewRoute();
    if (e.target.closest('[data-action="open-lineas"]')) abrirLineas();
  });

  // ---------- eventos del mapa ----------
  map.on("click", (e) => {
    clearToast();
    if (state.view === "add-stop" && state.selectedId) {
      const r = rutaSel();
      if (!r || state.pendingStop) return;
      const snap = puntoMasCercano(r, e.latlng);
      state.pendingStop = { lat: r5(snap.lat), lng: r5(snap.lng) };
      state.pendingName = "";
      state.formError = "";
      mostrarGhost(snap);
      abrirPanel();
      renderMap();
      renderHint();
      renderPanel({ focus: true });
      return;
    }

    if (state.view === "new" && state.nuevo) {
      if (state.nuevo.creando || state.nuevo.paradas.length >= MAX_PARADAS_NUEVAS) return;
      state.nuevo.paradas.push({ lat: r5(e.latlng.lat), lng: r5(e.latlng.lng) });
      state.nuevo.error = "";
      pedirTrazadoNuevo();
      renderMap();
      renderHint();
      renderPanel();
      return;
    }

    if (state.stopIndex != null && state.view === "route") {
      state.stopIndex = null;
      renderMap();
      renderPanel();
    }
  });

  map.on("mousemove", (e) => {
    if (state.view !== "add-stop" || state.pendingStop) return;
    const r = rutaSel();
    if (!r) return;
    mostrarGhost(puntoMasCercano(r, e.latlng));
  });

  map.getContainer().addEventListener("mouseleave", () => {
    if (state.view === "add-stop" && !state.pendingStop) quitarGhost();
  });

  // ---------- controles del mapa ----------
  $("#zoom-in").addEventListener("click", () => map.zoomIn());
  $("#zoom-out").addEventListener("click", () => map.zoomOut());
  $("#recenter").addEventListener("click", refitActual);

  // ---------- acordeón móvil: arrastre manual 1:1 con proyección de momento ----------
  const sheetProbeMax = document.createElement("div");
  sheetProbeMax.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;width:1px;height:var(--sheet-h);";
  const sheetProbePeek = document.createElement("div");
  sheetProbePeek.style.cssText = "position:fixed;visibility:hidden;pointer-events:none;width:1px;height:var(--sheet-peek-safe);";
  document.body.append(sheetProbeMax, sheetProbePeek);

  let sheetDrag = null;

  function limitesAcordeon() {
    return {
      min: sheetProbePeek.getBoundingClientRect().height || 66,
      max: sheetProbeMax.getBoundingClientRect().height || window.innerHeight * 0.56
    };
  }

  function rubberband(overshoot, dimension, constant = 0.55) {
    return (overshoot * dimension * constant) / (dimension + constant * Math.abs(overshoot));
  }

  // Proyección de momento: hasta dónde llegaría el gesto si siguiera desacelerando solo.
  function proyectarAltura(velocidadPxS, decel = 0.998) {
    return (velocidadPxS / 1000) * decel / (1 - decel);
  }

  function velocidadArrastre(d) {
    const m = d.muestras;
    if (m.length < 2) return 0;
    const a = m[0];
    const b = m[m.length - 1];
    const dt = (b.t - a.t) / 1000;
    if (dt <= 0) return 0;
    return -(b.y - a.y) / dt; // px/s de altura: positivo al arrastrar hacia arriba
  }

  function limpiarListenersArrastre() {
    window.removeEventListener("pointermove", moverArrastreAcordeon);
    window.removeEventListener("pointerup", soltarArrastreAcordeon);
    window.removeEventListener("pointercancel", cancelarArrastreAcordeon);
  }

  function iniciarArrastreAcordeon(e) {
    if (window.innerWidth > 860 || !e.isPrimary || sheetDrag) return;
    if (!e.target.closest(".sheet-toggle")) return;
    const h0 = panelEl.getBoundingClientRect().height;
    sheetDrag = {
      pointerId: e.pointerId,
      startY: e.clientY,
      startH: h0,
      h: h0,
      arrastrando: false,
      muestras: [{ y: e.clientY, t: performance.now() }]
    };
    window.addEventListener("pointermove", moverArrastreAcordeon);
    window.addEventListener("pointerup", soltarArrastreAcordeon);
    window.addEventListener("pointercancel", cancelarArrastreAcordeon);
  }

  function moverArrastreAcordeon(e) {
    if (!sheetDrag || e.pointerId !== sheetDrag.pointerId) return;
    const d = sheetDrag;
    const ahora = performance.now();
    d.muestras.push({ y: e.clientY, t: ahora });
    while (d.muestras.length > 2 && ahora - d.muestras[0].t > 120) d.muestras.shift();

    const dy = e.clientY - d.startY;
    if (!d.arrastrando) {
      if (Math.abs(dy) < 5) return;
      d.arrastrando = true;
      // Altura real en pantalla: si el panel venía animándose, el gesto lo interrumpe sin saltos.
      d.startH = panelEl.getBoundingClientRect().height;
      d.h = d.startH;
      appEl.classList.add("is-dragging");
      panelEl.classList.add("is-dragging");
      appEl.style.setProperty("--sheet-visible", d.h + "px");
    }
    e.preventDefault();

    const lim = limitesAcordeon();
    const rango = Math.max(1, lim.max - lim.min);
    const raw = d.startH - dy;
    let h = raw;
    if (raw > lim.max) h = lim.max + rubberband(raw - lim.max, rango);
    else if (raw < lim.min) h = lim.min - rubberband(lim.min - raw, rango);

    d.h = h;
    appEl.style.setProperty("--sheet-visible", h + "px");
    panelEl.classList.toggle("is-collapsed", h <= lim.min + 10);
  }

  function finalizarArrastre(abrir, hActual) {
    // Se fija el alto actual, se reactiva la transición y recién entonces se suelta al destino.
    appEl.style.setProperty("--sheet-visible", hActual + "px");
    appEl.classList.remove("is-dragging");
    panelEl.classList.remove("is-dragging");
    void panelEl.offsetHeight;

    const cambio = state.panelOpen !== abrir;
    state.panelOpen = abrir;
    syncPanelState();
    appEl.style.removeProperty("--sheet-visible");

    const toggle = panelEl.querySelector(".sheet-toggle");
    if (toggle) toggle.setAttribute("aria-expanded", String(abrir));
    renderHint();
    if (cambio) refitActual();
  }

  function soltarArrastreAcordeon(e) {
    if (!sheetDrag || e.pointerId !== sheetDrag.pointerId) return;
    const d = sheetDrag;
    sheetDrag = null;
    limpiarListenersArrastre();
    if (!d.arrastrando) return; // fue un toque: el click del botón abre o cierra

    const lim = limitesAcordeon();
    // La muestra de soltado descarta gestos que terminaron en pausa (velocidad ~0).
    const ahora = performance.now();
    d.muestras.push({ y: e.clientY, t: ahora });
    while (d.muestras.length > 2 && ahora - d.muestras[0].t > 120) d.muestras.shift();
    const v = velocidadArrastre(d);
    const proyectada = d.h + proyectarAltura(v);
    const abrir = proyectada > (lim.min + lim.max) / 2;
    sheetSwipedAt = Date.now();
    finalizarArrastre(abrir, d.h);
  }

  function cancelarArrastreAcordeon(e) {
    if (!sheetDrag || (e && e.pointerId !== sheetDrag.pointerId)) return;
    const d = sheetDrag;
    sheetDrag = null;
    limpiarListenersArrastre();
    if (!d.arrastrando) return;
    sheetSwipedAt = Date.now();
    finalizarArrastre(state.panelOpen, d.h);
  }

  panelEl.addEventListener("pointerdown", iniciarArrastreAcordeon);

  // ---------- teclado ----------
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;
    clearToast();
    if (state.view === "report" || state.view === "comment" || state.view === "add-stop" || state.view === "new" || state.view === "account" || state.view === "lineas" || state.view === "admin") {
      cancelarFormulario();
    } else if (state.stopIndex != null) {
      state.stopIndex = null;
      renderAll();
    }
  });

  window.addEventListener("resize", () => {
    map.invalidateSize();
    renderHint();
    actualizarDesvanecidoRutas();
  });

  // ---------- inicio ----------
  syncPanelState();
  actualizarBotonCuenta();
  renderAll();
  cargarDatosIniciales();
  cargarConductores();

  // Recién después del primer pintado habilitamos la transición del acordeón.
  requestAnimationFrame(() => requestAnimationFrame(() => panelEl.classList.add("is-animating")));
})();
