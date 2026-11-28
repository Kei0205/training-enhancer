import Anthropic from '@anthropic-ai/sdk';
import type { AIMode } from './aiModel';

export const CLAUDE_MODEL = 'claude-opus-5-5';
export const CLAUDE_KEY_STORAGE = 'claude_api_key';

export const getClaudeKey = () => {
  try {
    return localStorage.getItem(CLAUDE_KEY_STORAGE) || '';
  } catch {
    return '';
  }
};

interface ChatTurn {
  role: 'user' | 'model';
  content: string;
}

// Sends the conversation to Claude and streams the reply text through onText.
// The key lives only in this browser (same as the Gemini key), so calling the
// API directly from the page is acceptable for this single-user app.
export const sendClaudeChat = async ({
  apiKey,
  system,
  history,
  prompt,
  mode,
  onText,
}: {
  apiKey: string;
  system: string;
  history: ChatTurn[];
  prompt: string;
  mode: AIMode;
  onText: (textSoFar: string) => void;
}): Promise<string> => {
  const client = new Anthropic({ apiKey, dangerouslyAllowBrowser: true });

  const messages: Anthropic.Beta.BetaMessageParam[] = [
    ...history.map(m => ({
      role: m.role === 'user' ? ('user' as const) : ('assistant' as const),
      content: m.content,
    })),
    { role: 'user', content: prompt },
  ];

  const stream = client.beta.messages.stream({
    model: CLAUDE_MODEL,
    max_tokens: 64000,
    system,
    messages,
    cache_control: { type: 'ephemeral' },
    // Thinking is always on for this model; effort controls how hard it thinks
    output_config: { effort: mode === 'smart' ? 'high' : 'low' },
    // If a request is declined by a safety classifier, retry on another model in the same call
    betas: ['server-side-fallback-2026-07-01'],
    fallbacks: 'default',
  });

  let text = '';
  stream.on('text', delta => {
    text += delta;
    onText(text);
  });

  const final = await stream.finalMessage();
  if (final.stop_reason === 'refusal') {
    throw new Error('Claude がこの質問への回答を断りました。言い方を変えて試してください。');
  }
  const finalText = final.content
    .map(b => (b.type === 'text' ? b.text : ''))
    .join('');
  return finalText || text;
};

export const describeClaudeError = (error: unknown): string => {
  if (error instanceof Anthropic.AuthenticationError) return 'Claude の API キーが正しくありません。';
  if (error instanceof Anthropic.PermissionDeniedError) return 'この API キーでは Claude を使えません（権限エラー）。';
  if (error instanceof Anthropic.RateLimitError) return '利用上限に達しました（クレジット切れ、またはリクエストが多すぎます）。少し待つか、Console でクレジットを確認してください。';
  if (error instanceof Anthropic.APIError) return `Claude API エラー (${error.status}): ${error.message}`;
  if (error instanceof Error) return error.message;
  return String(error);
};
