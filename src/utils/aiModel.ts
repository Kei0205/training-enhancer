// Picks the strongest Gemini model available to the user's API key.
// Model names change often, so instead of hard-coding one we ask the API
// which models exist and prefer the newest "pro" model.

export const FALLBACK_MODEL = 'gemini-3.6-flash';

const CACHE_KEY = 'ai_model_choice';
const CACHE_MS = 24 * 60 * 60 * 1000;

// Variants that are not general-purpose chat models
const EXCLUDE = /(lite|image|tts|audio|live|embed|robotics|computer-use|nano|gemma|aqa|vision|veo|imagen|learnlm)/;

const versionOf = (name: string): number[] =>
  (name.match(/gemini-(\d+(?:\.\d+)*)/)?.[1] || '0').split('.').map(Number);

const compareVersions = (a: number[], b: number[]) => {
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const d = (a[i] || 0) - (b[i] || 0);
    if (d !== 0) return d;
  }
  return 0;
};

// Higher is better: newer version first, then stable over preview/experimental.
const rank = (a: string, b: string) => {
  const v = compareVersions(versionOf(b), versionOf(a));
  if (v !== 0) return v;
  const unstable = (n: string) => (/(preview|exp)/.test(n) ? 1 : 0);
  return unstable(a) - unstable(b);
};

export type AIMode = 'fast' | 'smart';

// tier 'pro' = slow but smart, 'flash' = fast
export const pickBestModel = (names: string[], tier: 'pro' | 'flash' = 'pro'): string | null => {
  const candidates = names.filter(n => n.startsWith('gemini') && !EXCLUDE.test(n));
  const alias = `gemini-${tier}-latest`;
  if (candidates.includes(alias)) return alias;
  const re = tier === 'pro' ? /-pro(-|$)/ : /-flash(-|$)/;
  const matches = candidates.filter(n => re.test(n) && versionOf(n)[0] > 0).sort(rank);
  return matches[0] || null;
};

const listModelNames = async (apiKey: string): Promise<string[]> => {
  const res = await fetch(
    `https://generativelanguage.googleapis.com/v1beta/models?pageSize=1000&key=${encodeURIComponent(apiKey)}`
  );
  if (!res.ok) throw new Error(`models list failed: ${res.status}`);
  const data = await res.json();
  return (data.models || [])
    .filter((m: any) => (m.supportedGenerationMethods || []).includes('generateContent'))
    .map((m: any) => String(m.name).replace(/^models\//, ''));
};

const getModelNames = async (apiKey: string): Promise<string[]> => {
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached && cached.key === apiKey.slice(-6) && Date.now() - cached.at < CACHE_MS && Array.isArray(cached.names)) {
      return cached.names;
    }
  } catch {
    // ignore broken cache
  }
  try {
    const names = await listModelNames(apiKey);
    localStorage.setItem(CACHE_KEY, JSON.stringify({ names, key: apiKey.slice(-6), at: Date.now() }));
    return names;
  } catch (e) {
    console.warn('Could not list Gemini models, using fallback', e);
    return [];
  }
};

// Returns models to try in order. 'smart' tries the newest Pro first and
// falls back to the fast model (e.g. on free-tier quota limits).
export const getModelCandidates = async (apiKey: string, mode: AIMode): Promise<string[]> => {
  const names = await getModelNames(apiKey);
  const list = [
    mode === 'smart' ? pickBestModel(names, 'pro') : null,
    pickBestModel(names, 'flash'),
    FALLBACK_MODEL,
  ].filter((n): n is string => !!n);
  return [...new Set(list)];
};
