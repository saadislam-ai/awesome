/**
 * The Borderless Publishing mark ("Open Pages") in its small form (three
 * heavier lines), for small places on screen such as the top of the rail.
 * The outline is the one in the brand files; only its size changes here.
 */
export function BrandMark({ width = 26 }: { width?: number }) {
  return (
    <svg width={width} height={(width * 76) / 102} viewBox="1 15 102 76" aria-hidden="true" focusable="false">
      <path fill="#f7f3ea" d="M46 28Q26 15 3 18V78Q26 75 46 88C59.333 96.667 59.333 36.667 46 28Z" />
      <g fill="none" stroke="#c8963e" strokeWidth={11} strokeLinecap="round">
        <path d="M55 35Q65.5 26 79 25" />
        <path d="M55 54Q68.3 45 87 44" />
        <path d="M55 73Q71.1 64 95 63" />
      </g>
    </svg>
  );
}
