import sharp from 'sharp';

function escapeXml(unsafe) {
  if (!unsafe) return '';
  return String(unsafe)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hashString(str) {
  let hash = 0;
  const s = String(str || '');
  for (let i = 0; i < s.length; i++) {
    hash = (hash << 5) - hash + s.charCodeAt(i);
    hash |= 0;
  }
  return hash;
}

const FONT_SANS = `'Segoe UI', -apple-system, BlinkMacSystemFont, Arial, sans-serif`;
const FONT_MONO = `'JetBrains Mono', 'Cascadia Code', Consolas, monospace`;
const FONT_HANDWRITTEN = `'Segoe Print', 'Ink Free', 'Comic Sans MS', 'Caveat', cursive, sans-serif`;
const FONT_SERIF = `'Georgia', 'Cambria', 'Times New Roman', serif`;

/**
 * Clean word-wrapping helper for SVG text rendering
 */
function wrapText(text, maxCharsPerLine = 34, maxLines = 3) {
  if (!text) return [];
  const words = String(text).trim().split(/\s+/);
  const lines = [];
  let currentLine = '';

  for (let i = 0; i < words.length; i++) {
    const word = words[i];
    const candidate = currentLine ? `${currentLine} ${word}` : word;

    if (candidate.length <= maxCharsPerLine) {
      currentLine = candidate;
    } else {
      if (currentLine) {
        lines.push(currentLine);
      }
      currentLine = word;

      if (lines.length === maxLines - 1) {
        // Last line: pack remaining words up to maxCharsPerLine
        const remainingWords = words.slice(i);
        let lastLine = '';
        let overflow = false;
        for (const remWord of remainingWords) {
          const testLast = lastLine ? `${lastLine} ${remWord}` : remWord;
          if (testLast.length <= maxCharsPerLine) {
            lastLine = testLast;
          } else {
            overflow = true;
            break;
          }
        }
        if (overflow) {
          lastLine = lastLine.slice(0, Math.max(10, maxCharsPerLine - 3)).trim() + '...';
        }
        lines.push(lastLine);
        return lines;
      }
    }
  }

  if (currentLine && lines.length < maxLines) {
    lines.push(currentLine);
  }

  return lines;
}

function renderWrappedText({
  text,
  x,
  startY,
  lineSpacing = 24,
  maxCharsPerLine = 34,
  maxLines = 2,
  fill = '#F8FAFC',
  fontSize = 18,
  fontWeight = '700',
  font = FONT_SANS
}) {
  const lines = wrapText(text, maxCharsPerLine, maxLines);
  return lines.map((line, idx) => {
    const y = startY + idx * lineSpacing;
    return `<text x="${x}" y="${y}" fill="${fill}" font-family="${font}" font-weight="${fontWeight}" font-size="${fontSize}">${escapeXml(line)}</text>`;
  }).join('\n');
}

function highlightCodeLine(line, isLightBg = false) {
  const trimmed = line.trim();
  if (trimmed.startsWith('//') || trimmed.startsWith('--') || trimmed.startsWith('#')) {
    const commentColor = isLightBg ? '#DC2626' : '#64748B'; // Red pen on paper, slate on dark
    return `<tspan fill="${commentColor}" font-style="italic">${escapeXml(line)}</tspan>`;
  }

  const tokenRegex = /(\/\/[^\n]*|--[^\n]*)|("[^"\\]*(?:\\.[^"\\]*)*"|'[^'\\]*(?:\\.[^'\\]*)*'|`[^`\\]*(?:\\.[^`\\]*)*`)|(\b(?:const|let|var|function|async|await|return|if|else|try|catch|finally|throw|new|class|import|export|from|default|type|interface|extends|implements|SELECT|INSERT|UPDATE|DELETE|FROM|WHERE|JOIN|LEFT|RIGHT|INNER|ON|ORDER|BY|GROUP|LIMIT|INDEX|CREATE|TABLE|BEGIN|COMMIT|ROLLBACK|CASCADE|PRIMARY|KEY)\b)|(\b(?:true|false|null|undefined|nil)\b)|(\b\d+(?:\.\d+)?(?:ms|s|mb|gb|kb)?\b)|(\b[a-zA-Z0-9_$]+(?=\s*\())|(\b[A-Z][a-zA-Z0-9_$]*\b)|([^a-zA-Z0-9_$\s"'\`]+|\s+|[a-zA-Z0-9_$]+)/g;

  let result = '';
  let match;
  while ((match = tokenRegex.exec(line)) !== null) {
    const [full, comment, str, keyword, boolNull, number, func, typeIdent, other] = match;
    if (comment) {
      const commentColor = isLightBg ? '#DC2626' : '#64748B';
      result += `<tspan fill="${commentColor}" font-style="italic">${escapeXml(comment)}</tspan>`;
    } else if (str) {
      const strColor = isLightBg ? '#047857' : '#34D399';
      result += `<tspan fill="${strColor}">${escapeXml(str)}</tspan>`;
    } else if (keyword) {
      const kwColor = isLightBg ? '#1D4ED8' : '#C084FC';
      result += `<tspan fill="${kwColor}" font-weight="600">${escapeXml(keyword)}</tspan>`;
    } else if (boolNull) {
      const bnColor = isLightBg ? '#D97706' : '#F59E0B';
      result += `<tspan fill="${bnColor}">${escapeXml(boolNull)}</tspan>`;
    } else if (number) {
      const numColor = isLightBg ? '#B45309' : '#FBBF24';
      result += `<tspan fill="${numColor}">${escapeXml(number)}</tspan>`;
    } else if (func) {
      const fnColor = isLightBg ? '#0284C7' : '#38BDF8';
      result += `<tspan fill="${fnColor}">${escapeXml(func)}</tspan>`;
    } else if (typeIdent) {
      const typeColor = isLightBg ? '#2563EB' : '#60A5FA';
      result += `<tspan fill="${typeColor}">${escapeXml(typeIdent)}</tspan>`;
    } else {
      const otherColor = isLightBg ? '#0F172A' : '#CBD5E1';
      result += `<tspan fill="${otherColor}">${escapeXml(other)}</tspan>`;
    }
  }

  return result || escapeXml(line);
}

const THEMES = {
  indigo: {
    name: 'indigo',
    bg1: '#070A14',
    bg2: '#0D1426',
    cardBg: '#0F172A',
    cardBorder: '#1E293B',
    accent1: '#38BDF8',
    accent2: '#6366F1',
    glow1: '#1D4ED8',
    glow2: '#0E7490',
    badgeBg: 'rgba(56, 189, 248, 0.12)',
    badgeBorder: '#0284C7',
    badgeText: '#38BDF8',
    categoryLabel: 'SYSTEM ARCHITECTURE'
  },
  emerald: {
    name: 'emerald',
    bg1: '#040E0A',
    bg2: '#071E16',
    cardBg: '#092118',
    cardBorder: '#0E3A2B',
    accent1: '#10B981',
    accent2: '#14B8A6',
    glow1: '#065F46',
    glow2: '#047857',
    badgeBg: 'rgba(16, 185, 129, 0.12)',
    badgeBorder: '#059669',
    badgeText: '#34D399',
    categoryLabel: 'DATABASE PERFORMANCE'
  },
  violet: {
    name: 'violet',
    bg1: '#0A0716',
    bg2: '#160E2E',
    cardBg: '#1A1235',
    cardBorder: '#2E1E54',
    accent1: '#A855F7',
    accent2: '#EC4899',
    glow1: '#6B21A8',
    glow2: '#9D174D',
    badgeBg: 'rgba(168, 85, 247, 0.12)',
    badgeBorder: '#9333EA',
    badgeText: '#C084FC',
    categoryLabel: 'DISTRIBUTED SYSTEMS'
  },
  amber: {
    name: 'amber',
    bg1: '#0E0905',
    bg2: '#201509',
    cardBg: '#23180D',
    cardBorder: '#3E2816',
    accent1: '#F59E0B',
    accent2: '#F97316',
    glow1: '#B45309',
    glow2: '#C2410C',
    badgeBg: 'rgba(245, 158, 11, 0.12)',
    badgeBorder: '#D97706',
    badgeText: '#FBBF24',
    categoryLabel: 'BACKEND RESILIENCE'
  },
  cyan: {
    name: 'cyan',
    bg1: '#050D14',
    bg2: '#081D2A',
    cardBg: '#0D2636',
    cardBorder: '#143C54',
    accent1: '#06B6D4',
    accent2: '#3B82F6',
    glow1: '#0891B2',
    glow2: '#1D4ED8',
    badgeBg: 'rgba(6, 182, 212, 0.12)',
    badgeBorder: '#0891B2',
    badgeText: '#22D3EE',
    categoryLabel: 'API ARCHITECTURE'
  }
};

const STYLES = ['editorial'];

// ============================================================================
function renderEditorialStyle({
  width,
  height,
  activeTheme,
  effectiveType,
  cleanTitle,
  cleanSubtitle,
  categoryLabel,
  codeSnippet,
  language,
  comparison,
  formattedTakeaways,
  cleanAuthorName
}) {
  const palettes = [
    { bg: '#F7F1E8', ink: '#20251F', accent: '#E76F51', secondary: '#3A6B67', panel: '#FFFCF6' },
    { bg: '#EEF2FA', ink: '#20243A', accent: '#5B6CFF', secondary: '#E08A4F', panel: '#FCFDFF' },
    { bg: '#F5EFE7', ink: '#29231F', accent: '#B95E45', secondary: '#527C72', panel: '#FFFDF9' },
    { bg: '#EDF4F0', ink: '#18312C', accent: '#D6784D', secondary: '#357A70', panel: '#FBFEFC' }
  ];
  const palette = { ...palettes[Math.abs(hashString(cleanTitle + ':' + effectiveType)) % palettes.length] };
  if (activeTheme) palette.accent = activeTheme.accent1;
  const titleLines = wrapText(cleanTitle, 22, 3);
  const titleMarkup = titleLines.map((line, index) =>
    '<text x="68" y="' + (174 + index * 60) + '" fill="' + palette.ink + '" font-family="' + FONT_SERIF + '" font-size="51" font-weight="700">' + escapeXml(line) + '</text>'
  ).join('\n');
  const subtitleLines = wrapText(cleanSubtitle || 'A practical idea for building better software.', 40, 2);
  const subtitleMarkup = subtitleLines.map((line, index) =>
    '<text x="70" y="' + (390 + index * 27) + '" fill="#58605A" font-family="' + FONT_SANS + '" font-size="19" font-weight="500">' + escapeXml(line) + '</text>'
  ).join('\n');

  let visualContent = '';
  if (effectiveType === 'code' && codeSnippet) {
    const lines = String(codeSnippet).split(/\r?\n/).slice(0, 7).map(line => line.length > 34 ? line.slice(0, 31) + '…' : line);
    visualContent = [
      '<rect x="688" y="104" width="445" height="410" rx="24" fill="' + palette.panel + '" stroke="#E7E0D5" stroke-width="2"/>',
      '<rect x="688" y="104" width="445" height="57" rx="24" fill="' + palette.ink + '"/>',
      '<rect x="688" y="138" width="445" height="23" fill="' + palette.ink + '"/>',
      '<circle cx="721" cy="133" r="6" fill="' + palette.accent + '"/>',
      '<circle cx="743" cy="133" r="6" fill="#E8B35D"/>',
      '<circle cx="765" cy="133" r="6" fill="#79A89B"/>',
      '<text x="800" y="138" fill="#F8F4ED" font-family="' + FONT_MONO + '" font-size="14">' + escapeXml(String(language || 'CODE').toUpperCase()) + '</text>',
      lines.map((line, index) =>
        '<text x="719" y="' + (205 + index * 39) + '" fill="#9A9C98" font-family="' + FONT_MONO + '" font-size="13">' + String(index + 1).padStart(2, '0') + '</text>' +
        '<text x="756" y="' + (205 + index * 39) + '" font-family="' + FONT_MONO + '" font-size="16">' + highlightCodeLine(line, true) + '</text>'
      ).join('\n')
    ].join('\n');
  } else if (effectiveType === 'benchmark') {
    const beforeText = String(comparison?.beforeText || 'Current approach').slice(0, 68);
    const afterText = String(comparison?.afterText || 'Improved approach').slice(0, 68);
    const beforeLines = wrapText(beforeText, 12, 3);
    const afterLines = wrapText(afterText, 12, 3);
    visualContent = [
      '<rect x="683" y="112" width="212" height="374" rx="24" fill="' + palette.panel + '" stroke="#E7E0D5" stroke-width="2"/>',
      '<rect x="925" y="112" width="212" height="374" rx="24" fill="' + palette.ink + '"/>',
      '<text x="713" y="157" fill="#73796F" font-family="' + FONT_SANS + '" font-size="14" font-weight="800" letter-spacing="1.4">' + escapeXml(String(comparison?.beforeLabel || 'BEFORE').toUpperCase()) + '</text>',
      '<text x="955" y="157" fill="' + palette.accent + '" font-family="' + FONT_SANS + '" font-size="14" font-weight="800" letter-spacing="1.4">' + escapeXml(String(comparison?.afterLabel || 'AFTER').toUpperCase()) + '</text>',
      beforeLines.map((line, index) => '<text x="713" y="' + (225 + index * 31) + '" fill="' + palette.ink + '" font-family="' + FONT_SERIF + '" font-size="22" font-weight="700">' + escapeXml(line) + '</text>').join('\n'),
      afterLines.map((line, index) => '<text x="955" y="' + (225 + index * 31) + '" fill="#FFF9F1" font-family="' + FONT_SERIF + '" font-size="22" font-weight="700">' + escapeXml(line) + '</text>').join('\n'),
      '<path d="M886 300h40m-14-14 14 14-14 14" fill="none" stroke="' + palette.accent + '" stroke-width="5" stroke-linecap="round" stroke-linejoin="round"/>',
      '<circle cx="789" cy="414" r="26" fill="' + palette.accent + '" opacity="0.14"/>',
      '<circle cx="1031" cy="414" r="26" fill="' + palette.accent + '" opacity="0.22"/>'
    ].join('\n');
  } else {
    visualContent = [
      '<rect x="688" y="96" width="445" height="432" rx="26" fill="' + palette.panel + '" stroke="#E7E0D5" stroke-width="2"/>',
      formattedTakeaways.slice(0, 3).map((item, index) => {
        const rowY = 129 + index * 128;
        const lines = wrapText(item.text || item.title || '', 28, 2);
        return [
          index > 0 ? '<line x1="720" y1="' + (rowY - 15) + '" x2="1100" y2="' + (rowY - 15) + '" stroke="#E8E1D7" stroke-width="2"/>' : '',
          '<circle cx="752" cy="' + (rowY + 22) + '" r="24" fill="' + palette.accent + '" opacity="' + (index === 0 ? '1' : '0.16') + '"/>',
          '<text x="752" y="' + (rowY + 28) + '" text-anchor="middle" fill="' + (index === 0 ? '#FFFFFF' : palette.ink) + '" font-family="' + FONT_MONO + '" font-size="15" font-weight="800">0' + (index + 1) + '</text>',
          '<text x="795" y="' + (rowY + 12) + '" fill="' + palette.secondary + '" font-family="' + FONT_SANS + '" font-size="12" font-weight="800" letter-spacing="1">' + escapeXml(String(item.tag || 'KEY IDEA').slice(0, 22).toUpperCase()) + '</text>',
          lines.map((line, lineIndex) =>
            '<text x="795" y="' + (rowY + 43 + lineIndex * 25) + '" fill="' + palette.ink + '" font-family="' + FONT_SANS + '" font-size="18" font-weight="650">' + escapeXml(line) + '</text>'
          ).join('\n')
        ].join('\n');
      }).join('\n')
    ].join('\n');
  }

  const initials = escapeXml(String(cleanAuthorName || 'S').trim().slice(0, 1).toUpperCase());
  return [
    '<svg width="' + width + '" height="' + height + '" viewBox="0 0 ' + width + ' ' + height + '" xmlns="http://www.w3.org/2000/svg">',
    '<rect width="' + width + '" height="' + height + '" fill="' + palette.bg + '"/>',
    '<circle cx="1122" cy="38" r="190" fill="' + palette.accent + '" opacity="0.08"/>',
    '<circle cx="1086" cy="598" r="120" fill="' + palette.secondary + '" opacity="0.07"/>',
    '<path d="M0 484C145 434 215 544 356 500s199-18 276 18" fill="none" stroke="' + palette.accent + '" stroke-width="3" opacity="0.25"/>',
    '<rect x="68" y="59" width="12" height="12" rx="6" fill="' + palette.accent + '"/>',
    '<text x="94" y="70" fill="' + palette.secondary + '" font-family="' + FONT_SANS + '" font-size="13" font-weight="800" letter-spacing="2">' + escapeXml(categoryLabel.slice(0, 31)) + '</text>',
    '<text x="68" y="127" fill="#8B9188" font-family="' + FONT_MONO + '" font-size="13" letter-spacing="1">FIELD NOTE  /  LINKEDIN</text>',
    titleMarkup,
    '<rect x="70" y="350" width="62" height="5" rx="2.5" fill="' + palette.accent + '"/>',
    subtitleMarkup,
    visualContent,
    '<circle cx="83" cy="574" r="20" fill="' + palette.ink + '"/>',
    '<text x="83" y="580" text-anchor="middle" fill="#FFFDF9" font-family="' + FONT_SERIF + '" font-size="17" font-weight="700">' + initials + '</text>',
    '<text x="116" y="571" fill="' + palette.ink + '" font-family="' + FONT_SANS + '" font-size="14" font-weight="800">' + escapeXml(cleanAuthorName) + '</text>',
    '<text x="116" y="590" fill="#747A72" font-family="' + FONT_SANS + '" font-size="12">Software engineering, in practice</text>',
    '<text x="1130" y="591" text-anchor="end" fill="#8B9188" font-family="' + FONT_MONO + '" font-size="12">IDEA → PRACTICE</text>',
    '</svg>'
  ].join('\n');
}
// 1. PAPER & HANDWRITTEN NOTEBOOK STYLE (Warm Paper, Tape, Pen & Sticky Notes)
// ============================================================================
// Generate a PNG using the content-aware editorial layout.
export async function generateVisualCard({
  style = null,
  type = 'code',
  theme = null,
  category = null,
  title = 'System Architecture & High Concurrency',
  subtitle = '',
  codeSnippet = '',
  language = 'TypeScript',
  takeaways = [],
  comparison = null,
  authorName = 'Serag',
  authorRole = 'Backend & Fullstack Software Engineer',
  isArabic = false
}) {
  const width = 1200;
  const height = 630;

  const cleanAuthorName = (!authorName || authorName === 'Software Engineer') ? 'Serag' : authorName;
  const cleanAuthorRole = authorRole || 'Backend & Fullstack Software Engineer';

  // Determine Visual Style (paper, painted, blueprint, brutalist, terminal)
  // If not explicitly provided, rotate / pick deterministically from STYLES based on title hash
  const normalizedStyle = (style && STYLES.includes(style.toLowerCase()))
    ? style.toLowerCase()
    : 'editorial';

  // Theme (used primarily by terminal style and theme colors)
  const themeKeys = Object.keys(THEMES);
  const activeTheme = (theme && THEMES[theme])
    ? THEMES[theme]
    : THEMES[themeKeys[Math.abs(hashString(title || 'default')) % themeKeys.length]];

  const rawCat = category || 'SOFTWARE NOTES';
  const categoryLabel = rawCat.replace(/WAR STORIES|& RESILIENCE/gi, 'ARCHITECTURE').trim().toUpperCase();

  const cleanTitle = String(title || 'A practical software idea').slice(0, 50);
  const cleanSubtitle = String(subtitle || '').slice(0, 72);

  // Determine layout archetype
  const effectiveType = (type === 'code' && codeSnippet)
    ? 'code'
    : (type === 'benchmark' || (comparison && comparison.beforeText && comparison.afterText))
      ? 'benchmark'
      : 'takeaways';

  // Format default takeaways if needed
  const defaultItems = [
    { tag: 'CORE IDEA', text: cleanTitle, detail: cleanSubtitle },
    { tag: 'TRADE-OFF', text: cleanSubtitle || 'Name the constraint before choosing a solution.', detail: '' },
    { tag: 'NEXT STEP', text: 'Test the smallest change that addresses the stated constraint.', detail: '' }
  ];
  const rawTakeaways = (takeaways && takeaways.length > 0) ? takeaways : defaultItems;
  const formattedTakeaways = rawTakeaways.slice(0, 3).map((item, idx) => {
    if (typeof item === 'string') {
      const tags = ['ROOT CAUSE', 'SYSTEM DESIGN', 'GOLDEN RULE'];
      return {
        tag: tags[idx] || `STEP 0${idx + 1}`,
        text: item.slice(0, 68),
        detail: ''
      };
    }
    return {
      tag: (item.tag || `STEP 0${idx + 1}`).slice(0, 20),
      text: (item.text || item.title || '').slice(0, 68),
      detail: (item.detail || '').slice(0, 80)
    };
  });

  const styleParams = {
    width,
    height,
    activeTheme,
    effectiveType,
    cleanTitle,
    cleanSubtitle,
    categoryLabel,
    codeSnippet,
    language,
    comparison,
    formattedTakeaways,
    cleanAuthorName,
    cleanAuthorRole
  };

  const svg = renderEditorialStyle(styleParams);

  const pngBuffer = await sharp(Buffer.from(svg))
    .png({ quality: 95, compressionLevel: 9 })
    .toBuffer();

  return pngBuffer;
}
