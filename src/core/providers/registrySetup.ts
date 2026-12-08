import { contractTargetRegistry, deepAuditRegistry, supplyChainRegistry } from '../registry';
import { nullDeepAuditProvider } from './deepAudit';
import { depsDevProvider, npmRegistryProvider, osvProvider } from './supplyChain';
import { proxyDeepAuditProvider } from '../deepAudit/client';
import { traeSoloCompiler } from '../compiler/traeSolo';

let registered = false;

export function ensureProvidersRegistered(): void {
  if (registered) return;
  for (const provider of [npmRegistryProvider, osvProvider, depsDevProvider]) {
    if (!supplyChainRegistry.has(provider.id)) supplyChainRegistry.register(provider);
  }
  if (!deepAuditRegistry.has(nullDeepAuditProvider.id)) deepAuditRegistry.register(nullDeepAuditProvider);
  if (!deepAuditRegistry.has(proxyDeepAuditProvider.id)) deepAuditRegistry.register(proxyDeepAuditProvider);
  if (!contractTargetRegistry.has(traeSoloCompiler.id)) contractTargetRegistry.register(traeSoloCompiler);
  registered = true;
}
