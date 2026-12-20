function extractOpenRouterText(content) {
  if (typeof content === 'string') return content.trim();
  if (Array.isArray(content)) {
    return content.map(extractOpenRouterText).filter(Boolean).join('\n').trim();
  }
  if (!content || typeof content !== 'object') return '';

  for (const key of ['text', 'output_text', 'content', 'parts']) {
    const text = extractOpenRouterText(content[key]);
    if (text) return text;
  }
  return '';
}

module.exports = { extractOpenRouterText };
