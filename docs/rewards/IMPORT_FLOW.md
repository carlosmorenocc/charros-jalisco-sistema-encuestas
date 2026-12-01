# Carga inicial del padrón e importación de asistencias

El orden es obligatorio: primero se carga una sola vez el padrón aprobado mediante el endpoint técnico; después, cada historial de accesos se importa desde la interfaz. La interfaz no acepta padrones y el endpoint técnico no sustituye el flujo cotidiano de asistencias.

## Carga inicial controlada del padrón

1. Conserva el archivo fuente y el payload fuera de Git, chats, tickets y documentación. Trabaja únicamente con la versión aprobada y confirma que existe un respaldo recuperable de PostgreSQL.
2. Ejecuta las migraciones antes de cargar datos y verifica que el entorno y la temporada de destino sean los correctos. No habilites este procedimiento en más de un entorno a la vez.
3. Crea un token aleatorio de un solo uso en el gestor de secretos y abre una ventana breve con `REWARDS_ROSTER_IMPORT_ENABLED=true` y `REWARDS_ROSTER_IMPORT_TOKEN` configurado únicamente en el API.
4. Envía el payload por HTTPS a `POST /api/internal/roster-bootstrap?mode=preview` con `Authorization: Bearer <token efímero>`. La previsualización no escribe datos: normaliza las filas, valida campos y llaves únicas, coteja los totales aprobados por segmento y devuelve totales agregados y un SHA-256 estable.
5. Compara esos agregados y el SHA-256 con el control aprobado. No confirmes si hay errores, duplicados, segmentos desconocidos o cualquier diferencia; corrige la fuente fuera del repositorio y vuelve a previsualizar.
6. Sin modificar el payload validado, envíalo al mismo endpoint con `mode=confirm`. La confirmación es transaccional: se guardan titulares, órdenes y programas completos o no se guarda nada. El mismo SHA-256 es idempotente y no crea una segunda carga.
7. Verifica los totales agregados, la distribución por segmento, que no existan enlaces huérfanos y que el padrón pueda consultarse en la interfaz. Conserva como evidencia únicamente fecha, entorno, operador, SHA-256 y agregados; nunca el payload ni datos personales.
8. Inmediatamente después del resultado satisfactorio, configura `REWARDS_ROSTER_IMPORT_ENABLED=false`, retira el token y verifica que el endpoint quede cerrado.

Si la respuesta de confirmación se pierde, reintenta solamente el payload idéntico mientras la ventana siga abierta; la idempotencia por SHA-256 permite comprobar el resultado sin duplicarlo. Después de cargar asistencias, no se debe reemplazar el padrón, truncar tablas ni reabrir el bootstrap para aplicar correcciones: cualquier cambio requiere respaldo, trazabilidad y un procedimiento técnico específico.

Cuando Boleto Móvil confirme una discrepancia puntual después del bootstrap, usa el procedimiento temporal específico descrito en `OPERATIONS.md`: corrección de orden para identidad comercial o corrección de sección para una ubicación desactualizada. Sus valores privados se suministran como secretos efímeros; nunca se codifican en una migración ni en el repositorio.

### Correcciones de sección posteriores al bootstrap

Una sección incorrecta del padrón se corrige sobre el mismo programa mediante `REWARDS_PROGRAM_SECTION_CORRECTION`. No se reabre `roster-bootstrap`, no se elimina la fila y no se vuelven a procesar importaciones ya confirmadas. El `program_id` permanece estable, de modo que asistencias, hitos y entregas conservan su historial.

Antes de ejecutar el procedimiento se valida el conjunto completo contra la fuente autoritativa y se simula la ubicación final. Cada programa debe coincidir también con el segmento declarado y con su relación a la orden de la misma temporada. No debe existir otra butaca activa y elegible en la misma ubicación física normalizada, una fila de cualquier estado que choque con la llave única normalizada de destino ni un alias activo que resuelva la nueva llave hacia otro programa. La comprobación física incluye programas de otras órdenes porque la restricción SQL del programa incorpora el número de orden y, por sí sola, no evita esa colisión.

La transacción modifica únicamente la sección y el bloqueo manual del programa. No cambia zona, asiento, orden, titular ni segmento, y no crea un alias para el valor erróneo. Tras la ejecución, verifica que los mismos UUID y claves permanentes conservan los mismos conteos de asistencia, entrega y aliases, que ya no queda ninguna sección anterior en el lote y que una futura previsualización concilia las ubicaciones correctas mediante coincidencia exacta.

## Historiales de asistencia por interfaz

Para cada partido, el administrador sigue este flujo en `Importar`:

1. Descarga de Boleto Móvil el reporte detallado del partido y lo mantiene fuera del repositorio.
2. Selecciona explícitamente el partido y marca el corte como `Parcial` o `Cerrado`. Usa `Cerrado` solo cuando el reporte sea definitivo.
3. Selecciona el XLSX y pulsa `Previsualizar`. Todavía no se escribe información.
4. Comprueba que la fecha corresponde al partido, que las cifras conciliadas son las esperadas y que toda fila excluida o duplicada tiene una explicación. Si hay filas `Por revisar`, no confirmes hasta resolverlas.
5. Confirma la importación. El API vuelve a validar el archivo, guarda su SHA-256 y las nuevas asistencias en una sola transacción.
6. Registra solo el SHA-256 y el resumen agregado, y verifica el resultado en Resumen y en una muestra de perfiles sin copiar datos personales a la evidencia operativa.

El API concilia cada acceso contra una sola butaca activa. Primero busca orden + zona + sección + asiento; después admite una equivalencia única de nombre de zona y, como último recurso, una coincidencia única de orden + asiento compatible con el segmento. Los cambios históricos de orden o butaca solo se aceptan mediante `rewards_program_aliases`: nunca se infieren por nombre, correo o teléfono.

Se aceptan filas `Abono` de los productos aprobados y también `Cortesía abono` cuando esa fila concilia con una butaca activa ordinaria del padrón; esto conserva los abonos 2x1. Se excluyen boletos de ocasión, cortesías ordinarias, suites, compromisos, patrocinadores y colaboradores. Una fila con patrocinador informado se excluye incluso si su tipo o evento parece elegible.

Las únicas excepciones al descarte por producto de compromiso son los programas marcados explícitamente con `authorized_giveaway_courtesy` o `authorized_promotional_courtesy`. El bypass se evalúa después de obtener una coincidencia exacta por orden + zona + sección + asiento y exige, al mismo tiempo, tipo `Cortesía abono`, el producto de compromiso autorizado, patrocinador vacío, parámetro sin patrocinio o colaborador y una ubicación que no sea suite. Si la coincidencia provino de alias, equivalencia de zona, orden + asiento u otra estrategia de respaldo, la fila permanece excluida. La excepción tampoco autoriza a otros programas de la misma orden o titular y no modifica la exclusión general de compromisos, patrocinadores o suites.

Los escaneos repetidos se agrupan por programa + partido, no por dispositivo ni ronda, y se conserva la hora de ingreso más temprana. Un mismo archivo no puede confirmarse dos veces y la restricción programa + partido impide sumar dos veces una butaca entre cortes. La confirmación se bloquea si queda al menos una fila `Por revisar`. Un corte parcial posterior debe provenir de una nueva exportación; un corte cerrado no vuelve a estado parcial.

No se deben contar suites, compromisos, patrocinios, colaborador ni modalidades excluidas del padrón aprobado. Solo un administrador puede realizar ambas cargas y nunca se deben reutilizar credenciales, tablas o archivos del CRM.

## Modo excepcional de doble cartelera

El 29 de noviembre de 2026 se celebraron en el mismo día el juego 17 reprogramado y el juego 19. Para ese caso el administrador selecciona `Doble cartelera`, asigna cada XLSX a su juego y usa el corte de las `16:40`. La previsualización procesa ambos archivos con el mismo padrón, exclusiones, aliases y excepciones cerradas del flujo habitual, pero no escribe datos.

La conciliación opera exclusivamente por `program_id` de la butaca; nunca por nombre, correo, teléfono o código de barras. Se aplican estas reglas:

- toda butaca incluida en el reporte del primer partido recibe asistencia en ambos juegos;
- una butaca que aparece solo en el segundo reporte y cuyo primer escaneo es anterior a las 16:40 recibe asistencia en ambos juegos;
- una butaca que aparece solo en el segundo reporte a las 16:40 o después recibe asistencia únicamente en el segundo;
- una butaca presente en ambos archivos nunca recibe una tercera asistencia;
- cada reporte conserva su deduplicación interna y su escaneo más temprano por programa.

El primer reporte puede contener fechas distintas por la contingencia de boletos reprogramados, pero debe incluir accesos de la fecha real de la doble cartelera. La interfaz muestra esas fechas como advertencia. El segundo reporte debe corresponder íntegramente al 29 de noviembre. Cualquier fila `Por revisar` en cualquiera de los dos archivos bloquea la confirmación.

La confirmación vuelve a inspeccionar ambos XLSX y guarda las dos importaciones, las asistencias de ambos juegos y el lote coordinador en una sola transacción. La huella del lote incorpora los dos SHA-256, ambos juegos y la hora de corte; un reintento idéntico devuelve el resultado ya confirmado. Las visitas inferidas quedan marcadas individualmente en PostgreSQL con su lote, archivo fuente y regla. Si después aparece evidencia directa, se conserva la hora conciliada más temprana y la procedencia se promueve a escaneo confirmado.

## Alta excepcional y reconstrucción histórica

Cuando la Dirección autorice una cortesía específica de giveaway o promoción institucional, el programa se incorpora mediante el prearranque de un solo uso descrito en `OPERATIONS.md`; no se reabre ni reemplaza el padrón. La reconstrucción histórica solo acepta asistencias respaldadas por una importación ya confirmada y por la pareja exacta de SHA-256 del archivo + fecha del partido. El procedimiento no infiere asistencias por nombre, correo o teléfono y la restricción programa + partido conserva la idempotencia.
