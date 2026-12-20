# Prompt para Claude Code (VS Code) — App de Stock "Romance" para tablet Samsung

> Pegar este bloque completo como primer mensaje en Claude Code, dentro de una carpeta vacía del proyecto (ej. `romance-stock`).
> Hardware ya relevado (ver sección 1.1). Pendiente de tener a mano antes de empezar: la paleta rosada de Romance (códigos HEX) y el manual o la marca del escáner, si se encuentra.

---

## 0. Instrucción de proceso (obligatoria)

Usá **superpowers** en todo el proyecto. En este orden y sin saltarte pasos:

1. `superpowers:brainstorming` — antes de escribir una sola línea de código. Preguntame de a una pregunta por vez, en español, con terminología técnica en inglés entre paréntesis cuando aporte.
2. Escribí el *design doc* en `docs/superpowers/specs/` y esperá mi aprobación explícita.
3. `superpowers:writing-plans` — plan por hitos (milestones) con tareas chicas y verificables.
4. Ejecución con `superpowers:test-driven-development` y `superpowers:verification-before-completion` (no declares nada como terminado sin evidencia: tests pasando, build generado, prueba en emulador/tablet).
5. Git desde el día 1, commits chicos, tags semánticos (`v0.1.0` = MVP).

No instales dependencias ni crees el proyecto hasta que apruebe el diseño.

## 1. Contexto y objetivo

Soy licenciado en computación (infraestructura, programación y bases de datos). Tengo un negocio de **retail de ropa** (marca Romance) y quiero una **app Android de control de stock para una tablet Samsung en formato apaisado (landscape)**, que aproveche:

- Un **escáner de códigos de barras** conectado por **Bluetooth**.
- Una **impresora** conectada por **Bluetooth** (para imprimir comprobantes/reportes de transacciones).
- **Base de datos local en la tablet** (offline-first; sin depender de internet para operar).

### 1.1 Hardware real (datos verificados; no los vuelvas a preguntar)

- **Tablet:** Samsung Galaxy Tab A8, modelo **SM-X200** (variante Wi-Fi), **Android 14**, One UI 6.1, Knox 3.10 (API level 37), build `X200XXS6DYG6`, kernel 4.14.199. Es una tablet de gama de entrada, con rendimiento limitado: la app tiene que ser liviana. **Ojo:** Android 14 es su última versión de sistema y, según fuentes públicas, dejó de recibir parches de seguridad alrededor de febrero de 2026. Tratalo como un riesgo del modelo de amenazas (ver sección 4); no como algo que se pueda resolver con código.
- **Impresora:** **Urovo K329** (mobile printer térmica directa). Según la hoja técnica del fabricante y distribuidores: 203 dpi, ancho máximo de impresión 72 mm, papel de 42 a 80 mm, lenguajes **ESC/POS, CPCL y TSPL**, Bluetooth 2.1 + 4.2 BLE (dual mode), NFC para emparejar, USB-C. Verificá estos datos contra la documentación oficial y probá con la unidad real (ancho de papel instalado, codificación de caracteres para tildes y ñ, impresión de código de barras y QR).
- **Escáner:** lector Bluetooth de bolsillo, genérico y sin marca visible (un solo botón rojo de disparo). Falta determinar el modo de operación: **HID (teclado)**, **SPP (serie Bluetooth)** o ambos. Muchos de estos modelos cambian de modo escaneando códigos de configuración del manual. Diseñá una prueba corta (hardware spike) para detectarlo, con una pantalla de diagnóstico que muestre lo que llega y con qué terminador (Enter/Tab/ninguno).

Objetivo del MVP: poder **escanear una prenda, registrarla la primera vez, y en escaneos posteriores reconocerla y consultarla**, con CRUD completo y movimientos de entrada/salida, e imprimir un comprobante. Luego iteramos por versiones.

## 2. Alcance por etapas

**MVP (v0.1) — lo que sí o sí tiene que funcionar:**
- Escaneo de código de barras (escáner Bluetooth) → si no existe, flujo de alta rápida; si existe, ficha del producto.
- CRUD de prendas: crear, consultar, modificar, eliminar (borrado lógico / soft delete).
- Entradas de stock (ingreso) y salidas (venta o ajuste), con registro histórico.
- Venta simple: escanear → sumar al carrito → confirmar → descuenta stock.
- Impresión Bluetooth de un comprobante o reporte de transacción.
- Reporte básico de existencias (listado + faltantes/stock bajo).

**Fuera del MVP (v0.2+; no construir ahora, pero no cerrar la puerta en el diseño):**
estadísticas y gráficos, reportes avanzados/exportación, múltiples usuarios/roles, sincronización con nube o con Google Sheets, etiquetas con código de barras impresas, inventario cíclico (conteo físico).

## 3. Decisiones que quiero que evalúes conmigo (con tu recomendación y trade-offs)

Presentame 2–3 enfoques reales y recomendá uno. Mi inclinación inicial, que podés discutir y objetar si hay mejor opción:

- **Stack:** Kotlin + Jetpack Compose + Room, build con Gradle desde línea de comandos y Android SDK (command-line tools). Editar en VS Code con Claude Code; Android Studio solo si hace falta para emulador/profiler. Comparalo con Flutter y con React Native en términos de: acceso a Bluetooth/impresión, rendimiento, seguridad, mantenibilidad y fricción de trabajar solo desde VS Code.
- **Base de datos:** SQLite (Room) cifrada con SQLCipher; clave protegida con Android Keystore.
- **Modelo de datos para ropa:** producto con **variantes** (talle y color), un código de barras por variante, precio/costo, categoría, y **stock derivado de un libro de movimientos (ledger append-only)** para tener trazabilidad y auditoría.
- **Escáner:** diseñar la captura para que sea robusta tanto en modo **HID** como **SPP** (ver 1.1); definir el flujo cuando el escáner se desconecta o el campo de texto pierde el foco.
- **Impresora (Urovo K329):** decidir entre **ESC/POS** (más simple para comprobantes) y **CPCL/TSPL** (mejor para etiquetas), y entre Bluetooth Classic (SPP) y BLE; evaluar si conviene usar el SDK de Urovo o implementar ESC/POS directo, considerando licencia, tamaño y superficie de ataque.
- **Rendimiento en gama de entrada:** presupuestos concretos (tiempo de arranque, latencia de búsqueda con N productos) medidos en la propia Tab A8, no en un emulador.

Preguntame lo que necesites saber (modelos de hardware, volumen de SKUs, cantidad de usuarios, flujo de venta real, moneda/IVA en Uruguay, etc.). Una pregunta por vez.

## 4. Seguridad de la información y de los datos (investigación obligatoria)

Antes de diseñar, **investigá en la web con fuentes actuales** (no confíes en memoria; verificá versiones y APIs vigentes) y resumime las metodologías y estrategias vigentes para proteger datos en Android. Como base, cubrí al menos:

- **OWASP MASVS / MASTG** (Mobile Application Security Verification Standard y Testing Guide) y **OWASP Mobile Top 10**: mapear los controles a nuestro diseño (STORAGE, CRYPTO, AUTH, NETWORK, PLATFORM, CODE, RESILIENCE, PRIVACY).
- La guía oficial de **Android Developers (Security & privacy best practices)**.
- **Datos en reposo:** SQLCipher, **Android Keystore** (hardware-backed: TEE/StrongBox cuando exista), evitar claves hardcodeadas, evitar SharedPreferences en texto plano; verificar el estado actual de `androidx.security:security-crypto` (posible deprecación) y alternativas como **Tink**.
- **Backups:** excluir la DB de `allowBackup`/auto-backup o cifrarla; estrategia de respaldo propia y cifrada (exportación manual).
- **Bluetooth:** permisos modernos (Android 12+: `BLUETOOTH_CONNECT`/`BLUETOOTH_SCAN`), emparejamiento (bonding) solo con dispositivos conocidos, no confiar ciegamente en el input del escáner (validar/sanitizar formato, longitud y checksum del código; evitar inyección vía "teclado" HID), no transmitir datos sensibles a la impresora más allá de lo necesario.
- **Red (Wi-Fi/móvil):** en el MVP, **mínima superficie**: evaluar no solicitar el permiso `INTERNET` si no es necesario; si se agrega después, TLS, `network_security_config` sin cleartext, certificate pinning, y riesgos de redes Wi-Fi públicas.
- **Acceso y plataforma:** bloqueo de app con PIN/biométrico (BiometricPrompt ligado a clave Keystore), `FLAG_SECURE` en pantallas sensibles, componentes no exportados, mínimo privilegio de permisos, protección contra SQL injection (consultas parametrizadas), R8/ProGuard, firma de release y manejo seguro del keystore de firma.
- **Dispositivo (riesgo conocido):** la Tab A8 SM-X200 ya no recibe parches de seguridad de Samsung (verificá la fecha del último parche en Ajustes > Información de software > Nivel de parche de seguridad y en fuentes oficiales de Samsung). Evaluá mitigaciones realistas: cifrado de la DB con clave en Keystore, no almacenar datos de clientes ni de pago, minimizar o eliminar el uso de internet en esa tablet, bloqueo de pantalla fuerte, instalar solo apps necesarias, no sideloading ajeno, backups cifrados fuera de la tablet, y un plan de reemplazo por un modelo con soporte vigente. Decime con franqueza si el riesgo residual justifica migrar de hardware antes de la v1.0. Agregá también: Samsung Knox y MDM si aplican, y qué hacer ante pérdida o robo.
- **Integridad y trazabilidad:** tabla de auditoría/movimientos inmutable, registro de quién/cuándo/qué.
- **Privacidad:** Uruguay — Ley 18.331 de Protección de Datos Personales (verificar vigencia) por si se guardan datos de clientes (en el MVP, preferir no guardarlos).

Entregame un **modelo de amenazas (threat model) breve** (activos, actores, vectores, mitigaciones) y una **checklist de seguridad por hito**. Si algo de lo que propuse es sobreingeniería para un MVP, decímelo con argumentos.

## 5. UX / UI

- **Orientación landscape fija**, optimizada para tablet Samsung (pantalla grande, uso de pie, con una mano).
- **Botones grandes** y cómodos (touch targets generosos, mínimo ~56 dp), tipografía legible, pocos pasos por tarea (idealmente: escanear → resultado inmediato).
- Estética **Romance**: paleta de **rosados** (te paso los HEX; mientras tanto, usá tokens de color centralizados en un tema para poder cambiarlos en un solo lugar). Mantener contraste accesible (WCAG AA) y estados claros (éxito, alerta de stock bajo, error).
- Feedback inmediato al escanear: sonido/vibración/color; manejo claro de "código no encontrado → ¿registrar?".
- Rendimiento primero: arranque rápido, búsqueda instantánea, listas virtualizadas.

## 6. Hitos propuestos (ajustalos en el plan)

- **Hito 0:** brainstorming, investigación de seguridad, design doc aprobado, plan.
- **Hito 1:** esqueleto del proyecto, build reproducible por CLI, tema Romance, DB cifrada + migraciones, CI local de tests.
- **Hito 2:** captura de escáner + alta y consulta de producto.
- **Hito 3:** CRUD completo + entradas/salidas con ledger.
- **Hito 4:** venta simple + impresión Bluetooth de comprobante/reporte.
- **Hito 5:** hardening de seguridad según checklist, APK de release firmado, **v0.1.0**.

## 7. Reglas de trabajo

- Respondeme en español, profesional y directo. Si una idea mía es mala o riesgosa, decímelo y justificalo con evidencia; no me des la razón por cortesía.
- Cada afirmación técnica relevante (versiones, APIs, permisos) debe estar verificada; citá las fuentes.
- Probá lo que construyas (tests automatizados + prueba real en la tablet con el escáner y la impresora) antes de darlo por hecho.
- Al cerrar cada hito: resumen corto, qué se verificó, qué sigue.

**Empezá ahora con el Hito 0: invocá el brainstorming y hacé tu primera pregunta.**
