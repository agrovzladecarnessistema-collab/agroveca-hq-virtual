# Bitácora Maestra — Cierre de Mes General AGROVECA (Diciembre 2026)

- **Última actualización:** 2026-12-30
- **Estado general:** ABIERTO (pendiente validación de 2 filas en `SYNC_COSTOS_PROD_RAW`, fórmulas en `Tablero_Resumen` y cuadre final en `0.00`)
- **Identidad visual:** Agroveca (vinotinto y negro, tipografía centrada/negrita; histórico Gahuma preservado en pestañas de registro)
- **Guardia de libros core:** `Control_y_Conciliacion_Clientes_Proveedores_v6`, `Banesco`, `BDV` y `Banco Exterior` sin modificaciones directas.

## IDs Oficiales
- **Conciliación v6:** `1tjtZ4xSgml3WhkCZwnL5vomDMOna31svlTBtg3bvyN0`
- **Cierre General:** `1m0EJ8Jslj26TnB5Ot3Reh4apNFeXGZVLK1STv5KIzGk`
- **Chuleta Ahumado V66:** `1lAkJm3r8dcx6GrtgY1UW_fDK4O0k91ocEWKfFxG8luA`
- **Base HQ Virtual:** `https://agroveca-hq-virtual.netlify.app/`

## Estado por Frente
1. **Bancos y Conciliación (`SYNC_BANCOS_RAW`):** 1,017 filas copiadas desde `Movimientos_Bancos` (`A:M`). Totales auditados: `BANESCO` `28.48`, `BDV` `1108.75`, `BANCO EXTERIOR` `12.18`.
2. **Nómina AGROVECA:** Semana del 25 al 31 de diciembre 2026 cerrada y cancelada (`cerrarSemanaActiva()`). Cruzar lote `PROV_20261230 (2).txt` con `BDV` para evitar doble descuento.
3. **CxC y CxP (`SYNC_CXC_CXP_RAW`):** 38 filas copiadas desde `Calc_BI` de `v6`.
4. **Costos y Producción (`SYNC_COSTOS_PROD_RAW`):** Sincronizado desde `V66:Cierre_Costos_Mensual` (2 filas copiadas). Se descartó `Operaciones e Inventario` como pestaña separada.

## Siguiente Paso al Cambiar de Equipo
1. Hacer `git pull origin main` en `C:\agroveca-hq-virtual`.
2. Verificar las 2 filas de `SYNC_COSTOS_PROD_RAW` antes de armar las fórmulas finales en `Tablero_Resumen`.
3. Confirmar diferencia `0.00` y congelar diciembre 2026.
- **Diagn�stico 2027-01-01:** index.html solo lee estado_conexion.json; falta enlazar estado_cierre_dic_2026.json y archivar borradores auditoria_*.
