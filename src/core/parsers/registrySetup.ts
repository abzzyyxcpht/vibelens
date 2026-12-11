import { parserRegistry } from '../registry';
import type { LanguageParserAdapter } from '../types';
import { cssAdapter, genericAdapter, goAdapter, htmlAdapter, jsTsAdapter, pythonAdapter, vueAdapter } from './adapters';

const ADAPTERS: LanguageParserAdapter[] = [
  jsTsAdapter,
  vueAdapter,
  pythonAdapter,
  goAdapter,
  cssAdapter,
  htmlAdapter,
  genericAdapter,
];

let registered = false;

export function ensureParsersRegistered(): void {
  if (registered) return;
  for (const adapter of ADAPTERS) {
    if (!parserRegistry.has(adapter.id)) parserRegistry.register(adapter);
  }
  registered = true;
}

export { cssAdapter, genericAdapter, goAdapter, htmlAdapter, jsTsAdapter, pythonAdapter, vueAdapter };
