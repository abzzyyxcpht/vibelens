/** Tarjan 强连通分量：返回确定的循环依赖集合。 */
export function findCycles(paths: string[], adjacency: Map<string, string[]>): string[][] {
  const sortedPaths = [...paths].sort();
  const indices = new Map<string, number>();
  const lowLinks = new Map<string, number>();
  const onStack = new Set<string>();
  const stack: string[] = [];
  const components: string[][] = [];
  let index = 0;

  const strongConnect = (node: string): void => {
    indices.set(node, index);
    lowLinks.set(node, index);
    index += 1;
    stack.push(node);
    onStack.add(node);

    for (const next of adjacency.get(node) ?? []) {
      if (!indices.has(next)) {
        strongConnect(next);
        lowLinks.set(node, Math.min(lowLinks.get(node) ?? 0, lowLinks.get(next) ?? 0));
      } else if (onStack.has(next)) {
        lowLinks.set(node, Math.min(lowLinks.get(node) ?? 0, indices.get(next) ?? 0));
      }
    }

    if (lowLinks.get(node) === indices.get(node)) {
      const component: string[] = [];
      while (stack.length > 0) {
        const current = stack.pop() as string;
        onStack.delete(current);
        component.push(current);
        if (current === node) break;
      }
      const isSelfLoop = component.length === 1 && (adjacency.get(component[0]) ?? []).includes(component[0]);
      if (component.length > 1 || isSelfLoop) {
        components.push(component.sort());
      }
    }
  };

  for (const path of sortedPaths) {
    if (!indices.has(path)) strongConnect(path);
  }

  return components.sort((a, b) => (a[0] ?? '').localeCompare(b[0] ?? ''));
}
