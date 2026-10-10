// Decorative inline SVG: same palette and sparse pixel accents as service scenes.
export function learningIllustration() {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 180" width="280" height="180" aria-hidden="true" focusable="false">
    <path fill="var(--ds-brand-soft)" d="M32 69Q36 26 86 30T182 24Q238 18 250 76T220 140Q176 163 104 153T32 114Z"/>
    <ellipse cx="142" cy="156" rx="107" ry="8" fill="var(--ds-border)" opacity=".45"/>
    <g transform="rotate(8 197 81)">
      <rect x="159" y="31" width="74" height="95" rx="9" fill="var(--ds-surface)" stroke="var(--ds-pixel-color)" stroke-width="2"/>
      <path d="M160 55h72" stroke="var(--ds-border)" stroke-width="2"/>
      <path d="M178 25v14m36-14v14" stroke="var(--ds-brand-primary)" stroke-width="4" stroke-linecap="round"/>
      <g fill="none" stroke="var(--ds-pixel-color)" stroke-width="2" stroke-linecap="round"><path d="m172 71 4 4 7-8m5 5h30m-46 15 4 4 7-8m5 5h30m-46 15h10m6 0h22"/></g>
    </g>
    <path d="m43 106 96 19 53-14-6 26-46 16-97-19Z" fill="var(--ds-brand-soft)" stroke="var(--ds-pixel-color)" stroke-width="2"/>
    <path d="M139 84Q105 62 48 78l-5 50q55-13 97 12 20-27 55-32l-4-49q-37 5-52 25Z" fill="var(--ds-surface)" stroke="var(--ds-pixel-color)" stroke-width="2" stroke-linejoin="round"/>
    <path d="m139 84 1 56m-81-50q35-6 62 7m-63 6q34-4 62 9m-63 0q30-2 61 10m32-25q12-13 30-18m-30 29q13-12 31-17" fill="none" stroke="var(--ds-border)" stroke-width="2" stroke-linecap="round"/>
    <path d="m143 91 10-8 1 22-6-1-5 5Z" fill="var(--ds-brand-primary)" opacity=".8"/>
    <g transform="rotate(24 216 127)"><rect x="211" y="99" width="10" height="44" rx="3" fill="var(--ds-brand-primary)"/><path d="m211 141 5 14 5-14Z" fill="var(--ds-surface)" stroke="var(--ds-pixel-color)"/><path d="m214 151 2 4 2-4Z" fill="var(--ds-pixel-color)"/></g>
    <g fill="var(--ds-pixel-color)" opacity=".45"><path d="M44 37h8v8h8v8H44Z"/><rect x="29" y="50" width="4" height="4"/><rect x="245" y="47" width="5" height="5"/><rect x="251" y="116" width="3" height="3"/></g>
  </svg>`;
}
