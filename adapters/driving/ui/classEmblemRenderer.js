import { PLAYER_CLASSES } from '../../../domain/entities/player.js';

// Emblemas de classe em SVG (viewBox 32×32, legíveis a ~28px). Linguagem
// comum: corpo dourado em degradê, contorno marrom de 1.6, cantos
// arredondados e UM detalhe na cor da classe (PLAYER_CLASSES[..].color).
// Sem classe escolhida → escudo dourado neutro.

const INK = '#2B1A0B';
let _seq = 0; // ids únicos pros degradês — vários emblemas na mesma página

function _gold(id) {
  return `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="1">
      <stop offset="0" stop-color="#FCE6A4"/><stop offset=".55" stop-color="#E6A845"/><stop offset="1" stop-color="#B8752A"/>
    </linearGradient>`;
}

// Estrela de 4 pontas centrada em (cx,cy) — motivo comum a chapéu e escudo.
function _star(cx, cy, r, fill) {
  const k = r * 0.32;
  return `<path d="M${cx} ${cy - r} L${cx + k} ${cy - k} L${cx + r} ${cy} L${cx + k} ${cy + k} L${cx} ${cy + r} L${cx - k} ${cy + k} L${cx - r} ${cy} L${cx - k} ${cy - k} Z" fill="${fill}" stroke-width="1"/>`;
}

const SHAPES = {
  mago: (g, accent) => `
    <ellipse cx="16" cy="25.6" rx="14" ry="4" fill="url(#${g})"/>
    <path d="M8.8 24.6 L13.8 8.4 Q15.9 1.8 24.4 3.6 Q18.6 6 18.4 11 L23.2 24.6 Z" fill="url(#${g})"/>
    <path d="M10 20.6 L21.8 20.6 L23.2 24.6 L8.8 24.6 Z" fill="${accent}"/>
    ${_star(16.2, 14.6, 3.6, '#FFF4D2')}`,
  guerreiro: (g, accent) => `
    <g transform="rotate(45 16 16)">
      <path d="M16 0.6 L19.4 4.4 L19.4 18.6 L12.6 18.6 L12.6 4.4 Z" fill="url(#${g})"/>
      <path d="M16 5.4 V16.2" stroke-width="1.1" opacity=".5"/>
      <rect x="7" y="18.6" width="18" height="3.8" rx="1.9" fill="url(#${g})"/>
      <rect x="14" y="22.4" width="4" height="5.6" rx="1" fill="${accent}"/>
      <circle cx="16" cy="29.6" r="2.4" fill="${accent}"/>
    </g>`,
  arqueiro: (g, accent) => `
    <path d="M10.6 4.2 Q30 16 10.6 27.8" fill="none" stroke-width="6.4"/>
    <path d="M10.6 4.2 Q30 16 10.6 27.8" fill="none" stroke="url(#${g})" stroke-width="3.4"/>
    <path d="M10.6 4.2 V27.8" fill="none" stroke-width="1.1"/>
    <rect x="4" y="14.6" width="22" height="2.8" rx="1.4" fill="url(#${g})"/>
    <path d="M31 16 L25 12.2 L25 19.8 Z" fill="url(#${g})"/>
    <path d="M1.4 10.4 L5.6 10.4 L9.2 14.6 L5 14.6 Z" fill="${accent}"/>
    <path d="M1.4 21.6 L5.6 21.6 L9.2 17.4 L5 17.4 Z" fill="${accent}"/>
    <rect x="18.5" y="13.4" width="3.6" height="5.2" rx="1" fill="${accent}"/>`,
  neutro: g => `
    <path d="M16 2.2 L27.8 6 V15 C27.8 22.2 22.8 27 16 29.8 C9.2 27 4.2 22.2 4.2 15 V6 Z" fill="url(#${g})"/>
    <path d="M16 6 L24.2 8.7 V15 C24.2 20.2 20.9 23.8 16 26 C11.1 23.8 7.8 20.2 7.8 15 V8.7 Z" fill="none" stroke-width="1" opacity=".45"/>
    ${_star(16, 15.6, 5.2, '#FFF4D2')}`,
};

function _emblemSVG(playerClass, size) {
  const cls   = PLAYER_CLASSES[playerClass];
  const key   = cls && SHAPES[playerClass] ? playerClass : 'neutro';
  const g     = `emb-gold-${++_seq}`;
  const label = cls ? `Classe: ${cls.label}` : 'Classe ainda não escolhida';
  return `<svg class="class-emblem" width="${size}" height="${size}" viewBox="0 0 32 32" role="img" aria-label="${label}">
    <title>${label}</title>
    <defs>${_gold(g)}</defs>
    <g stroke="${INK}" stroke-width="1.6" stroke-linejoin="round" stroke-linecap="round">${SHAPES[key](g, cls?.color)}</g>
  </svg>`;
}

/**
 * Preenche todo elemento [data-class-emblem="<px>"] com o emblema da classe
 * do jogador (sidebar e cabeçalho de Configurações).
 * @param {{ getState }} ctx
 */
export function createClassEmblemRenderer({ getState }) {
  function render() {
    const { player } = getState();
    const playerClass = player?.hasChosenClass ? player.playerClass : null;
    document.querySelectorAll('[data-class-emblem]').forEach(el => {
      el.innerHTML = _emblemSVG(playerClass, Number(el.dataset.classEmblem) || 28);
    });
  }
  return { render };
}
