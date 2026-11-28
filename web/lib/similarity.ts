// Word-trigram Jaccard similarity, used to make sure each personal paragraph is new.
function trigrams(text: string): Set<string> {
  const words = text.toLowerCase().replace(/[^a-z0-9\s]/g, " ").split(/\s+/).filter(Boolean);
  const grams = new Set<string>();
  for (let i = 0; i + 2 < words.length; i++) grams.add(`${words[i]} ${words[i + 1]} ${words[i + 2]}`);
  return grams;
}

export function similarity(a: string, b: string): number {
  const A = trigrams(a);
  const B = trigrams(b);
  if (A.size === 0 || B.size === 0) return 0;
  let shared = 0;
  for (const g of A) if (B.has(g)) shared++;
  return shared / (A.size + B.size - shared);
}

export function maxSimilarity(text: string, others: string[]): number {
  return others.reduce((m, o) => Math.max(m, similarity(text, o)), 0);
}

// Above this, a personal paragraph is too close to one already sent and gets rewritten.
export const SIMILARITY_LIMIT = 0.35;
