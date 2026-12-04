export function getGeminiModels(primary = 'gemini-4-hydrogen') {
  return [...new Set([primary || 'gemini-4-hydrogen', 'gemini-3.8-flash', 'gemini-3.5-flash'])];
}
