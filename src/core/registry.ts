import type {
  AuditRule,
  ContractTargetCompiler,
  DeepAuditProvider,
  LanguageParserAdapter,
  SupplyChainProvider,
} from './types';

export interface Registry<T extends { id: string }> {
  readonly kind: string;
  register(item: T): void;
  get(id: string): T | undefined;
  list(): T[];
  has(id: string): boolean;
}

/** 声明式注册中心：所有插件通过它挂载，UI 只消费 list()。 */
export function createRegistry<T extends { id: string }>(kind: string): Registry<T> {
  const items = new Map<string, T>();
  return {
    kind,
    register(item) {
      if (items.has(item.id)) {
        throw new Error(`${kind} 插件 ID 重复：${item.id}`);
      }
      items.set(item.id, item);
    },
    get(id) {
      return items.get(id);
    },
    list() {
      return [...items.values()];
    },
    has(id) {
      return items.has(id);
    },
  };
}

export const parserRegistry = createRegistry<LanguageParserAdapter>('parser');
export const ruleRegistry = createRegistry<AuditRule>('audit-rule');
export const supplyChainRegistry = createRegistry<SupplyChainProvider>('supply-chain');
export const deepAuditRegistry = createRegistry<DeepAuditProvider>('deep-audit');
export const contractTargetRegistry = createRegistry<ContractTargetCompiler>('contract-target');
