const CIERRE_BANCOS_IDS = {
  CONCILIACION_V6: "1tjtZ4xSgml3WhkCZwnL5vomDMOna31svlTBtg3bvyN0",
  CIERRE_GENERAL:  "1m0EJ8Jslj26TnB5Ot3Reh4apNFeXGZVLK1STv5KIzGk",
  PRODUCCION_V66:  "1lAkJm3r8dcx6GrtgY1UW_fDK4O0k91ocEWKfFxG8luA" // Pega aquí el ID de Drive de V66 (el libro que tiene el botón de snapshot)
};

function normalizarNombreHoja_(nombre) {
  return String(nombre || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

function buscarHojaFlexible_(ss, candidatos, permitirFallbackCostos) {
  const sheets = ss.getSheets();
  const normCandidatos = candidatos.map(normalizarNombreHoja_);

  for (let i = 0; i < normCandidatos.length; i++) {
    const exacto = sheets.find(sh => normalizarNombreHoja_(sh.getName()) === normCandidatos[i]);
    if (exacto) return exacto;
  }

  for (let i = 0; i < normCandidatos.length; i++) {
    const parcial = sheets.find(sh => normalizarNombreHoja_(sh.getName()).includes(normCandidatos[i]));
    if (parcial) return parcial;
  }

  if (permitirFallbackCostos) {
    const porPalabra = sheets.find(sh => {
      const n = normalizarNombreHoja_(sh.getName());
      return (n.includes("costo") && n.includes("produccion")) || n.includes("cierre costos");
    });
    return porPalabra || null;
  }
  return null;
}

function parseMontoSeguro_(val) {
  if (typeof val === "number") return isNaN(val) ? 0 : val;
  if (val === null || val === undefined || val === "") return 0;
  let s = String(val).trim().replace(/[^0-9,.\-]/g, "");
  if (!s) return 0;
  if (s.includes(",") && s.includes(".")) {
    if (s.lastIndexOf(",") > s.lastIndexOf(".")) {
      s = s.replace(/\./g, "").replace(",", ".");
    } else {
      s = s.replace(/,/g, "");
    }
  } else if (s.includes(",")) {
    s = s.replace(",", ".");
  }
  const n = Number(s);
  return isNaN(n) ? 0 : n;
}

function clasificarBanco_(texto) {
  const b = String(texto || "").trim().toUpperCase();
  if (!b) return "SIN_BANCO";
  if (b.includes("BANESCO")) return "BANESCO";
  if (b.includes("BDV") || b.includes("VENEZUELA")) return "BDV";
  if (b.includes("EXTERIOR")) return "BANCO EXTERIOR";
  return b;
}

function auditarMovimientosBancos_v6() {
  const ss = SpreadsheetApp.openById(CIERRE_BANCOS_IDS.CONCILIACION_V6);
  const sh = ss.getSheetByName("Movimientos_Bancos");
  if (!sh) throw new Error("No existe Movimientos_Bancos");

  const lastRow = sh.getLastRow();
  if (lastRow < 2) return;

  const data = sh.getRange(2, 1, lastRow - 1, 13).getValues(); // A:M
  const vistos = new Map();
  const porBanco = {};
  const problemas = [];

  data.forEach((row, idx) => {
    const fila = idx + 2;
    const bancoRaw = String(row[0] || "").trim(); // A
    const entidad = String(row[2] || "").trim();  // C
    const monto = parseMontoSeguro_(row[9]);      // J
    const idSync = String(row[12] || "").trim();  // M

    if (!bancoRaw && !entidad && !idSync) return;

    const k = bancoRaw || "SIN_BANCO";
    if (!porBanco[k]) {
      porBanco[k] = { filas: 0, suma: 0, sinId: 0 };
    }
    porBanco[k].filas++;
    porBanco[k].suma += monto;

    if (!idSync) {
      porBanco[k].sinId++;
      problemas.push(`Fila ${fila}: falta ID_SYNC (${k})`);
    } else if (vistos.has(idSync)) {
      problemas.push(`Fila ${fila}: ID_SYNC duplicado "${idSync}" (igual a fila ${vistos.get(idSync)})`);
    } else {
      vistos.set(idSync, fila);
    }
  });

  Logger.log("Resumen por banco (columna A): " + JSON.stringify(porBanco));
  Logger.log("Problemas detectados (" + problemas.length + "): " + problemas.slice(0, 30).join(" | "));
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert(
      "Auditoría Movimientos_Bancos",
      `Filas con ID_SYNC duplicado/faltante: ${problemas.length}\nRevisa Registros (Logs) para el detalle por banco.`,
      ui.ButtonSet.OK
    );
  } catch (e) {
    // Sin contexto UI
  }
}

function sincronizarBancosEnCierreGeneral() {
  const src = SpreadsheetApp.openById(CIERRE_BANCOS_IDS.CONCILIACION_V6).getSheetByName("Movimientos_Bancos");
  if (!src) throw new Error("No existe Movimientos_Bancos en v6");

  const dstSs = SpreadsheetApp.openById(CIERRE_BANCOS_IDS.CIERRE_GENERAL);
  let syncSh = dstSs.getSheetByName("SYNC_BANCOS_RAW");
  if (!syncSh) {
    syncSh = dstSs.insertSheet("SYNC_BANCOS_RAW");
  }
  syncSh.hideSheet();

  const lastRow = src.getLastRow();
  const values = lastRow >= 1 ? src.getRange(1, 1, lastRow, 13).getValues() : [];
  syncSh.getRange(1, 1, Math.max(syncSh.getMaxRows(), 1), 13).clearContent();
  if (values.length) {
    syncSh.getRange(1, 1, values.length, 13).setValues(values);
  }

  const totales = {
    "BANESCO": { filas: 0, total: 0 },
    "BDV": { filas: 0, total: 0 },
    "BANCO EXTERIOR": { filas: 0, total: 0 }
  };
  const nombresEnColA = new Set();

  for (let r = 1; r < values.length; r++) {
    const rawBanco = String(values[r][0] || "").trim();
    if (!rawBanco) continue;
    nombresEnColA.add(rawBanco);

    const clave = clasificarBanco_(rawBanco);
    const monto = parseMontoSeguro_(values[r][9]); // J
    if (totales[clave]) {
      totales[clave].filas++;
      totales[clave].total += monto;
    }
  }

  const rowsOut = ["BANESCO", "BDV", "BANCO EXTERIOR"].map(b => [b, totales[b].total, totales[b].filas]);
  syncSh.getRange("O1:Q1").setValues([["BANCO", "TOTAL_MONTO_USD", "FILAS"]]);
  syncSh.getRange(2, 15, rowsOut.length, 3).setValues(rowsOut);
  syncSh.getRange("O6:P6").setValues([["ULTIMA_SYNC", new Date()]]);

  const resumen =
    `Filas copiadas a SYNC_BANCOS_RAW: ${values.length}\n` +
    rowsOut.map(s => `${s[0]}: ${s[1].toFixed(2)} (${s[2]} filas)`).join("\n") +
    `\nNombres en col A: ${Array.from(nombresEnColA).join(", ")}`;

  Logger.log("Sync Bancos Completado\n" + resumen);
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert("Sync Bancos Completado", resumen, ui.ButtonSet.OK);
  } catch (e) {
    // Sin contexto UI
  }
}

function sincronizarCxCCxPEnCierreGeneral() {
  const srcSs = SpreadsheetApp.openById(CIERRE_BANCOS_IDS.CONCILIACION_V6);
  const dstSs = SpreadsheetApp.openById(CIERRE_BANCOS_IDS.CIERRE_GENERAL);

  const nombresCandidatos = [
    "Resumen_Clientes_Proveedores",
    "Clientes_Proveedores",
    "Resumen_CxC_CxP",
    "CxC_CxP",
    "Calc_BI"
  ];

  const srcSheet = buscarHojaFlexible_(srcSs, nombresCandidatos, false);

  if (!srcSheet) {
    const disponibles = srcSs.getSheets().map(s => s.getName()).join(", ");
    throw new Error(`No se encontró pestaña resumen de CxC/CxP en v6. Pestañas: ${disponibles}`);
  }

  let syncSh = dstSs.getSheetByName("SYNC_CXC_CXP_RAW");
  if (!syncSh) {
    syncSh = dstSs.insertSheet("SYNC_CXC_CXP_RAW");
  }
  syncSh.hideSheet();

  const lastRow = srcSheet.getLastRow();
  const lastCol = Math.min(srcSheet.getLastColumn(), 13);
  const values = (lastRow >= 1 && lastCol >= 1)
    ? srcSheet.getRange(1, 1, lastRow, lastCol).getValues()
    : [];

  syncSh.getRange(1, 1, Math.max(syncSh.getMaxRows(), 1), 13).clearContent();
  if (values.length) {
    syncSh.getRange(1, 1, values.length, values[0].length).setValues(values);
  }

  syncSh.getRange("O1:P3").setValues([
    ["FUENTE_ORIGEN", srcSheet.getName()],
    ["FILAS_COPIADAS", values.length],
    ["ULTIMA_SYNC", new Date()]
  ]);

  const msg = `Origen: ${srcSheet.getName()}\nFilas copiadas a SYNC_CXC_CXP_RAW: ${values.length}`;
  Logger.log(msg);
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert("Sync CxC y CxP Completado", msg, ui.ButtonSet.OK);
  } catch (e) {
    // Sin contexto UI
  }
}

function sincronizarCostosProduccionEnCierreGeneral() {
  const dstSs = SpreadsheetApp.openById(CIERRE_BANCOS_IDS.CIERRE_GENERAL);
  const candidatos = [
    "CIERRE DE MES COSTOS DE PRODUCCION",
    "Cierre de Mes Costos y Producción",
    "Cierre_Costos_Mensual",
    "Costos y Producción"
  ];

  let srcSheet = null;
  let origenNombre = "";
  const listasRevisadas = [];

  if (CIERRE_BANCOS_IDS.PRODUCCION_V66) {
    const prodSs = SpreadsheetApp.openById(CIERRE_BANCOS_IDS.PRODUCCION_V66);
    srcSheet = buscarHojaFlexible_(prodSs, candidatos, true);
    if (srcSheet) {
      origenNombre = `V66:${srcSheet.getName()}`;
    } else {
      listasRevisadas.push(`V66=[${prodSs.getSheets().map(s => s.getName()).join(", ")}]`);
    }
  }

  if (!srcSheet) {
    srcSheet = buscarHojaFlexible_(dstSs, candidatos, false);
    if (srcSheet) {
      origenNombre = `CIERRE:${srcSheet.getName()}`;
    } else {
      listasRevisadas.push(`CIERRE=[${dstSs.getSheets().map(s => s.getName()).join(", ")}]`);
    }
  }

  if (!srcSheet) {
    throw new Error(
      "Snapshot de V66 aún no disparado o PRODUCCION_V66 vacío. " +
      listasRevisadas.join(" | ")
    );
  }

  let syncSh = dstSs.getSheetByName("SYNC_COSTOS_PROD_RAW");
  if (!syncSh) {
    syncSh = dstSs.insertSheet("SYNC_COSTOS_PROD_RAW");
  }
  syncSh.hideSheet();

  const lastRow = srcSheet.getLastRow();
  const lastCol = Math.min(srcSheet.getLastColumn(), 16);
  const values = (lastRow >= 1 && lastCol >= 1)
    ? srcSheet.getRange(1, 1, lastRow, lastCol).getValues()
    : [];

  syncSh.getRange(1, 1, Math.max(syncSh.getMaxRows(), 1), 16).clearContent();
  if (values.length) {
    syncSh.getRange(1, 1, values.length, values[0].length).setValues(values);
  }

  syncSh.getRange("R1:S3").setValues([
    ["FUENTE_ORIGEN", origenNombre],
    ["FILAS_COPIADAS", values.length],
    ["ULTIMA_SYNC", new Date()]
  ]);

  const msg = `Origen: ${origenNombre}\nFilas copiadas a SYNC_COSTOS_PROD_RAW: ${values.length}`;
  Logger.log(msg);
  try {
    const ui = SpreadsheetApp.getUi();
    ui.alert("Sync Costos y Producción Completado", msg, ui.ButtonSet.OK);
  } catch (e) {
    // Sin contexto UI
  }
}