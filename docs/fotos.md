# Fotos de progreso

- Tabla `progress_photos` (fecha y ángulo: `front`, `side` = perfil izquierdo, `side_right` = perfil derecho, `back`) y bucket privado `progress-photos`, archivo en `<user_id>/<id>`.
- Solo las ve su dueño. No hay lectura para coaches ni amigos, y los tokens OAuth (Claude) no ven ni la tabla ni los archivos.
- Subir: primero la fila y después el archivo (la política de Storage pide que la fila exista). Si el archivo falla, se borra la fila.
- Borrar: primero el archivo y después la fila. `delete-account` vacía la carpeta antes de borrar la cuenta.
- De la galería se eligen hasta 10 juntas; con más de una, la app pregunta el ángulo de cada una antes de guardarlas. Si una falla, quedan en pantalla las que faltan.
- La app sube un JPEG recomprimido, sin EXIF: no lleva la ubicación. Se muestran con enlaces firmados que vencen en una hora.
- Recordatorio (solo Android, apagado por defecto): a las 4 semanas de la última foto y después cada 2, a las 10. Se programan 3 en el teléfono y se rehacen al abrir la app o cambiar las fotos (`packages/domain/src/photoReminder.ts`, `apps/mobile/src/fotosAviso.ts`).
  - Compara el promedio de la semana de la foto con el de la última semana medida. Dice solo cambios de 0,5 kg, 0,5 puntos de grasa o 0,3 kg de músculo para arriba, y que vayan para el lado de la meta. Las mediciones estimadas no cuentan.
  - Si la última medición tiene más de 14 días, va sin cifras. Al cerrar sesión se cancelan.
- Límites: 300 fotos por cuenta, 10 MB por archivo.
- `export_my_data` incluye las filas, no las imágenes.
- No pasan por la cola sin conexión: si no hay red, la app lo dice y no guarda nada.
