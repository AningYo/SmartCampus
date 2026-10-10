// Static, decorative SVGs. Inline vectors avoid image-fetch flashes on selection.
// Colours inherit the approved tokens; no scripts, external assets or animation.
const scenes = {
  badminton: `<path fill="var(--ds-brand-soft)" d="M35 51Q45 20 101 29T224 35Q260 57 246 112T174 154Q99 166 48 125T35 51Z"/>
    <ellipse cx="141" cy="158" rx="110" ry="9" fill="var(--ds-border)" opacity=".45"/>
    <path d="m34 117 101-49 112 51-101 47Z" fill="var(--ds-brand-soft)" stroke="var(--ds-pixel-color)"/>
    <g fill="none" stroke="var(--ds-surface)" stroke-width="2"><path d="m50 117 86-41 96 43-86 39Z"/><path d="m92 97 98 43M91 137l95-41M136 77l10 81"/></g>
    <path d="m100 89 105 47M101 87v30m104 17v17" fill="none" stroke="var(--ds-pixel-color)" stroke-width="2"/>
    <path d="m101 89 104 45v12l-104-45Z" fill="var(--ds-surface)" opacity=".85"/>
    <g transform="rotate(-25 75 70)"><rect x="70" y="88" width="10" height="48" rx="5" fill="var(--ds-brand-primary)"/>
    <ellipse cx="75" cy="61" rx="25" ry="32" fill="var(--ds-surface)" stroke="var(--ds-brand-primary)" stroke-width="3"/>
    <g stroke="var(--ds-pixel-color)" stroke-width="1" opacity=".65"><path d="M62 37v48m9-54v60m9-60v60m9-54v48M54 47h42M51 57h48M51 67h48M54 77h42"/></g></g>
    <g transform="rotate(20 190 68)"><path d="m171 32 40 6-15 34-14-2Z" fill="var(--ds-surface)" stroke="var(--ds-pixel-color)" stroke-width="1.5"/>
    <path d="m179 34 7 35m3-33 2 33m10-32-7 34" fill="none" stroke="var(--ds-border)" stroke-width="2"/>
    <path d="m181 67 17 2-1 7q-10 12-17-2Z" fill="var(--ds-brand-primary)"/></g>`,
  discussion: `<path fill="var(--ds-brand-soft)" d="M29 69Q28 33 78 39T164 22Q221 11 244 52T246 119Q228 160 151 156T43 132Q25 110 29 69Z"/>
    <ellipse cx="141" cy="158" rx="107" ry="9" fill="var(--ds-border)" opacity=".45"/>
    <g fill="var(--ds-surface)" stroke="var(--ds-pixel-color)" stroke-width="2"><rect x="35" y="69" width="35" height="44" rx="10"/><rect x="220" y="71" width="30" height="43" rx="10"/></g>
    <g fill="none" stroke="var(--ds-pixel-color)" stroke-width="4" stroke-linecap="round"><path d="M42 113v32m21-32v32m163-31v30m17-30v30"/><path d="M37 115h33m150 0h29"/></g>
    <path d="m80 111-5 41m115-41 7 41" stroke="var(--ds-pixel-color)" stroke-width="6" stroke-linecap="round"/>
    <path d="m78 83 116-1 23 23H61Z" fill="var(--ds-surface)" stroke="var(--ds-pixel-color)" stroke-width="2"/>
    <path d="M62 106h154v7H62Z" fill="var(--ds-pixel-color)" opacity=".55"/>
    <path d="m103 82 30-5 21 15-30 6Z" fill="var(--ds-brand-soft)" stroke="var(--ds-brand-primary)" stroke-width="1.5"/>
    <path d="m104 86 20 16 29-6v-5m-29 8v4" fill="none" stroke="var(--ds-pixel-color)" stroke-width="1.5"/>
    <path d="m170 84 10-3 9 10-10 3Z" fill="var(--ds-border)"/>
    <path d="M103 29h59q12 0 12 12v14q0 12-12 12h-30l-15 12V67h-14q-12 0-12-12V41q0-12 12-12Z" fill="var(--ds-surface)" stroke="var(--ds-pixel-color)" stroke-width="2"/>
    <g fill="var(--ds-brand-primary)"><circle cx="116" cy="48" r="3"/><circle cx="132" cy="48" r="3"/><circle cx="148" cy="48" r="3"/></g>
    <path d="M199 35h24q8 0 8 8v9q0 8-8 8h-6l-9 8v-8h-9q-8 0-8-8v-9q0-8 8-8Z" fill="var(--ds-brand-soft)" stroke="var(--ds-pixel-color)"/>`,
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
  return `<svg class="service-illustration-svg" data-illustration="${kind}" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 280 180" width="280" height="180" aria-hidden="true" focusable="false">${scenes[kind]}<g fill="var(--ds-pixel-color)" opacity=".45"><path d="M238 23h8v8h8v8h-16Z"/><rect x="30" y="36" width="5" height="5"/><rect x="23" y="45" width="3" height="3"/><rect x="256" y="113" width="4" height="4"/></g></svg>`;
}
