# Arquitectura y Modelo de Datos — Re-Habitar PoC

Resumen técnico de la arquitectura de contenedores, el modelo relacional-espacial en PostgreSQL/PostGIS y el motor multicriterio WLC que alimenta la Prueba de Concepto.

---

## 1. Arquitectura del Sistema

El sistema combina **almacenamiento materializado** (para catálogo municipal, series históricas, métricas consolidables, centros sanitarios y convocatorias) con **integración virtual en tiempo real** (para rutas por carretera y cálculo WLC bajo demanda).

```mermaid
flowchart LR
    APIs["APIs Públicas (IGN, SETELECO, INE, CAM, BDNS)"] --> ETL["etl_runner (Carga Semilla P1-P4)"]
    ETL --> DB["PostgreSQL 15 + PostGIS 3.4 (db)"]
    DB <--> API["Backend FastAPI (app :8000)"]
    APIs <-->|"Hidratación bajo demanda"| API
    Carto["API CartoCiudad IGN"] <-->|"Ruta en tiempo real (RAM TTL)"| API
    API <-->|"Proxy /api/"| Front["Frontend Angular + Nginx (:4200)"]
```

### Componentes principales
1. **Base de datos (`db` — `postgis/postgis:15-3.4-alpine`):** ejecuta automáticamente `db/schema.sql` al crear el volumen e inicializa la extensión `postgis`, las 6 tablas del modelo y sus índices B-Tree y espaciales GiST.
2. **Orquestador ETL (`etl_runner`):** contenedor efímero Python que espera a `db` saludable, carga el catálogo municipal y pre-hidrata los municipios semilla (`INITIAL_SEED_CODES`).
3. **Backend y Mediador (`app` — FastAPI + Uvicorn en `:8000`):**
   - Actúa como caché *read-through* sobre PostgreSQL: si un municipio consultado tiene `hidratado = FALSE`, dispara la ingesta síncrona en hilos secundarios (`asyncio.to_thread`) y persiste el resultado.
   - Calcula la distancia espacial inicial en PostGIS mediante operador KNN (`<->`) y obtiene la ruta real por carretera contra **CartoCiudad** (con caché en RAM y respaldo Haversine a 45 km/h).
   - Evalúa en memoria el **Índice WLC** y expone los 7 endpoints REST en `/api/*`.
4. **Frontend Web (`frontend` — Angular + Nginx en `:4200`):** SPA con Leaflet (mapa temático y rutas), Chart.js (evolución demográfica y análisis multivariable) y proxy inverso de `/api/` hacia `app:8000`.

---

## 2. Modelo de Datos (`db/schema.sql`)

El esquema está diseñado para PostgreSQL/PostGIS y preparado para escalar horizontalmente con **Citus** (tablas de referencia replicadas y tablas de hechos co-localizadas por `codigo_ine`).

### Resumen de las 6 tablas

| Tabla | Rol / Tipo | Clave Primaria | Contenido y relaciones principales |
| :--- | :--- | :--- | :--- |
| **`municipios`** | Entidad maestra (*Reference*) | `codigo_ine` (`VARCHAR(5)`) | Identificación (`nombre`, `provincia`, `comarca`), coordenadas (`latitud`, `longitud`), geometría `geom geometry(Point, 4326)` e indicador de hidratación (`hidratado`, `fecha_hidratacion`). |
| **`demografia_anual`** | Serie histórica (*Sharded* por `codigo_ine`) | `(codigo_ine, anio)` | Padrón anual (INE 2881) con `poblacion`, grupos de edad opcionales (`poblacion_mayor_65`, `poblacion_menor_15`) y `tasa_envejecimiento`. FK a `municipios` con `ON DELETE CASCADE`. |
| **`metricas_infraestructura`** | Indicadores físicos y digitales (*Sharded* por `codigo_ine`) | `codigo_ine` | `distancia_carretera_km`, `distancia_recurso_hidrico_km`, `cobertura_fibra_pct`, `cobertura_movil_pct` y `fecha_actualizacion`. FK 1:1 a `municipios`. |
| **`centros_sanitarios`** | Directorio asistencial (*Reference*) | `id_centro` (`VARCHAR(40)`) | Nombre, tipología, indicador `tiene_urgencias`, municipio, dirección, horario, teléfono, coordenadas y `geom geometry(Point, 4326)`. |
| **`convocatorias`** | Catálogo BDNS (*Reference*) | `codigo_bdns` (`VARCHAR(30)`) | Título, niveles de órgano convocante (`organo_convocante` generado automáticamente), fechas de solicitud, estado `abierta`, `presupuesto_total`, `finalidad`, `poblacion_max_objetivo` y `url_bases`. |
| **`convocatoria_municipio`** | Relación N:M (*Sharded* por `codigo_ine`) | `(codigo_ine, codigo_bdns)` | Vincula cada ayuda aplicable a un municipio indicando la regla de asignación (`organo_local`, `umbral_poblacion` o `region_completa`). |

### Índices espaciales y de rendimiento
- **GiST geoespaciales:** `idx_municipios_geom`, `idx_centros_sanitarios_geom` e índice parcial `idx_centros_urgencias_geom` (`WHERE tiene_urgencias = TRUE`) para resolver búsquedas KNN (`<->`) en milisegundos.
- **Índices analíticos:** `idx_demografia_anio_codigo`, índice parcial `idx_infra_cobertura_fibra`, `idx_convocatorias_abiertas_fin` (`WHERE abierta = TRUE`), `idx_convocatorias_organo` y `idx_convocatoria_municipio_bdns`.

---

## 3. Motor de Viabilidad WLC (`backend/services/p5_wlc_engine.py`)

La técnica **Weighted Linear Combination (WLC)** normaliza cinco variables medidas en distintas unidades físicas a una escala común de `0` a `100` puntos:

| Indicador | Peso por defecto (`GLOBAL_5`) | Regla de normalización (`0–100`) |
| :--- | :--- | :--- |
| **1. Acceso por carretera asfaltada** | `25 %` | `100` puntos a `0 km`, decayendo linealmente hasta `0` puntos a `>= 15 km` (*Rural Access Index*). |
| **2. Proximidad a urgencias médicas** | `20 %` | `100` puntos para `<= 15 min` en coche; decae linealmente entre `15` y `45 min`; `0` puntos a `>= 45 min`. |
| **3. Conectividad digital** | `20 %` | Media ponderada: `60 %` cobertura de fibra óptica (FTTH) + `40 %` cobertura móvil (*PoliRURAL*). |
| **4. Acceso a recursos hídricos** | `15 %` | `100 - 10 * distancia_km`, limitado al rango `[0, 100]`. |
| **5. Inercia demográfica a 10 años** | `20 %` | Parte de `95` puntos según variación porcentual a 10 años (penaliza con `-25` puntos si hay `< 30` habitantes y `0` si no hay población). |

*(El API permite además enviar pesos personalizados `w_carretera`, `w_sanidad`, `w_conectividad`, `w_hidrico`, `w_demografia`, que el motor normaliza automáticamente para sumar `1.0`).*

### Clasificación semafórica
- **`VERDE` (`indice_wlc >= 75`):** Alta Viabilidad / Prioridad Rescate.
- **`AMBAR` (`50 <= indice_wlc < 75`):** Viabilidad Media / Requiere Refuerzo.
- **`ROJO` (`indice_wlc < 50`):** Baja Viabilidad / Riesgo Crítico.
- **`PENDIENTE`:** Municipio en catálogo aún sin hidratar bajo demanda (`hidratado = FALSE`).
