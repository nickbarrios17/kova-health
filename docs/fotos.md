# Fotos de progreso

- Tabla `progress_photos` (fecha y ángulo: `front`, `side` = perfil izquierdo, `side_right` = perfil derecho, `back`) y bucket privado `progress-photos`, archivo en `<user_id>/<id>`.
- Solo las ve su dueño. No hay lectura para coaches ni amigos, y los tokens OAuth (Claude) no ven ni la tabla ni los archivos.
- Subir: primero la fila y después el archivo (la política de Storage pide que la fila exista). Si el archivo falla, se borra la fila.
- Borrar: primero el archivo y después la fila. `delete-account` vacía la carpeta antes de borrar la cuenta.
- De la galería se eligen hasta 10 juntas; con más de una, la app pregunta el ángulo de cada una antes de guardarlas. Si una falla, quedan en pantalla las que faltan.
- La app sube un JPEG recomprimido, sin EXIF: no lleva la ubicación. Se muestran con enlaces firmados que vencen en una hora.
- Límites: 300 fotos por cuenta, 10 MB por archivo.
- `export_my_data` incluye las filas, no las imágenes.
- No pasan por la cola sin conexión: si no hay red, la app lo dice y no guarda nada.
