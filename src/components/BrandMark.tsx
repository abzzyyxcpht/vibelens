/**
 * 码镜标记：一枚被光轴切开的镜片。
 * 右半实心 / 左半留白，同心弧与蓝色焦点构成最小化的光学仪器语言。
 */
export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 32 32" fill="none">
        <circle className="bm-ring" cx="16" cy="16" r="12.1" />
        <path className="bm-half" d="M16 3.9a12.1 12.1 0 0 1 0 24.2Z" />
        <circle className="bm-inner" cx="16" cy="16" r="6.4" />
        <circle className="bm-orbit" cx="16" cy="16" r="9.4" />
        <path className="bm-ticks" d="M16 1.4v2.6M16 28v2.6M1.4 16h2.6M28 16h2.6" />
        <circle className="bm-glint" cx="21.7" cy="10.2" r="1.55" />
      </svg>
    </span>
  );
}
