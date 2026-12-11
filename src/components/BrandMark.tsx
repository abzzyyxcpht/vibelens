/**
 * 码镜标记「折光界面 / Refraction Interface」。
 *
 * 构成（64 网格）：
 * 1. 镜筒环 —— 1 枚 2.5px 圆环，代表镜片、观察窗与光学仪器。
 * 2. 折光界面 —— 一条穿过圆心的 45° 界面线，把镜片分成「实心」与「留白」两半；
 *    实心的一半代表被照亮的代码结构，留白的一半代表尚未被看见的部分。
 * 3. 钴蓝焦点 —— 落在界面上的菱形，是光学的焦点，也是代码节点与修改锚点。
 *
 * 单色版本同样成立：环、界面与实心半圆同色，只有焦点保留品牌蓝。
 * 16px 下仍能读出「圆 + 斜切 + 焦点」，不依赖渐变或细节刻度。
 */
export function BrandMark() {
  return (
    <span className="brand-mark" aria-hidden="true">
      <svg viewBox="0 0 64 64" fill="none">
        <circle className="bm-ring" cx="32" cy="32" r="26" />
        <path
          className="bm-segment"
          d="M18.4 45.6 L45.6 18.4 A26 26 0 0 0 18.4 45.6 Z"
        />
        <path className="bm-focus" d="M32 26.5 37.5 32 32 37.5 26.5 32Z" />
      </svg>
    </span>
  );
}
