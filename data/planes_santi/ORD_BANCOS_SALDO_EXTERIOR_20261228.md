# Orden Operativa: SALDO tras MONTO ($) y clon BANCO EXTERIOR
Fecha: 2026-12-28 15:23
Destino Conciliacion V6: 1tjtZ4xSgml3WhkCZwnL5vomDMOna31svlTBtg3bvyN0 (Movimientos_Bancos A:M)
Guardrails: solo lectura por defecto; .env y _respaldo_pruebas excluidos; confirmacion humana previa.

1. BANCO DE VENEZUELA (BDV-) y BANCO BANESCO (BANESCO-):
   - Duplicar pestana mensual activa como RESPALDO_PRE_SALDO.
   - Ubicar SALDO justo despues de MONTO ($) sin arrastrar columna viva.
   - Alinear indices de columna en Apps Script antes de borrar SALDO anterior.
2. Nuevo libro BANCO EXTERIOR (EXTERIOR-):
   - Clonar desde BDV o BANESCO ya estabilizado.
   - Cambiar prefijo/origen a EXTERIOR- y validar ID_SYNC sin duplicados en Movimientos_Bancos.
