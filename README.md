# Re-Habitar PoC — Viabilidad Demográfica y Subvenciones Rurales (Comunidad de Madrid)

Prueba de Concepto (PoC) orientada a identificar municipios rurales en proceso activo de despoblación en la **Comunidad de Madrid** (con foco en la **Sierra Norte**) que aún conservan servicios esenciales, infraestructura y conectividad para hacer viable el asentamiento o emprendimiento, conectándolos con convocatorias activas de ayudas y subvenciones públicas.

---

## 1. Qué ofrece la aplicación

- **Mapa Temático Interactivo (Visualización 1):** muestra los municipios coloreados según su semáforo de viabilidad WLC (`VERDE` / Seguro, `AMBAR` / Precaución, `ROJO` / Peligro o `PENDIENTE` si aún no se han descargado sus datos), capa opcional de centros sanitarios, filtros rápidos (`WLC >= 75 y fibra`, `Con ayudas abiertas`), ajuste dinámico de prioridades (pesos WLC) y ranking municipal con botón de sincronización asíncrona progresiva.
- **Ficha completa del municipio:** desglose de los 5 indicadores de habitabilidad (`0–100`), métricas físicas y digitales, cálculo en tiempo real de la ruta por carretera hasta el centro de urgencias más cercano, evolución demográfica (2015–2025) y listado de subvenciones abiertas aplicables.
- **Dashboard Analítico Temporal y Multivariable (Visualización 2):** comparación simultánea de hasta 6 municipios en gráficas Chart.js cruzando evolución poblacional, cobertura de fibra, distancia a urgencias y número de ayudas abiertas.
- **Buscador de Convocatorias BDNS:** catálogo filtrable por municipio, categoría/finalidad y estado del plazo (`Abierta` / `Cerrada`), mostrando presupuesto, fecha límite, órgano convocante, regla de asignación y enlace oficial a las bases.

---

## 2. Fuentes de datos utilizadas

Todos los datos se obtienen desde **APIs y servicios públicos oficiales** (sin ficheros estáticos locales simulando fuentes):

| Dimensión | Fuente Oficial | Qué aporta al sistema |
| :--- | :--- | :--- |
| **Georreferenciación e Infraestructura** | **IGN / CNIG (NGBE y Red de Transportes / Hidrografía)** y **SETELECO** | Catálogo oficial de municipios (`codigo_ine`, coordenadas WGS84), proximidad a carreteras pavimentadas, distancia a recursos hídricos y cobertura de fibra óptica y red móvil. |
| **Demografía y Padrón** | **INE — API Tempus (Tabla 2881)** | Serie histórica anual de población municipal (2015–2025) para calcular variación acumulada a 5 y 10 años, inercia demográfica y preservación de masa crítica. |
| **Centros Sanitarios** | **Portal de Datos Abiertos de la Comunidad de Madrid (CKAN)** | Directorio geolocalizado de centros de salud, consultorios locales y puntos de urgencias / atención continuada (reproyectado de UTM ETRS89 a WGS84). |
| **Ayudas y Subvenciones** | **BDNS / SNPSAP (API OpenAPI)** | Convocatorias públicas vigentes de ámbito estatal, autonómico y local en la Comunidad de Madrid, con órgano convocante, presupuesto, plazos y umbrales de población. |
| **Rutas y Tiempos de Viaje** | **API CartoCiudad (IGN)** | Cálculo bajo demanda en tiempo real de la ruta por carretera y tiempo estimado en coche hacia el centro de urgencias más cercano (con respaldo Haversine a 45 km/h si la API externa no responde). |

---

## 3. Cómo funciona la ingesta de datos

El sistema implementa un patrón de **Ingesta Híbrida (Carga Semilla + Hidratación Bajo Demanda)** junto con **Fusión en Memoria**:

1. **Fase 1 — Carga inicial ligera (`etl_runner` al arrancar Docker):**
   - Descarga e inserta el catálogo base de municipios de la Comunidad de Madrid (`hidratado = FALSE` por defecto, apareciendo como `PENDIENTE` en el mapa).
   - Hidrata por adelantado los municipios semilla configurados en `INITIAL_SEED_CODES` (por defecto `28078` Madarcos, `28069` La Hiruela y `28027` Buitrago del Lozoya) ejecutando secuencialmente los pipelines `P1 -> P2 -> P3 -> P4`.
   - Carga la red sanitaria base y el catálogo general de convocatorias BDNS de la Comunidad de Madrid.
2. **Fase 2 — Hidratación bajo demanda (desde la web):**
   - Cuando el usuario abre un municipio pendiente en el mapa o utiliza **"Sincronizar pendientes"** en el ranking, el backend (`GET /api/municipios/{codigo_ine}`) verifica si el municipio ya está hidratado en PostgreSQL.
   - Si falta información, descarga en vivo sus datos desde las APIs externas, los guarda en PostgreSQL y marca el municipio como `hidratado = TRUE` para futuras consultas instantáneas.
   - También es posible forzar una actualización en vivo desde la ficha mediante el botón **"Actualizar datos ahora"** (`POST /api/municipios/{codigo_ine}/ingest`).
3. **Fusión en memoria (rutas y motor WLC):**
   - Los tiempos de conducción por carretera **no se persisten en base de datos** para evitar obsolescencia: se consultan al momento contra CartoCiudad (con caché efímera en RAM) y se combinan en memoria con los datos guardados en PostgreSQL para calcular el Índice WLC (`0–100`) y su semáforo.

---

## 4. Cómo ejecutar el proyecto con Docker

### Requisitos previos
- **Docker** y **Docker Compose** instalados.
- Conexión a internet en el arranque inicial para que `etl_runner` descargue las fuentes públicas oficiales.

### Arranque completo (recomendado)
Desde la carpeta `re-habitar-poc/`:

```bash
docker compose up --build
```

*(Opcional)* Si deseas ajustar credenciales, puertos, códigos semilla (`INITIAL_SEED_CODES`) o el timeout de APIs externas (`EXTERNAL_API_TIMEOUT`), copia `.env.example` a `.env` antes de levantar los contenedores:

```bash
cp .env.example .env
docker compose up --build
```

### Qué levanta Docker y dónde acceder
Al finalizar la carga inicial (`rehabitar_etl_runner` terminará y se detendrá automáticamente tras completar `P1 -> P2 -> P3 -> P4`), tendrás disponibles:

| Servicio | Puerto | Acceso / Función |
| :--- | :--- | :--- |
| **`rehabitar_frontend`** | `4200:80` | **Aplicación Web (Angular + Nginx):** [http://localhost:4200](http://localhost:4200) |
| **`rehabitar_app`** | `8000:8000` | **Backend API REST (FastAPI)** y Swagger UI: [http://localhost:8000/docs](http://localhost:8000/docs) |
| **`rehabitar_db`** | `5432:5432` | **Base de datos PostgreSQL 15 + PostGIS 3.4** (`rehabitar_db`) |
| **`rehabitar_etl_runner`** | *(sin puerto)* | Contenedor efímero que ejecuta la carga semilla inicial y finaliza. |

### Comandos útiles de operación
- **Detener los contenedores conservando los datos cargados:**
  ```bash
  docker compose down
  ```
- **Reiniciar todo desde cero (borrando el volumen de base de datos):**
  ```bash
  docker compose down -v
  docker compose up --build
  ```
- **Modo desarrollo con recarga en vivo del frontend Angular:**
  ```bash
  docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
  ```

---

## 5. Documentación adicional

- **[Arquitectura y Modelo de Datos (`docs/ARQUITECTURA.md`)](docs/ARQUITECTURA.md):** diagrama de servicios, esquema de las 6 tablas PostgreSQL/PostGIS, índices espaciales y reglas de cálculo del motor WLC.
- **[Guía del API para el Frontend (`docs/API_FRONTEND.md`)](docs/API_FRONTEND.md):** descripción funcional de los 7 endpoints expuestos por FastAPI y dónde se utilizan en la interfaz web.
