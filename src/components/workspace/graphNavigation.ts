export type ArrowDirection = 'ArrowUp' | 'ArrowDown' | 'ArrowLeft' | 'ArrowRight';

interface Position {
  x: number;
  y: number;
  node: { id: string };
}

/** Vertical navigation remains in the same layer. Horizontal navigation chooses the nearest row in the next occupied layer. */
export function adjacentNode(nodes: Position[], current: Position, key: ArrowDirection): string | undefined {
  const vertical = key === 'ArrowUp' || key === 'ArrowDown';
  const sign = key === 'ArrowDown' || key === 'ArrowRight' ? 1 : -1;
  let nearest: Position | undefined;
  let nearestForward = Infinity;
  let nearestSideways = Infinity;
  for (const item of nodes) {
    const dx = item.x - current.x;
    const dy = item.y - current.y;
    const forward = (vertical ? dy : dx) * sign;
    const sideways = vertical ? Math.abs(dx) : Math.abs(dy);
    if (forward <= 0 || (vertical && sideways !== 0)) continue;
    if (forward < nearestForward || (forward === nearestForward && sideways < nearestSideways)) {
      nearest = item;
      nearestForward = forward;
      nearestSideways = sideways;
    }
  }
  return nearest?.node.id;
}
