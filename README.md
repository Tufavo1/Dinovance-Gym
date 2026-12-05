# Dinovance Gym

Aplicación privada de entrenamiento para dos personas, con rutinas adaptadas a los objetivos y al
nivel de cada una. No es un producto público y no acepta contribuciones.

## Arquitectura

Visión general de las piezas y de cómo se comunican:

```mermaid
flowchart LR
    C[Cliente PWA<br/>Ionic + Angular, Capacitor] -->|archivos estáticos| H[Cloudflare Workers<br/>hosting estático]
    C -->|autenticación y datos| S[(Supabase<br/>Auth + Postgres)]
    C -->|consulta de referencias| P[PubMed]
```

- **Cliente:** aplicación web progresiva con Ionic y Angular, empaquetable para móvil con Capacitor.
  Concentra la interfaz y las reglas de entrenamiento.
- **Hosting:** Cloudflare Workers sirve solo archivos estáticos.
- **Sin servidor de aplicación propio:** el cliente conversa directamente con Supabase.
- **Datos:** Supabase aporta autenticación y Postgres, con aislamiento de los datos por usuario
  en la propia base.
- **Referencias científicas:** el cliente consulta PubMed para respaldar las recomendaciones.

## Motor de entrenamiento

El motor es determinista y se basa en reglas verificables, no en plantillas genéricas.
Las restricciones de salud nunca se relajan para que una rutina "salga". El flujo, a alto nivel:

1. Perfil de la persona: objetivo, nivel, disponibilidad, equipo y restricciones de salud.
2. Generación de la rutina.
3. Validación de seguridad, compartida entre el generador y el creador manual de rutinas.
4. Sesión de entrenamiento.
5. Evaluación tras cada ejercicio.
6. Adaptación de las sesiones futuras y progresión.
7. Informe semanal.

## Funcionamiento sin conexión

La rutina activa está disponible sin red. Los entrenamientos terminados sin conexión quedan en una
cola y se sincronizan al recuperarla. La aplicación avisa cuando hay una versión nueva.

## Calidad

- Pruebas automatizadas unitarias y de extremo a extremo.
- Análisis estático y de seguridad.
- Integración y despliegue continuos, con revisión previa a cada publicación.

---

Uso privado. Todos los derechos reservados.
