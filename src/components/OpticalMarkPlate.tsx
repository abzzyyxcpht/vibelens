/** Landing artwork expands the existing VibeLens refraction mark into optical sections. */
export function OpticalMarkPlate() {
  return (
    <svg className="optical-plate" viewBox="0 0 570 330" aria-hidden="true" focusable="false">
      <defs>
        <pattern id="plate-grid" width="25" height="25" patternUnits="userSpaceOnUse">
          <circle cx="1" cy="1" r=".85" fill="var(--scope-ink-3)" opacity=".38" />
        </pattern>
        <linearGradient id="plate-glass" x2="1" y2=".35" gradientUnits="objectBoundingBox">
          <stop stopColor="var(--scope-accent)" stopOpacity=".55" />
          <stop offset=".48" stopColor="var(--scope-accent)" stopOpacity=".04" />
          <stop offset="1" stopColor="var(--scope-ink)" stopOpacity=".26" />
        </linearGradient>
      </defs>
      <rect width="570" height="330" fill="var(--scope-bg-2)" />
      <rect width="570" height="330" fill="url(#plate-grid)" />
      <g transform="translate(282 167) rotate(-17)">
        <path d="M-280 0H278" fill="none" stroke="var(--scope-copper)" strokeDasharray="6 5" opacity=".8" />
        {[-99, -12, 75].map((x, index) => (
          <g key={x} transform={`translate(${x} 0) skewY(-12) scale(.57 1)`}>
            <circle r="117" cx="6" fill="var(--scope-node)" stroke="var(--scope-ink-3)" />
            <circle r="117" fill="url(#plate-glass)" stroke="var(--scope-ink)" strokeWidth="1.6" />
            <circle
              r="109"
              fill="none"
              stroke="var(--scope-ink-2)"
              strokeDasharray={index === 0 ? '1 5' : undefined}
            />
            <circle r="91" fill="none" stroke="var(--scope-accent)" />
            {index === 2 && (
              <g
                transform="scale(3.1) translate(-32 -32)"
                stroke="var(--scope-ink)"
                strokeWidth=".7"
                fill="none"
                strokeLinecap="round"
              >
                <circle cx="32" cy="32" r="25" />
                <path
                  d="M18.4 45.6 45.6 18.4 A26 26 0 0 0 18.4 45.6Z"
                  fill="var(--scope-ink)"
                  fillOpacity=".2"
                />
                <path
                  d="M32 26.5 37.5 32 32 37.5 26.5 32Z"
                  fill="var(--scope-accent)"
                  stroke="var(--scope-accent)"
                />
              </g>
            )}
          </g>
        ))}
        <path
          d="M-264 -22 -100 -43 -10 -28 75 -13 249 0 75 13 -10 28 -100 43 -264 22"
          fill="none"
          stroke="var(--scope-accent)"
          strokeWidth="1.3"
        />
      </g>
      <g stroke="var(--scope-ink-2)" fill="none">
        <path d="M16 34V16h18m502 0h18v18M16 296v18h18m502 0h18v-18" />
      </g>
      <g stroke="var(--scope-copper)" strokeWidth="1" opacity=".55">
        <path d="M96 310v-5m42 5v-8m42 8v-5m42 5v-5m42 5v-8m42 8v-5m42 5v-5m42 5v-8m42 8v-5m42 5v-5" />
      </g>
    </svg>
  );
}
