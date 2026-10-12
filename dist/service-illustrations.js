// Static, decorative SVGs. Inline vectors avoid image-fetch flashes on selection.
// Colours inherit the approved tokens; no scripts, external assets or animation.
const scenes = {
  badminton: `<g transform="scale(5)" shape-rendering="crispEdges">
    <path fill="var(--ds-brand-soft)" d="M6 10h6V6h30v4h8v18h-6v4H12v-4H6Z"/>
    <path fill="var(--ds-pixel-color)" opacity=".14" d="M10 32h36v2H10Z"/>
    <path fill="var(--ds-pixel-color)" d="M10 24h36v8H10Z"/>
    <path fill="var(--ds-brand-soft)" d="M12 25h32v5H12Z"/>
    <path fill="var(--ds-surface)" d="M12 27h32v1H12Zm16-2h1v5h-1Z"/>
    <path fill="var(--ds-brand-primary)" d="M12 5h8v2h2v12h-2v2h-8v-2h-2V7h2Zm3 16h3v10h-3Z"/>
    <path fill="var(--ds-surface)" d="M13 8h6v1h1v8h-1v1h-6v-1h-1V9h1Z"/>
    <path fill="var(--ds-brand-soft)" d="M14 10h4v6h-4Z"/>
    <path fill="var(--ds-pixel-color)" d="M37 5h10v2h-1v8h-2v3h-5v-3h-2Z"/>
    <path fill="var(--ds-surface)" d="M38 6h8v2h-1v6h-2v2h-3v-2h-1V8h-1Z"/>
    <path fill="var(--ds-brand-primary)" d="M39 16h5v3h-1v1h-3v-1h-1Z"/>
  </g>`,
  discussion: `<g transform="scale(5)" shape-rendering="crispEdges">
    <path fill="var(--ds-brand-soft)" d="M6 10h8V6h28v4h8v18h-6v4H12v-4H6Z"/>
    <path fill="var(--ds-pixel-color)" opacity=".14" d="M8 32h40v2H8Z"/>
    <path fill="var(--ds-pixel-color)" d="M18 4h20v2h2v9h-2v2h-8v3h-4v-3h-8v-2h-2V6h2Z"/>
    <path fill="var(--ds-surface)" d="M18 6h20v9H28v3h-2v-3h-8Z"/>
    <path fill="var(--ds-brand-primary)" d="M22 9h12v2H22Z"/>
    <path fill="var(--ds-pixel-color)" d="M6 17h8v10h-2v5h-2v-5H8v5H6Zm36 0h8v15h-2v-5h-2v5h-2v-5h-2Z"/>
    <path fill="var(--ds-surface)" d="M8 19h4v5H8Zm36 0h4v5h-4Z"/>
    <path fill="var(--ds-pixel-color)" d="M16 21h24v2h2v4h-6v5h-2v-5H22v5h-2v-5h-6v-4h2Z"/>
    <path fill="var(--ds-surface)" d="M16 23h24v2H16Z"/>
    <path fill="var(--ds-brand-primary)" d="M21 20h7v2h-7Z"/>
    <path fill="var(--ds-brand-soft)" d="M30 20h5v2h-5Z"/>
  </g>`,
  repair: `<path fill="var(--ds-brand-soft)" d="M32 59Q42 22 94 29T192 28Q244 25 249 77T223 140Q188 161 117 155T39 126Q19 95 32 59Z"/>
    <ellipse cx="141" cy="158" rx="108" ry="9" fill="var(--ds-border)" opacity=".45"/>
    <rect x="41" y="54" width="39" height="44" rx="5" fill="var(--ds-surface)" stroke="var(--ds-pixel-color)" stroke-width="2"/>
    <path d="M60 55v42M42 76h37" stroke="var(--ds-border)" stroke-width="2"/>
    <rect x="104" y="34" width="88" height="34" rx="9" fill="var(--ds-surface)" stroke="var(--ds-pixel-color)" stroke-width="2"/>
    <path d="M115 53h65m-59 7h53" stroke="var(--ds-pixel-color)" stroke-width="2" stroke-linecap="round"/><circle cx="180" cy="43" r="2" fill="var(--ds-brand-primary)"/>
    <path d="M117 77v8m17-8v8m17-8v8" stroke="var(--ds-pixel-color)" stroke-width="2" stroke-linecap="round" opacity=".55"/>
    <rect x="46" y="101" width="114" height="38" rx="7" fill="var(--ds-brand-soft)" stroke="var(--ds-pixel-color)" stroke-width="2"/>
    <rect x="51" y="106" width="36" height="16" rx="5" fill="var(--ds-surface)"/>
    <path d="M46 130h114m-69-29v28M51 141v12m103-12v12" stroke="var(--ds-pixel-color)" stroke-width="3" stroke-linecap="round"/>
    <g transform="rotate(20 210 100)"><path d="M206 54q-17 8-8 24l5 6v52q0 10 8 10t8-10V84l5-6q9-16-8-24v17l-10 1Z" fill="var(--ds-surface)" stroke="var(--ds-brand-primary)" stroke-width="2"/><circle cx="211" cy="136" r="3" fill="var(--ds-brand-soft)" stroke="var(--ds-pixel-color)"/></g>
    <g transform="rotate(-23 179 121)"><path d="M179 100V77" stroke="var(--ds-pixel-color)" stroke-width="3"/><rect x="173" y="101" width="12" height="40" rx="5" fill="var(--ds-brand-primary)"/></g>`
};

export function serviceIllustration(kind) {
  if (!Object.hasOwn(scenes,kind)) throw new Error('Unknown service illustration');
  return `<svg class="service-illustration-svg" data-illustration="${kind}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 180" width="280" height="180" ${kind==='repair'?'':'shape-rendering="crispEdges"'} aria-hidden="true" focusable="false">${scenes[kind]}${kind==='repair'?'<g fill="var(--ds-pixel-color)" opacity=".45"><path d="M238 23h8v8h8v8h-16Z"/><rect x="30" y="36" width="5" height="5"/><rect x="23" y="45" width="3" height="3"/><rect x="256" y="113" width="4" height="4"/></g>':''}</svg>`;
}
