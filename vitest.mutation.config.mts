import { defineConfig } from 'vitest/config';

// Configuración usada solo por Stryker (`npm run test:mutation`): ejecuta con Vitest
// directo, sin el builder de Angular, las specs de los módulos puros del motor.
export default defineConfig({
  test: {
    globals: true,
    environment: 'node',
    include: [
      'src/app/core/{prescription,safety,adaptation,planning,engine}/**/*.spec.ts',
    ],
    testTimeout: 60_000,
  },
});
