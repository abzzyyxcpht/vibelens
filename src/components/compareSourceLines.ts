export interface DiffLine {
  side: 'before' | 'after';
  number: number;
  text: string;
}

export function compareSourceLines(before: string, after: string) {
  const split = (text: string) => (text === '' ? [] : text.split(/\r?\n/));
  const old = split(before);
  const next = split(after);
  let first = 0;
  while (first < old.length && first < next.length && old[first] === next[first]) first++;
  let aEnd = old.length;
  let bEnd = next.length;
  while (aEnd > first && bEnd > first && old[aEnd - 1] === next[bEnd - 1]) {
    aEnd--;
    bEnd--;
  }
  const changes: DiffLine[] = [];
  const width = bEnd - first + 1;
  const height = aEnd - first + 1;
  // Bound alignment memory to 2 MiB; large change regions retain both exact source ranges.
  const coarse = width > 1 && height > 1 && width * height > 512 * 1024;
  const alignment = coarse ? null : new Uint32Array(width * height);
  if (alignment) {
    for (let i = height - 2; i >= 0; i--) {
      for (let j = width - 2; j >= 0; j--) {
        const pos = i * width + j;
        alignment[pos] =
          old[first + i] === next[first + j]
            ? alignment[pos + width + 1] + 1
            : Math.max(alignment[pos + width], alignment[pos + 1]);
      }
    }
  }
  let a = first;
  let b = first;
  while (a < aEnd || b < bEnd) {
    if (alignment && a < aEnd && b < bEnd && old[a] === next[b]) {
      a++;
      b++;
      continue;
    }
    const pos = (a - first) * width + (b - first);
    if (b >= bEnd || (a < aEnd && (!alignment || alignment[pos + width] >= alignment[pos + 1]))) {
      changes.push({ side: 'before', number: a + 1, text: old[a++] });
    } else {
      changes.push({ side: 'after', number: b + 1, text: next[b++] });
    }
  }
  return { changes, coarse };
}
