import sharp from 'sharp';
import { withStage } from './logger.js';

const colors = { indigo: '#4149B6', emerald: '#176B53', violet: '#7840A5', amber: '#96601A', cyan: '#176879' };
const xml = value => String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&apos;');
const sans = 'Arial, sans-serif';
const mono = 'Consolas, monospace';

export function wrapCardText(value, limit, maxLines) {
  const words = String(value || '').trim().split(/\s+/).flatMap(word => word.length > limit ? word.match(new RegExp('.{1,' + limit + '}', 'gu')) : [word]);
  const lines = [];
  for (const word of words) {
    if (!word) continue;
    if (!lines.length || (lines[lines.length - 1] + ' ' + word).length > limit) lines.push(word);
    else lines[lines.length - 1] += ' ' + word;
  }
  if (lines.length > maxLines) {
    lines.length = maxLines;
    lines[maxLines - 1] = lines[maxLines - 1].slice(0, limit - 1).trimEnd() + '…';
  }
  return lines;
}

function textLines(value, { x = 76, y, size, fill = '#20282C', limit, max = 2, weight = 400, spacing = size * 1.25, font = sans }) {
  return wrapCardText(value, limit, max).map((line, i) => '<text x="' + x + '" y="' + (y + i * spacing) + '" font-family="' + font + '" font-size="' + size + '" font-weight="' + weight + '" fill="' + fill + '">' + xml(line) + '</text>').join('');
}

function renderPortrait({ title, subtitle, type, theme, codeSnippet, language, takeaways, comparison, authorName }) {
  const accent = colors[theme] || '#B94F37';
  const code = type === 'code' && typeof codeSnippet === 'string' && codeSnippet.trim();
  const compare = !code && comparison?.beforeText && comparison?.afterText;
  const label = code ? 'SMALL CODE, USEFUL IDEA' : compare ? 'TWO WAYS TO DO IT' : 'ONE IDEA TO TAKE AWAY';
  const titleText = title || 'A useful software idea';
  const titleCount = wrapCardText(titleText, 21, 3).length;
  const subtitleY = 194 + (titleCount - 1) * 88 + 70;
  const subtitleCount = wrapCardText(subtitle || '', 56, 2).length;
  const contentTop = Math.max(410, subtitleY + Math.max(0, subtitleCount - 1) * 35 + 90);
  const panelHeight = 1158 - contentTop;
  let content;
  if (code) {
    const lines = codeSnippet.replace(/\t/g, '  ').split(/\r?\n/);
    const excerpt = lines.length > 8 || lines.some(line => line.length > 50);
    content = '<rect x="64" y="' + contentTop + '" width="952" height="' + panelHeight + '" rx="26" fill="#20282C"/>' +
      '<text x="102" y="' + (contentTop + 60) + '" fill="#D4DCD4" font-family="' + mono + '" font-size="21">' + xml(String(language || 'CODE').toUpperCase()) + (excerpt ? ' / EXCERPT' : '') + '</text>' +
      '<line x1="102" y1="' + (contentTop + 88) + '" x2="978" y2="' + (contentTop + 88) + '" stroke="#4B565A"/>' +
      lines.slice(0, 8).map((line, i) => '<text xml:space="preserve" x="102" y="' + (contentTop + 150 + i * 49) + '" fill="#F4F1E9" font-family="' + mono + '" font-size="28">' + xml(line.length > 50 ? line.slice(0, 49) + '…' : line) + '</text>').join('');
  } else if (compare) {
    content = [
      { y: contentTop, bg: '#E9E4D9', ink: '#20282C', label: comparison.beforeLabel || 'CURRENT APPROACH', value: comparison.beforeText },
      { y: contentTop + (panelHeight + 30) / 2, bg: accent, ink: '#FFFFFF', label: comparison.afterLabel || 'ALTERNATIVE', value: comparison.afterText }
    ].map(panel => '<rect x="64" y="' + panel.y + '" width="952" height="' + ((panelHeight - 30) / 2) + '" rx="24" fill="' + panel.bg + '"/>' +
      textLines(panel.label, { x: 104, y: panel.y + 54, size: 20, fill: panel.ink, limit: 45, max: 1, weight: 700 }) +
      textLines(panel.value, { x: 104, y: panel.y + 122, size: 38, fill: panel.ink, limit: 36, max: 3, weight: 600 })).join('');
  } else {
    const items = Array.isArray(takeaways) && takeaways.length ? takeaways.slice(0, 3) : [{ text: title, detail: subtitle }];
    content = items.map((raw, i) => {
      const item = typeof raw === 'string' ? { text: raw } : raw || {};
      const rowHeight = (panelHeight - 40) / 3;
      const y = contentTop + i * (rowHeight + 20);
      return '<rect x="64" y="' + y + '" width="952" height="' + rowHeight + '" rx="22" fill="' + (i === 0 ? accent : '#FFFFFF') + '"/>' +
        '<text x="100" y="' + (y + 58) + '" fill="' + (i === 0 ? '#FFFFFF' : accent) + '" font-family="' + mono + '" font-size="24">0' + (i + 1) + '</text>' +
        textLines(item.text || item.title || '', { x: 170, y: y + 58, size: 32, fill: i === 0 ? '#FFFFFF' : '#20282C', limit: 39, max: 2, weight: 700 }) +
        textLines(item.detail || '', { x: 170, y: y + 143, size: 21, fill: i === 0 ? '#FFFFFF' : '#586368', limit: 63, max: 1 });
    }).join('');
  }
  return '<svg xmlns="http://www.w3.org/2000/svg" width="1080" height="1350" viewBox="0 0 1080 1350">' +
    '<rect width="1080" height="1350" fill="#F4F1E9"/>' +
    '<rect x="64" y="64" width="7" height="27" rx="3" fill="' + accent + '"/>' +
    textLines(label, { x: 91, y: 85, size: 19, fill: accent, limit: 50, max: 1, weight: 700 }) +
    textLines(titleText, { y: 194, size: 80, limit: 21, max: 3, weight: 800, spacing: 88 }) +
    textLines(subtitle || '', { y: subtitleY, size: 28, fill: '#586368', limit: 56, max: 2 }) +
    '<line x1="76" y1="' + (contentTop - 42) + '" x2="1004" y2="' + (contentTop - 42) + '" stroke="#CBCDC4"/>' + content +
    '<line x1="76" y1="1210" x2="1004" y2="1210" stroke="#CBCDC4"/>' +
    textLines(authorName || 'Serag', { y: 1267, size: 24, limit: 40, max: 1, weight: 700 }) +
    '<text x="1004" y="1267" text-anchor="end" font-family="' + sans + '" font-size="18" fill="#586368">SOFTWARE, EXPLAINED SIMPLY</text></svg>';
}

export async function generateVisualCard(options = {}) {
  return withStage('visual.render', async () => sharp(Buffer.from(renderPortrait(options))).png().toBuffer());
}
