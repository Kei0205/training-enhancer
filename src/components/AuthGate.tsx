import { useEffect, useState, type FormEvent, type ReactNode } from 'react';
import type { Session } from '@supabase/supabase-js';
import { getSupabase } from '../lib/supabase';

// Supabase のテーブルは RLS で「ログイン済みユーザーのみ」に制限している。
// ログインしていない間はアプリ本体を表示せず、ログインフォームだけを出す。
const AuthGate = ({ children }: { children: ReactNode }) => {
  const supabase = getSupabase();
  const [session, setSession] = useState<Session | null>(null);
  const [loading, setLoading] = useState(true);
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');
  const [submitting, setSubmitting] = useState(false);

  useEffect(() => {
    if (!supabase) {
      setLoading(false);
      return;
    }
    supabase.auth.getSession().then(({ data }) => {
      setSession(data.session);
      setLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((_event, s) => setSession(s));
    return () => sub.subscription.unsubscribe();
  }, [supabase]);

  // Supabase 未設定時は従来どおりローカル保存で動かす
  if (!supabase) return <>{children}</>;

  if (loading) {
    return <div style={{ padding: '3rem', textAlign: 'center', color: 'var(--text-muted)' }}>読み込み中…</div>;
  }

  if (session) {
    return (
      <>
        {children}
        <div style={{ textAlign: 'center', padding: '1.5rem 0 2rem' }}>
          <button
            onClick={() => supabase.auth.signOut()}
            style={{ background: 'none', border: 'none', color: 'var(--text-muted)', fontSize: '0.8rem', cursor: 'pointer', textDecoration: 'underline' }}
          >
            ログアウト
          </button>
        </div>
      </>
    );
  }

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    setSubmitting(true);
    const { error: signInError } = await supabase.auth.signInWithPassword({ email, password });
    setSubmitting(false);
    if (signInError) setError('ログインできませんでした。メールアドレスとパスワードを確認してください。');
  };

  const inputStyle = {
    width: '100%',
    padding: '0.7rem 0.9rem',
    borderRadius: '12px',
    border: '1px solid var(--accent-primary)',
    fontSize: '1rem',
    boxSizing: 'border-box' as const,
  };

  return (
    <div style={{ minHeight: '100vh', display: 'flex', alignItems: 'center', justifyContent: 'center', padding: '1rem' }}>
      <form
        onSubmit={handleSubmit}
        style={{ width: '100%', maxWidth: '360px', display: 'flex', flexDirection: 'column', gap: '0.9rem', background: 'rgba(255,255,255,0.7)', borderRadius: '20px', padding: '2rem 1.5rem', boxShadow: 'var(--shadow-sm)' }}
      >
        <div style={{ textAlign: 'center' }}>
          <img src="/dog-icon.png" alt="" style={{ width: '64px', height: '64px', borderRadius: '50%', objectFit: 'cover' }} />
          <h1 className="header-title" style={{ margin: '0.5rem 0 0' }}>Training Enhancer</h1>
        </div>
        <input type="email" autoComplete="email" placeholder="メールアドレス" value={email} onChange={(e) => setEmail(e.target.value)} required style={inputStyle} />
        <input type="password" autoComplete="current-password" placeholder="パスワード" value={password} onChange={(e) => setPassword(e.target.value)} required style={inputStyle} />
        {error && <p style={{ color: '#d9534f', fontSize: '0.85rem', margin: 0 }}>{error}</p>}
        <button type="submit" className="nav-button active" disabled={submitting} style={{ justifyContent: 'center' }}>
          {submitting ? 'ログイン中…' : 'ログイン'}
        </button>
      </form>
    </div>
  );
};

export default AuthGate;
