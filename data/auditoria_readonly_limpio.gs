// Solo lectura: auditar Control_y_Conciliacion_Clientes_Proveedores_v6
function preVerificacion_ORD004() {
  const sheetId = '1tjtZ4xSgml3WhkCZwnL5vomDMOna31svlTBtg3bvyN0';
  const ss = SpreadsheetApp.openById(sheetId);
  const file = DriveApp.getFileById(sheetId);
  const report = {
    timestamp: new Date().toISOString(),
    spreadsheetName: ss.getName(),
    lastDriveUpdate: file.getLastUpdated(),
    sheets: [],
    bankSheets: [],
    formulasSample: []
  };

  ss.getSheets().forEach(sh => {
    const name = sh.getName();
    const lr = sh.getLastRow();
    const lc = sh.getLastColumn();
    report.sheets.push({ name, lastRow: lr, lastColumn: lc });
    if (/banco|movimientos|banesco|bdv|exterior/i.test(name)) {
      report.bankSheets.push(name);
    }
    if (lr > 0 && lc > 0 && report.formulasSample.length < 30) {
      const formulas = sh.getRange(1, 1, Math.min(lr, 5), Math.min(lc, 13)).getFormulas();
      formulas.forEach((row, r) => row.forEach((f, c) => {
        if (f && report.formulasSample.length < 30) {
          report.formulasSample.push({ sheet: name, cell: `${r + 1}:${c + 1}`, formula: f });
        }
      }));
    }
  });

  Logger.log(JSON.stringify(report, null, 2));
  return report;
}
