import type { PackageEvidencePatch, PackageQuery, SupplyChainProvider } from '../types';
import { lookupDepsDev } from '../supply/depsdev';
import { lookupNpmRegistry } from '../supply/npm';
import { queryOsvBatch } from '../supply/osv';

function patchFor(
  patches: Map<string, PackageEvidencePatch>,
  query: PackageQuery,
): PackageEvidencePatch {
  return patches.get(`${query.ecosystem}:${query.name}`) ?? { sources: ['osv.dev'] };
}

export const osvProvider: SupplyChainProvider = {
  id: 'supply.osv',
  label: 'Google OSV.dev',
  requiresNetwork: true,
  supports() {
    return true;
  },
  lookupBatch: queryOsvBatch,
  async lookupPackage(query) {
    return patchFor(await queryOsvBatch([query]), query);
  },
};

export const npmRegistryProvider: SupplyChainProvider = {
  id: 'supply.npm-registry',
  label: 'npm Registry',
  requiresNetwork: true,
  supports(query) {
    return query.ecosystem === 'npm';
  },
  lookupPackage: lookupNpmRegistry,
};

export const depsDevProvider: SupplyChainProvider = {
  id: 'supply.deps-dev',
  label: 'Google deps.dev',
  requiresNetwork: true,
  supports() {
    return true;
  },
  lookupPackage: lookupDepsDev,
};
