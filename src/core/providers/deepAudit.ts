import type { DeepAuditProvider } from '../types';

/** 未配置代理时的静默降级实现：Layer 0 不受影响。 */
export const nullDeepAuditProvider: DeepAuditProvider = {
  id: 'deep.null',
  label: '未接入深诊代理',
  requiresNetwork: true,
  async available() {
    return false;
  },
  async audit() {
    throw new Error('未配置深诊代理端点：确定性引擎不受影响');
  },
};
