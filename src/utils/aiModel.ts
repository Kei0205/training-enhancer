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

export const pickBestModel = (names: string[]): string | null => {
  const candidates = names.filter(n => n.startsWith('gemini') && !EXCLUDE.test(n));
  if (candidates.includes('gemini-pro-latest')) return 'gemini-pro-latest';
  const pros = candidates.filter(n => /-pro(-|$)/.test(n)).sort(rank);
  return pros[0] || null;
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

// Returns models to try in order: the best available one, then the fallback.
export const getModelCandidates = async (apiKey: string): Promise<string[]> => {
  let best: string | null = null;
  try {
    const cached = JSON.parse(localStorage.getItem(CACHE_KEY) || 'null');
    if (cached && cached.key === apiKey.slice(-6) && Date.now() - cached.at < CACHE_MS) {
      best = cached.model;
    }
  } catch {
    // ignore broken cache
  }
  if (!best) {
    try {
      best = pickBestModel(await listModelNames(apiKey));
      if (best) {
        localStorage.setItem(CACHE_KEY, JSON.stringify({ model: best, key: apiKey.slice(-6), at: Date.now() }));
      }
    } catch (e) {
      console.warn('Could not list Gemini models, using fallback', e);
    }
  }
  return best && best !== FALLBACK_MODEL ? [best, FALLBACK_MODEL] : [FALLBACK_MODEL];
};
