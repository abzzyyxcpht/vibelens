/**
 * 码镜标记：半镜 / 半光圈。
 * 右侧实心镜面与左侧光圈叶片共享一个光学圆；钴蓝焦点是唯一的强调色。
 */
export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 64 64" fill="none">
        <circle className="bm-ring" cx="32" cy="32" r="25" />
        <path className="bm-half" d="M32 7a25 25 0 0 1 0 50Z" />
        <path className="bm-blades" d="M32 7 40.5 29.5M9.5 18 28 25M9.5 46 28 39M32 57 25 35" />
        <circle className="bm-glint" cx="44" cy="18" r="3" />
      </svg>
    </span>
  );
}
