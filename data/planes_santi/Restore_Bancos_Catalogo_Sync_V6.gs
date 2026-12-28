function restaurarValidacionCatalogoEnMeses() {
  const ss = SpreadsheetApp.getActive();
  const hojaCat = ss.getSheetByName('Catalogo') || ss.getSheetByName('CATÁLOGO');
  if (!hojaCat) throw new Error('No se encontro la pestana Catalogo.');

  const ignoradas = ['DIRECTORIO', 'CATALOGO', 'CATÁLOGO', 'RESUMEN', 'CONFIG'];
  const reglaCat = SpreadsheetApp.newDataValidation()
    .requireValueInRange(hojaCat.getRange('A2:A9'), true)
    .setAllowInvalid(false)
    .build();

  ss.getSheets().forEach(hoja => {
    const nombre = hoja.getName().trim().toUpperCase();
    if (ignoradas.includes(nombre)) return;
    const maxFilas = Math.max(hoja.getMaxRows(), 200);
    hoja.getRange(4, 10, maxFilas - 3, 1).setDataValidation(reglaCat); // Columna J
  });
}

function actualizarDefinicionPorCategoria(e) {
  if (!e || !e.range) return;
  const hoja = e.range.getSheet();
  const nombre = hoja.getName().trim().toUpperCase();
  const ignoradas = ['DIRECTORIO', 'CATALOGO', 'CATÁLOGO', 'RESUMEN', 'CONFIG'];
  if (ignoradas.includes(nombre)) return;

  const col = e.range.getColumn();
  const fila = e.range.getRow();
  if (col !== 10 || fila < 4) return;

  const hojaCat = e.source.getSheetByName('Catalogo') || e.source.getSheetByName('CATÁLOGO');
  if (!hojaCat) return;

  const categoriaElegida = String(e.value || '').trim().toUpperCase();
  const celdaDef = hoja.getRange(fila, 11); // Columna K

  if (!categoriaElegida) {
    celdaDef.clearContent();
    celdaDef.clearDataValidations();
    return;
  }

  const tabla = hojaCat.getRange(2, 1, Math.max(hojaCat.getLastRow() - 1, 8), 11).getValues();
  for (let i = 0; i < tabla.length; i++) {
    if (String(tabla[i][0] || '').trim().toUpperCase() === categoriaElegida) {
      const opciones = tabla[i].slice(1).map(v => String(v || '').trim()).filter(Boolean);
      if (opciones.length > 0) {
        const regla = SpreadsheetApp.newDataValidation()
          .requireValueInList(opciones, true)
          .setAllowInvalid(false)
          .build();
        celdaDef.setDataValidation(regla);
        celdaDef.clearContent();
      }
      return;
    }
  }
}
