import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'cl.dinovance.gym',
  appName: 'Dinovance Gym',
  webDir: 'www',
  // Sin <access origin="*"/> en res/xml/config.xml (cap sync lo genera): no hay plugins Cordova que lo necesiten.
  cordova: { accessOrigins: [] },
};

export default config;
