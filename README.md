# Avanza (Dinovance Gym)

Aplicación de entrenamiento con rutinas que se adaptan a cada persona: a su objetivo, su nivel, su
equipo y su estado de salud. La seguridad va primero: ninguna rutina se entrega si no pasa la
validación.

## Funcionalidades

### Rutinas a tu medida

- Rutinas personalizadas según objetivo, nivel, días disponibles y equipo.
- Validación de seguridad que considera lesiones, embarazo y equipo disponible.
- Creador de rutinas por pasos, con la misma validación que el generador.
- Ejercicios propios con hasta 3 fotos desde la cámara o la galería.
- Biblioteca de plantillas y glosario de ejercicios.

### Entrenamiento guiado

- Movilidad paso a paso antes de empezar.
- Descanso entre series y entre ejercicios.
- Series hechas siempre a la vista.
- Aviso de descanso incluso con la app en segundo plano.
- Evaluación al terminar cada ejercicio.

### Progreso y adaptación

- Adaptación de las sesiones siguientes según cómo te fue.
- Progresión semanal de cargas y repeticiones.
- Análisis semanal «Esta semana».
- Historial, medidas y evolución.

### Comunidad y compañía

- Comunidad de rutinas con la evaluación «Recomendable para ti».
- Modo pareja para entrenar acompañado.

### Para todos los dispositivos

- Prueba la app sin crear una cuenta.
- Funciona sin conexión y sincroniza al recuperarla.
- PWA instalable y app para Android.
- Apariencia clara u oscura.

## Cómo funciona

Perfil → rutina → validación de seguridad → sesión → evaluación → adaptación → informe semanal.

El motor se basa en reglas verificables y en evidencia científica, no en plantillas genéricas. Las
restricciones de salud nunca se relajan para que una rutina «salga».

## Privacidad y seguridad

- Los datos de salud solo se usan con tu permiso, que puedes retirar cuando quieras.
- Cada persona ve únicamente lo suyo.
- En Android, la sesión se guarda cifrada.
- Sin publicidad ni rastreadores.
- Puedes exportar tus datos y borrar tu cuenta.

Más detalle en la [Política de privacidad](docs/POLITICA-PRIVACIDAD.md). Para reportar una
vulnerabilidad, mira [SECURITY.md](SECURITY.md).

## Tecnologías

Ionic, Angular, Capacitor, TypeScript y PostgreSQL con aislamiento de datos por persona.

## Calidad

- Pruebas unitarias y de extremo a extremo.
- Pruebas de propiedades sobre el generador de rutinas.
- Accesibilidad según WCAG 2.2 AA.
- Análisis estático y de seguridad continuo.

## Instalación

- **Web (PWA):** abre [avanza.dinovance.cl](https://avanza.dinovance.cl) y, si tu navegador lo
  ofrece, instálala en la pantalla de inicio.
- **Android:** descarga la APK desde la sección [Releases](../../releases).

## Desarrollo local

Requiere Node.js y npm.

```bash
npm ci
npm start
npm run test:unit
npm run test:e2e
```

## Créditos y licencias

- Catálogo de ejercicios basado en [free-exercise-db](https://github.com/yuhonas/free-exercise-db)
  (dominio público, Unlicense), con imágenes servidas desde ese repositorio.
- Referencias científicas consultadas en [PubMed](https://pubmed.ncbi.nlm.nih.gov/).
- Tipografías Atkinson Hyperlegible y Barlow Condensed, bajo SIL Open Font License 1.1.

---

Uso privado. Todos los derechos reservados. No se aceptan contribuciones, pero sí reportes de
seguridad: ver [SECURITY.md](SECURITY.md).
