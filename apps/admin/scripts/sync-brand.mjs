// Copia los tokens y el logo de packages/brand (fuente de verdad) a esta app. Se corre antes de dev y build.
import { copyFileSync, existsSync } from 'node:fs';

const src = new URL('../../../packages/brand/', import.meta.url);
const dst = new URL('../', import.meta.url);
if (!existsSync(src)) {
  console.log('packages/brand no está (build aislado): se usan los archivos ya copiados.');
  process.exit(0);
}
copyFileSync(new URL('tokens.css', src), new URL('app/tokens.css', dst));
copyFileSync(new URL('logo_mise.svg', src), new URL('public/logo_mise.svg', dst));
console.log('tokens.css y logo_mise.svg al día.');
