// Static timetable illustration, inheriting the approved palette and pixel accents.
export function learningIllustration() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 180" width="280" height="180" aria-hidden="true" focusable="false">
    <path fill="var(--ds-brand-soft)" d="M30 70Q35 25 86 29T182 24Q240 18 250 77T220 142Q177 161 105 153T30 115Z"/>
    <ellipse cx="141" cy="157" rx="104" ry="8" fill="var(--ds-border)" opacity=".45"/>
    <g transform="rotate(-5 140 92)">
      <rect x="48" y="34" width="184" height="119" rx="12" fill="var(--ds-surface)" stroke="var(--ds-pixel-color)" stroke-width="2"/>
      <path d="M49 65h182" stroke="var(--ds-border)" stroke-width="2"/>
      <path d="M78 25v18m125-18v18" stroke="var(--ds-brand-primary)" stroke-width="4" stroke-linecap="round"/>
      <path d="M92 76v62m42-62v62m42-62v62M63 98h154M63 122h154" stroke="var(--ds-border)" stroke-width="1.5"/>
      <g fill="var(--ds-brand-soft)"><rect x="99" y="79" width="28" height="13" rx="3"/><rect x="141" y="103" width="28" height="13" rx="3"/><rect x="183" y="127" width="28" height="13" rx="3"/></g>
      <g stroke="var(--ds-pixel-color)" stroke-width="2" stroke-linecap="round"><path d="M64 86h20m58 0h19m23 24h21m-140 0h18m17 23h21"/></g>
      <path d="M101 133h24" stroke="var(--ds-brand-primary)" stroke-width="3" stroke-linecap="round"/>
      <rect x="115" y="47" width="50" height="5" rx="2.5" fill="var(--ds-pixel-color)" opacity=".65"/>
    </g>
    <g fill="var(--ds-pixel-color)" opacity=".45"><path d="M32 35h8v8h8v8H32Z"/><rect x="24" y="55" width="4" height="4"/><rect x="246" y="48" width="5" height="5"/><rect x="251" y="116" width="3" height="3"/></g>
  </svg>`;
}
