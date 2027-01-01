const CIERRE_BANCOS_IDS = {
  CONCILIACION_V6: "1tjtZ4xSgml3WhkCZwnL5vomDMOna31svlTBtg3bvyN0",
  CIERRE_GENERAL:  "1m0EJ8Jslj26TnB5Ot3Reh4apNFeXGZVLK1STv5KIzGk",
  PRODUCCION_V66:  "1lAkJm3r8dcx6GrtgY1UW_fDK4O0k91ocEWKfFxG8luA" // Pega aquÃ­ el ID de Drive de V66 (el libro que tiene el botÃ³n de snapshot)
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
      "AuditorÃ­a Movimientos_Bancos",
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
    throw new Error(`No se encontrÃ³ pestaÃ±a resumen de CxC/CxP en v6. PestaÃ±as: ${disponibles}`);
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
    "Cierre de Mes Costos y ProducciÃ³n",
    "Cierre_Costos_Mensual",
    "Costos y ProducciÃ³n"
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
      "Snapshot de V66 aÃºn no disparado o PRODUCCION_V66 vacÃ­o. " +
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
    ui.alert("Sync Costos y ProducciÃ³n Completado", msg, ui.ButtonSet.OK);
  } catch (e) {
    // Sin contexto UI
  }
}
// === CAPAS DE APORTE CONTINUO Y SNAPSHOT (SOLO LECTURA EN V66) ===
const AGROVECA_CONFIG = {
  HOJAS_STAGING: { COSTOS: 'SYNC_COSTOS_PROD_RAW', BANCOS: 'SYNC_BANCOS_RAW', CXC_CXP: 'SYNC_CXC_CXP_RAW' },
  HOJA_SNAPSHOT: 'HIST_CIERRE_SNAPSHOT',
  HOJA_LOG: 'LOG_SYNC',
  LOCK_TIMEOUT_MS: 25000
};

function conLockSeguro_(fn) {
  const lock = LockService.getScriptLock();
  if (!lock.tryLock(AGROVECA_CONFIG.LOCK_TIMEOUT_MS)) throw new Error('Lock ocupado.');
  try { return fn(); } finally { lock.releaseLock(); }
}

function construirHashCorte_(periodo, origen, filas) {
  const digest = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, JSON.stringify({ periodo, origen, filas }), Utilities.Charset.UTF_8);
  return digest.map(b => ('0' + (b & 0xff).toString(16)).slice(-2)).join('').slice(0, 16);
}

function registrarLogSync_(ss, capa, evento, detalle) {
  let hoja = ss.getSheetByName(AGROVECA_CONFIG.HOJA_LOG);
  if (!hoja) { hoja = ss.insertSheet(AGROVECA_CONFIG.HOJA_LOG); hoja.appendRow(['Timestamp', 'Capa', 'Evento', 'Detalle', 'Usuario']); }
  hoja.appendRow([new Date(), capa, evento, detalle, Session.getActiveUser().getEmail() || 'sistema']);
}

function runAporteContinuo() {
  return conLockSeguro_(() => {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const res = typeof sincronizarCostosProduccionEnCierreGeneral === 'function' ? sincronizarCostosProduccionEnCierreGeneral() : {};
    registrarLogSync_(ss, 'CAPA_2_STAGING', 'APORTE_CONTINUO', JSON.stringify(res || {}));
    return res;
  });
}

function guardarSnapshotDesdeStaging_(periodo, origen, nombreHojaStaging, opts) {
  const options = opts || {};
  return conLockSeguro_(() => {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const src = ss.getSheetByName(nombreHojaStaging);
    if (!src) throw new Error('No existe la pestana staging: ' + nombreHojaStaging);
    const lastRow = src.getLastRow(), lastCol = src.getLastColumn();
    if (lastRow < 2) throw new Error('Staging sin datos en ' + nombreHojaStaging);
    const valores = src.getRange(2, 1, lastRow - 1, lastCol).getDisplayValues();
    const hash = construirHashCorte_(periodo, origen, valores);
    let hist = ss.getSheetByName(AGROVECA_CONFIG.HOJA_SNAPSHOT);
    if (!hist) {
      hist = ss.insertSheet(AGROVECA_CONFIG.HOJA_SNAPSHOT);
      hist.appendRow(['Timestamp_Corte', 'Periodo', 'Origen', 'Version', 'Hash_Corte', 'Filas', 'Motivo', 'Payload_JSON']);
    }
    const data = hist.getDataRange().getValues();
    let maxV = 0;
    for (let i = 1; i < data.length; i++) {
      if (String(data[i][1] || '') === periodo && String(data[i][2] || '') === origen) {
        if (String(data[i][4] || '') === hash && !options.permitirVersion) {
          registrarLogSync_(ss, 'CAPA_3_SNAPSHOT', 'OMITIDO_DUPLICADO', `${periodo}|${origen}|${hash}`);
          return { status: 'DUPLICADO_OMITIDO', periodo, origen, hash };
        }
        maxV = Math.max(maxV, Number(data[i][3] || 0));
      }
    }
    if (maxV > 0 && !options.permitirVersion) throw new Error(`Ya existe cierre ${periodo} (${origen}).`);
    const v = maxV + 1;
    hist.appendRow([new Date(), periodo, origen, v, hash, valores.length, options.motivo || (v === 1 ? 'Cierre inicial' : 'Re-cierre'), JSON.stringify(valores)]);
    registrarLogSync_(ss, 'CAPA_3_SNAPSHOT', 'GUARDADO_OK', `${periodo}|${origen}|v${v}|filas=${valores.length}`);
    return { status: 'OK', periodo, origen, version: v, hash, filas: valores.length };
  });
}

function runCierreMensualConSnapshot(periodo, opts) {
  const options = opts || {};
  const per = periodo || Utilities.formatDate(new Date(), Session.getScriptTimeZone(), 'yyyy-MM');
  runAporteContinuo();

  const snapshotOpts = {
    permitirVersion: Boolean(options.permitirVersion),
    motivo: options.motivo || ''
  };

  return conLockSeguro_(() => {
    const ss = SpreadsheetApp.getActiveSpreadsheet();
    const resultados = {
      periodo: per,
      costos: guardarSnapshotDesdeStaging_(per, 'V66_COSTOS', AGROVECA_CONFIG.HOJAS_STAGING.COSTOS, snapshotOpts),
      bancos: guardarSnapshotDesdeStaging_(per, 'BANCOS', AGROVECA_CONFIG.HOJAS_STAGING.BANCOS, snapshotOpts),
      cxc_cxp: guardarSnapshotDesdeStaging_(per, 'CXC_CXP', AGROVECA_CONFIG.HOJAS_STAGING.CXC_CXP, snapshotOpts)
    };
    registrarLogSync_(
      ss,
      'CAPA_4_CIERRE',
      'CIERRE_MENSUAL_COMPLETO',
      `${per}|costos=${resultados.costos.status}|bancos=${resultados.bancos.status}|cxc=${resultados.cxc_cxp.status}`
    );
    return resultados;
  });
}

