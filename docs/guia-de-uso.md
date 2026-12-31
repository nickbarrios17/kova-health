# Kova Health: guía de uso

Kova Health reúne en un solo lugar tu **entrenamiento**, tu **comida**, tus **hábitos** y tus **datos de salud**, sincronizados entre la web, el teléfono y el reloj.

| Dónde | Para qué |
| --- | --- |
| **Web** (navegador) | Analizar: la semana en números, tendencias de 28 días, historial de entrenos, el Coach |
| **Teléfono** (Android) | Actuar en el día: empezar un entreno, registrar comida, hábitos, peso y ánimo, conectar Health Connect |
| **Reloj** (Wear OS) | Entrenar con un toque por serie, descanso con temporizador, ánimo rápido |

Todo lo que registras en un dispositivo aparece en los demás. Si no hay conexión, se guarda en el dispositivo y se envía solo cuando vuelve la red.

---

## 1. Instalación

### Web
- **En local** (este PC): `npm run dev:web` y abre http://localhost:3000 (detalles en `docs/setup.md`).
- **En internet:** https://kova-health.vercel.app. Funciona en cualquier navegador, también en el del teléfono. Se publica sola con cada cambio que se sube a GitHub.

### Teléfono (Android 8 o superior)
1. Pasa `dist/Kova-Health-movil-0.1.0.apk` al teléfono (cable, Drive, correo…).
2. Ábrelo y permite **instalar apps de origen desconocido** para la app con la que lo abriste.
3. Pulsa **Instalar** (si Play Protect avisa, «Instalar de todos modos») y abre **Kova Health**.

**Actualizaciones:** la mayoría de las mejoras llegan solas: Kova Health las descarga al abrirse y las usa la próxima vez que la abrís. Cuando hace falta una versión nueva completa, aparece **«Hay una versión nueva de Kova Health»**: tocá **Actualizar**, esperá la descarga y tocá **Instalar** en la pantalla de Android (la primera vez, Android te pide permitir que Kova Health instale apps). Tus datos no se pierden. También podés revisar a mano en **Progreso → Versión de la app → Buscar actualizaciones**.

### Reloj (Wear OS 3 o superior)
Los relojes se instalan desde este PC por Wi-Fi. Resumen (paso a paso completo en `docs/android.md` §2):
1. En el reloj: **Ajustes → Sistema → Información** → toca «Número de compilación» 7 veces.
2. **Opciones de desarrollador** → activa **Depuración ADB** y **Depuración por Wi-Fi**.
3. **Emparejar dispositivo nuevo** → anota la IP:puerto y el código.
4. En el PC, empareja con el código, conéctate e instala:

```bash
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" pair IP:PUERTO_EMPAREJAMIENTO
```

```bash
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" connect IP:PUERTO_CONEXION
```

```bash
& "$env:LOCALAPPDATA\Android\Sdk\platform-tools\adb.exe" install -r "C:\Users\nicol\Desktop\Proyectos personales\VIDA HEALT\dist\Kova-Health-reloj-wearos-0.1.0.apk"
```

5. Abre **Kova Health** en el reloj e inicia sesión con la misma cuenta.

---

## 2. Cuentas

### Crear una cuenta
1. En la web o en el teléfono: **Crear una cuenta** → correo y contraseña (mínimo 8 caracteres, con letras y números).
2. Te llega un **correo de confirmación** de Supabase. Ábrelo y pulsa el enlace.
3. Vuelve a Kova Health e **inicia sesión**. Si intentas entrar sin confirmar, Kova Health te lo dirá («Confirma tu correo…»).

Una misma cuenta sirve para la web, el teléfono y el reloj.

### Configuración inicial (obligatoria)
La primera vez que entrás, en la web o en el teléfono, Kova Health te pide tres pasos antes de mostrar la app:
1. **Bienvenida:** tu nombre y si preferís kilos o libras.
2. **Tus datos:** año de nacimiento, altura, peso actual, sexo, nivel de actividad y objetivo: bajar de peso, mantener, subir de peso o **recomposición corporal** (perder grasa y ganar músculo a la vez). Para bajar o subir elegís un ritmo: **liviano, moderado o agresivo**. La recomposición no tiene ritmo: usa calorías un 5 % por debajo de mantenimiento y más proteína (2,2 g por kg de referencia). Funciona sobre todo si empezás a entrenar, volvés después de un parón o tenés grasa para perder; en ese caso el peso puede quedarse igual aunque avances, así que conviene seguir el % de grasa, la cintura y la fuerza.
3. **Tu meta diaria:** Kova Health calcula las calorías y los macros (proteína, carbohidratos y grasa). Podés guardarla tal cual o tocar **Editar a mano** y poner tus propios números.

En el paso 2 también podés completar tu **composición corporal (opcional)**: el % de grasa (si tu reloj lo mide, aparece solo) o, con un centímetro, cuello y cintura a la altura del ombligo (y cadera, en mujeres). Con eso Kova Health usa una fórmula basada en tu masa magra, que es más precisa.

**Tu meta cambia cada día:** la que ves en el paso 3 es la de un día típico. En **Comida** y **Hoy**, la meta de hoy parte de tu gasto en reposo y suma lo que te moviste (pasos y entrenamientos registrados), así que un día tranquilo te da menos margen y uno activo, más. Debajo del total de Comida se explica cómo se calculó. Si ese día el reloj no mandó datos, se usa tu promedio de la semana. Si pusiste tu meta a mano, queda fija.

La meta es una **estimación**, no una indicación médica. Para cambiarla después: en el teléfono, **Progreso → Cuenta → Recalcular mi meta diaria**; en la web, **Recalcular meta** abajo en la barra lateral. Los días anteriores conservan la meta que tenían.

### Olvidé mi contraseña
**Olvidé mi contraseña** → tu correo → abre el enlace del correo → elige una contraseña nueva en la web (https://kova-health.vercel.app).

### Cerrar sesión
- Web: **Cerrar sesión** abajo en la barra lateral.
- Teléfono: **Progreso → Cuenta → Cerrar sesión**.
- Reloj: en Inicio, **Cerrar sesión**. Si había un entreno a medias, se descarta del reloj; lo ya enviado queda guardado.

### Fotos de progreso
En **Progreso → Fotos de progreso** sacás una foto de frente, de perfil izquierdo, de perfil derecho o de espalda, o elegís varias juntas de la galería y marcás el ángulo de cada una. Con dos o más del mismo ángulo ves «antes y después», y podés elegir qué fechas comparar. Son privadas: solo las ves vos. Se borran de a una, y todas si borrás la cuenta. La descarga de datos trae las fechas, no las imágenes. Al pie de la pantalla podés prender **Recordarme sacar otra**: te avisa a las 4 semanas de la última foto y te cuenta cuánto cambiaron tu peso, tu grasa y tu músculo desde entonces.

### Claude como entrenador
Si conectaste Claude a tu cuenta, en **Ajustes → Claude como entrenador** decidís si puede editar. Prendido, le podés pedir «revisá las calorías de ayer», «cambiame el press por algo que no me moleste el hombro» o «¿qué ves en mis comentarios?». Cada cambio aparece ahí con su motivo y se deshace con un toque.

### Borrar la cuenta
Teléfono: **Progreso → Cuenta → Borrar mi cuenta y mis datos** → confirmar. Se borran **para siempre** la cuenta y todo lo registrado. No se puede deshacer.

### Tus datos
- Son privados: cada consulta va con tu sesión y la base de datos solo devuelve tus filas.
- Se guardan en Supabase (región São Paulo).
- **Copia completa:** en el teléfono, **Ajustes → Cuenta → Descargar mis datos** guarda un archivo JSON con todo lo tuyo en la carpeta que elijas.

---

## 3. Uso diario

### Hoy (web y teléfono)
- **Plan de hoy:** la rutina programada para hoy, con series×repeticiones y el último peso que usaste. En el teléfono, el botón **Empezar** arranca la sesión.
- **Kova Health ve hoy:** observaciones del Coach (ver §3.6).
- **Progreso de hoy:** comida, pasos, sueño, cuerpo, ánimo y entreno. Si no hay dato, la tarjeta dice «Sin datos» y cómo conseguirlo. **Kova Health nunca inventa números.**
- **La semana en números** (web): tabla de 7 días. Lo resaltado está fuera de tu objetivo o de tu media.
- **kg / lb:** el selector de arriba cambia la unidad en todos tus dispositivos.

### Entrenar
**Rutinas.** Las rutinas aparecen en «Entrenar» (teléfono), «Entrenamiento» (web) y en el reloj, con sus días (por ejemplo «Lun · Jue»).

**Crear o editar una rutina (teléfono y web):**
1. **Nueva rutina** (arriba en Entrenar / Entrenamiento), o **Editar** en una rutina existente.
2. Ponle nombre y, si quieres, los días (L M X J V S D).
3. En **Añadir ejercicio** escribe el nombre: elige uno del catálogo o toca **Crear «…»** para uno nuevo.
4. En cada ejercicio: **series**, **reps** (un número, 8, o un rango, 8-12), **descanso** en segundos y **peso** (opcional). Las flechas cambian el orden y el tacho lo quita.
5. **Guardar rutina.** Llega sola al reloj y a los otros dispositivos.

**Duplicar** crea una copia («… (copia)») para hacer variantes. **Borrar rutina** está dentro del editor; tu historial de entrenamientos no se pierde, y cambiar una rutina no modifica las sesiones que ya hiciste. Si la misma rutina se cambia en otro dispositivo mientras la editas, Kova Health no pisa ese cambio: te avisa para que la vuelvas a abrir.

**Importar rutinas (web → Entrenamiento → Importar rutinas):**
1. Elige un archivo **Excel (.xlsx)**, **CSV** o **JSON**. Hay una **plantilla para Excel** y un **ejemplo JSON** para descargar, pero no hace falta usarlos.
2. Kova Health busca las columnas por nombre, en español o en inglés: «Ejercicio/Exercise», «Series/Sets», «Reps/Repeticiones», «4x8» en una sola celda, «Descanso/Rest» (90, 90s, 1:30, 2 min), «Peso/Kg/Lb» y «Rutina» o «Días» (Lun, Jue / Mon, Thu / L X V). La fila de títulos puede estar más abajo, por ejemplo después del nombre del plan.
3. Si alguna columna no se reconoce, elígela en los desplegables («esta columna es el ejercicio, esta las series…»).
4. Cada **hoja** es una rutina, y también cada fila que tenga solo un título («Día A», «Lunes – Pierna», «Push»).
5. En la **vista previa** puedes cambiar el nombre y los días de cada rutina, dejar alguna fuera y elegir a qué ejercicio de Kova Health corresponde cada fila. Los que no existen se crean como ejercicios tuyos. Las dudas («3xAMRAP» sin número de repeticiones) aparecen marcadas.
6. **Importar** guarda todo. Antes de eso no se guarda nada.

No se leen archivos .xls (Excel antiguo): guárdalos como .xlsx o .csv.

**Sesión en vivo (teléfono):**
1. **Empezar** en una rutina.
2. Cada ejercicio tiene una tabla: **Serie · Anterior · kg · Reps · ✓**. Ajusta peso y repeticiones y toca **✓** al terminar la serie.
3. Arranca el **descanso**: **+15 s** o **Saltar**.
4. Cambia de ejercicio con las pastillas de arriba. **Añadir serie** si haces una más.
5. **Pausar sesión** si te interrumpes. **Terminar** al acabar.
6. El **resumen** muestra volumen, series, duración y los **récords** (si superaste tu mejor peso anterior).
7. Debajo, **Tu coach del entreno** lee tus series. Son reglas simples, sin IA, y cada consejo tiene su «¿Por qué?» con tus números:
   - **Fatiga:** si los últimos ejercicios perdieron repeticiones o no llegaron al objetivo y los primeros salieron bien, te sugiere bajar un 10 % el peso del ejercicio que más te cansó o pasar el último más temprano. Si el peso estaba alto desde el principio, te dice con cuánto probar.
   - **Subir peso:** si hiciste todas las series en el tope del rango, te dice el peso siguiente: 2,5 kg más con barra, 1 o 2 kg más con mancuernas.
   - **Balance de la semana:** si en 7 días no trabajaste un grupo grande (espalda, cuádriceps, pecho…) o hiciste mucho más empuje que tirón, te recomienda ejercicios del catálogo para completarlo. Primero los que ya hiciste alguna vez.
   - **Estirá ahora:** estiramientos para los músculos que más trabajaste.
   - **Para la próxima, calentá así:** movilidad y series de aproximación (50 %, 70 % y 85 % de tu peso de trabajo).
8. **El coach de una sesión pasada:** en Entrenar → Historial, tocá cualquier sesión (también las del reloj). Ves sus series y el mismo coach, leído contra la semana de ese día.
9. **Estirá hoy:** los días que entrenás aparece en Hoy, con los estiramientos para lo que trabajaste. Junta las sesiones de Kova del celular y del reloj; los entrenos de Samsung Health suman según su tipo (correr, bici, natación…).

Puedes salir de la sesión con la flecha ⌄: queda una barra «Volver» abajo. Si el teléfono se apaga o cierras la app, la sesión **se recupera** al volver a abrirla.

**Sesión en vivo (reloj):**
- **Empezar** en Inicio → una serie por pantalla: ejercicio, «Serie 2 de 4», peso × reps.
- Toca el **peso** para ajustarlo con − / +.
- **Serie hecha** → anillo de **descanso** (+15 s / Siguiente).
- Arriba, **Pausa**. En pausa: **Reanudar** o **Terminar sesión**.
- Abajo se ve tu **pulso** (si diste permiso) y el estado: «Sincronizado» o «N envíos pendientes».

**Historial y progreso (web → Entrenamiento):** rutinas, **1RM estimado** de las últimas 8 semanas (fórmula de Epley con series de 1 a 12 repeticiones) e historial de sesiones con duración, volumen, pulso medio, sueño de la noche anterior y notas.

### Comida
1. **Comida** (web o teléfono) → elige el día (Hoy / Ayer).
2. En cada comida (Desayuno, Almuerzo, Merienda, Cena, Picoteo) → **Añadir**.
3. **Busca** un alimento. Si no existe, **Crear alimento** con los valores de la etiqueta (por 100 g o por porción).
4. Indica la **cantidad** y Kova Health calcula kcal y macros antes de guardar.
5. Para quitar algo, la papelera. Para cambiar una cantidad, quítalo y vuelve a añadirlo.

Cosas a saber:
- Cada valor dice de dónde viene: **Verificado**, **Etiqueta**, **Introducido por ti** o **Estimado**.
- Lo registrado se **congela**: si luego editas un alimento, tus días pasados no cambian.
- El catálogo verificado de alimentos todavía está vacío (ver «Lo que te queda por hacer»). Mientras tanto, crea tus alimentos.
- Los objetivos de kcal y macros los pones tú; Kova Health no prescribe dietas.

### Progreso (teléfono)
- **Ánimo:** cinco caras, de «Muy mal» a «Muy bien». Toca la de hoy.
- **Peso:** escribe el de hoy y **Guardar**. Debajo, tus últimas mediciones.
- **Hábitos de hoy:** marca ✓ los hechos. La **racha** cuenta los días cumplidos seguidos; un día que no toca no la rompe, y el día de hoy tampoco hasta que termina. Crea hábitos nuevos abajo (diarios).
- **Health Connect:** ver §4.
- **Cuenta:** cerrar sesión o borrar la cuenta.

### Metas del año (teléfono)

En **Progreso → Metas 2027**, o desde la tarjeta de **Hoy**.

- **Qué metas hay:** entrenar, proteína, pasos y cintura se miden solas. Las demás (leer, estirar, lo que escribas) las marcás vos, y también aparecen en Hábitos.
- **La semana:** cada meta tiene sus días por semana, y esos días son el 100 %. El avance de la semana es el promedio de todas.
- **La racha:** sigue si la semana cierra en 70 % o más. Verde es 100 %, amarillo 70 a 99 % y rojo menos de 70 %.
- **La revancha:** si una semana cierra en rojo, completar la siguiente al 100 % recupera la racha. Hay una por mes.
- **Te olvidaste de marcar:** en el detalle de la meta podés marcar días de esta semana y de la anterior.
- **Las insignias:** son 15 y se ganan una vez. Tocá una para ver cómo se gana y cuánto te falta. Las ganadas no se pierden.
- **Tu recompensa:** es opcional y solo la ves vos. Se desbloquea al sostener esa meta 4, 8 o 12 semanas seguidas, contando desde que la escribís. En cintura, al llegar al objetivo en el promedio de 4 semanas, con al menos 3 mediciones. Cuando te la des, tocá «Ya me lo di» y podés poner otra.
- **Recordatorios:** elegí cuáles y a qué hora, entre las 8 y las 21. Llega uno por día como mucho, y si ya cumpliste no molesta. Desde el aviso podés tocar «Sí, hecho» sin abrir la app. Android puede demorarlos hasta una hora. Si pasás 14 días sin abrir la app, dejan de llegar.
- **Widgets:** racha, semana, metas de hoy y año. Se agregan desde Metas 2027 → Widgets, o manteniendo apretado el inicio del teléfono. En el de hoy marcás tus metas con un toque; sin conexión, la marca se manda después.
- **Cambiar o quitar una meta** rige desde el lunes siguiente. Las semanas cerradas no cambian.

### Tendencias (web)
Elige una métrica (sueño, pasos, peso, calorías, proteína, HRV, frecuencia en reposo, ánimo) y verás **28 días** con tu media como línea discontinua. Los días sin datos quedan **vacíos**: no se rellenan con ceros.

### Coach
El Coach busca **hechos y patrones** en tus últimos 60 días, con reglas transparentes y **sin inteligencia artificial**. Cada observación dice qué es:

| Tipo | Qué significa | Ejemplo |
| --- | --- | --- |
| **Hecho** | Cuentas de tus datos; siempre cierto | «Entrenaste 3 veces esta semana, 1 más que la anterior.» |
| **Patrón** | Algo que se repite; es una asociación, **no una causa** | «Los días que dormiste menos de 6 h 30, tu ánimo fue más bajo…» |
| **Proyección** | Qué pasaría si sigues igual, con su supuesto | «Si mantienes este ritmo, tu peso baja unos 0,3 kg por semana.» |
| **Hipótesis** | Relación posible con poca evidencia (borde punteado) | «Dormir poco podría estar relacionado con tu ánimo…» |

- **¿Por qué?** muestra los números que respaldan cada observación.
- **Útil / No útil** ayuda a que el Coach aprenda qué mostrarte.
- No repite lo mismo todos los días.
- Con pocos datos no muestra nada: es lo esperado al empezar. **Nada de esto es consejo médico.**

---

## 4. Health Connect (teléfono)

Health Connect es el «almacén» de salud de Android, donde escriben Samsung Health, Google Fit, Fitbit, tu reloj, etc. Kova Health puede **leer** de ahí (nunca escribe):

| Dato | Para qué se usa |
| --- | --- |
| Pasos | Tarjeta Pasos, tendencias, meta de calorías del día |
| Sueño (con fases si las hay) | Tarjeta Sueño, Coach, «sueño previo» de cada entreno |
| Peso | Cuerpo, tendencias, proyección de peso |
| Frecuencia en reposo | Semana en números, tendencias |
| HRV (RMSSD) | Corazón, tendencias |
| % de grasa corporal | Gasto en reposo con tu masa magra (fórmula más precisa) |

1. **Progreso → Health Connect → Conectar** → elige qué datos permitir.
2. Kova Health importa los últimos 30 días y, después, se actualiza sola cada vez que abres la app (o con **Sincronizar ahora**).
3. **Cambiar permisos** abre los ajustes de Health Connect.
4. Si ya lo tenías conectado de antes, aparece **Permitir los datos que faltan** para sumar el % de grasa. En Samsung Health, el % de grasa sale de **Composición corporal** del reloj: medilo siempre en las mismas condiciones (por ejemplo, a la mañana y en ayunas) y Samsung Health lo comparte con Health Connect (Samsung Health → Ajustes → Health Connect).

En Android 13 o anterior hace falta instalar «Health Connect» desde Play Store. En Android 14 o superior ya viene con el sistema.

Si un mismo paseo lo registran el teléfono y el reloj, Kova Health **no los suma dos veces**: usa la fuente con más pasos del día.

---

## 5. Sin conexión y sincronización

- El teléfono y el reloj guardan cada serie, comida, peso, ánimo o hábito **en el dispositivo al instante** y lo envían cuando hay red.
- Reintentar es seguro: cada registro tiene un identificador único, así que **nunca se duplica**.
- Solo puede haber **un entreno en curso** por cuenta. Si empiezas en el reloj, en el teléfono verás «… en curso» (y viceversa).
- La web siempre muestra lo que está en el servidor; usa **Actualizar** o recarga la página para ver lo último.

---

## 6. Preguntas frecuentes

**¿Por qué dice «Sin datos» si llevo el reloj?** Los pasos, el sueño y el pulso en reposo llegan por Health Connect: conéctalo en el teléfono (§4). El reloj Kova Health, por ahora, solo mide el pulso durante el entreno.

**¿Por qué no veo calorías del entreno?** Sin un sensor de pulso fiable durante toda la sesión, Kova Health prefiere no mostrar un número inventado. Si en el futuro se estima, se marcará como «estimado».

**¿Qué es la Preparación «Aún sin calcular»?** Hace falta una línea base de varias noches de sueño y HRV. Ese modelo está en el plan de Kova Intelligence. Mientras tanto ves los datos reales que lo alimentan.

**El reloj dice «N envíos pendientes».** No hay red o el servidor no responde. Sigue entrenando: se envía solo al recuperar la conexión.

**¿Mis datos están seguros?** Están protegidos por cuenta en la base de datos (Row Level Security): ninguna otra cuenta puede leerlos, ni siquiera con la clave pública de la app. La clave de administración nunca sale del servidor.

---

## 7. Lo que te queda por hacer

Cosas que solo puedes hacer tú, porque requieren tu cuenta, tu dispositivo o una decisión tuya:

| # | Tarea | Por qué | Cómo |
| --- | --- | --- | --- |
| 1 | **Iniciar sesión en Vercel** | Para publicar la web en internet | `npx vercel login` en una terminal; avísame y la despliego |
| 2 | **Configurar las URLs en Supabase** (cuando la web esté publicada) | Que los enlaces de confirmación y de recuperar contraseña funcionen fuera del PC | Panel de Supabase → Authentication → URL Configuration (`docs/cloud.md`) |
| 3 | **Probar los APK en tu teléfono y tu reloj** | No hay dispositivos conectados a este PC, así que no pude probarlos en hardware real | Instálalos (§1) y cuéntame cualquier fallo |
| 4 | **Correo propio para Supabase (SMTP)** | El correo incluido tiene pocos envíos por hora y es para pruebas | Crear una cuenta en Resend, SendGrid o Brevo y configurarla en Supabase → Authentication → Emails |
| 5 | **Elegir el catálogo de alimentos** | Para tener alimentos «verificados»; hay que revisar su licencia | Opciones: USDA FoodData Central (dominio público), BEDCA (España), Open Food Facts (ODbL) |
| 6 | **Decidir sobre `git push`** | Hay commits locales sin subir y el CI de GitHub aún no corrió | Dime y lo subo |
| 7 | **Publicar en Google Play** (opcional) | Distribución pública y actualizaciones automáticas | Cuenta de desarrollador (pago único), clave de publicación, política de privacidad, declaración de datos de salud (`docs/android.md` §6) |
| 8 | **Decisiones de producto** | Afectan a cumplimiento legal y monetización | Mercados de lanzamiento (GDPR o leyes locales de datos de salud), proveedor de pagos, inicio de sesión con Google/Apple |
| 9 | **Borrar `C:\v`** cuando ya no compiles | Es una copia de compilación (unos 2 GB) | Borrar la carpeta |

Lo que **todavía no está construido** (para que no te sorprenda):
- Editor de rutinas y de hábitos avanzados en la app (crear, reordenar, horarios semanales).
- App de iPhone y HealthKit (no se puede compilar iOS desde Windows).
- Pagos y funciones premium (la base de permisos ya existe, sin proveedor de cobro).
- Modelo de «Preparación» y la parte del Coach con IA (Gemini), que el diseño deja para fases posteriores.
