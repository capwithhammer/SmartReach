import { useState, type FormEvent } from 'react';
import { Eye, EyeOff, Send } from 'lucide-react';
import { Badge, Button, FieldLabel, Input } from './ui';

interface AuthScreenProps {
  apiBase: string;
  onAuthenticated: (session: {
    accessToken: string;
    refreshToken: string;
    user: { id: string; name: string; email: string };
    workspace: { id: string; name: string };
  }) => void;
}

export function AuthScreen({ apiBase, onAuthenticated }: AuthScreenProps) {
  const [mode, setMode] = useState<'login' | 'register'>('login');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(true);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [forgotNotice, setForgotNotice] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setForgotNotice(false);
    setLoading(true);

    try {
      const endpoint = mode === 'login' ? '/api/v1/auth/login' : '/api/v1/auth/register';
      const body = mode === 'login' ? { email, password } : { name, email, password };

      const res = await fetch(`${apiBase}${endpoint}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      });
      const json = await res.json();
      if (!res.ok) {
        setError(json?.error?.message ?? 'Authentication failed');
        return;
      }
      onAuthenticated(json.data);
    } catch {
      setError('Unable to reach the SmartReach API. Please ensure the server is running.');
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="min-h-screen w-full bg-white grid grid-cols-1 lg:grid-cols-12">
      {/* Left: Green Brand Showcase */}
      <div className="hidden lg:flex lg:col-span-5 flex-col justify-between bg-gradient-to-br from-[#047857] via-[#059669] to-[#10B981] p-10 text-white">
        <div className="flex items-center gap-2.5">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-white/15 text-white">
            <Send className="h-4 w-4" />
          </span>
          <span className="text-lg font-bold tracking-tight">SmartReach</span>
        </div>

        <div className="mx-auto w-full max-w-sm rounded-xl bg-white p-6 text-[#111827] shadow-xl space-y-4">
          <div className="flex items-center justify-between border-b border-[#E2E8F0] pb-3">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#475569]">
              Outreach Workflow
            </span>
            <Badge variant="success">Ready</Badge>
          </div>

          <div className="space-y-3 text-xs">
            <div className="flex items-center justify-between">
              <span className="font-medium text-[#111827]">1. Audience &amp; CSV Import</span>
              <span className="font-semibold text-[#047857]">Workspace Scoped</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-[#111827]">2. AI Personalization</span>
              <span className="font-semibold text-[#047857]">Ollama / Fallback</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-[#111827]">3. Scheduled Delivery</span>
              <span className="font-semibold text-[#047857]">BullMQ + Resend</span>
            </div>
            <div className="flex items-center justify-between">
              <span className="font-medium text-[#111827]">4. Live Analytics &amp; Replies</span>
              <span className="font-semibold text-[#047857]">Svix Webhooks</span>
            </div>
          </div>
        </div>

        <div className="space-y-2">
          <h2 className="text-2xl font-bold tracking-tight">Fast, Simple and Reliable</h2>
          <p className="text-xs leading-relaxed text-emerald-50/90">
            SmartReach helps you personalize outreach, schedule campaigns, and track real-time
            deliveries in one isolated workspace.
          </p>
        </div>
      </div>

      {/* Right: Auth Form */}
      <div className="lg:col-span-7 flex flex-col justify-between p-8 sm:p-12">
        <div className="flex items-center gap-2 lg:hidden">
          <span className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#10B981] text-white">
            <Send className="h-4 w-4" />
          </span>
          <span className="text-base font-bold text-[#111827]">SmartReach</span>
        </div>

        <div className="mx-auto w-full max-w-sm my-auto py-8">
          <div className="text-center mb-8">
            <h1 className="text-2xl font-bold tracking-tight text-[#111827]">
              {mode === 'login' ? 'Sign in to SmartReach' : 'Sign up for an account'}
            </h1>
            <p className="mt-1.5 text-sm text-[#475569]">
              {mode === 'login'
                ? 'Welcome back, enter your details below'
                : 'Send, schedule and track outreach smarter'}
            </p>
          </div>

          <form onSubmit={handleSubmit} className="space-y-4">
            {mode === 'register' && (
              <div>
                <FieldLabel htmlFor="auth-name">Full Name</FieldLabel>
                <Input
                  id="auth-name"
                  type="text"
                  required
                  placeholder="Alex Rivera"
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                />
              </div>
            )}

            <div>
              <FieldLabel htmlFor="auth-email">Email</FieldLabel>
              <Input
                id="auth-email"
                type="email"
                required
                placeholder="you@company.com"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
              />
            </div>

            <div>
              <FieldLabel htmlFor="auth-password">Password</FieldLabel>
              <div className="relative">
                <Input
                  id="auth-password"
                  type={showPassword ? 'text' : 'password'}
                  required
                  minLength={8}
                  placeholder="••••••••"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  className="pr-10"
                />
                <button
                  type="button"
                  onClick={() => setShowPassword((prev) => !prev)}
                  className="absolute right-3 top-1/2 -translate-y-1/2 text-[#475569] hover:text-[#111827] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#10B981]/40 rounded"
                  aria-label={showPassword ? 'Hide password' : 'Show password'}
                >
                  {showPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
                </button>
              </div>
            </div>

            {mode === 'login' && (
              <div className="flex items-center justify-between text-xs">
                <label className="flex items-center gap-2 text-[#475569] cursor-pointer">
                  <input
                    type="checkbox"
                    checked={rememberMe}
                    onChange={(e) => setRememberMe(e.target.checked)}
                    className="h-4 w-4 rounded border-[#E2E8F0] text-[#10B981] focus:ring-[#10B981]"
                  />
                  <span>Remember me</span>
                </label>
                <button
                  type="button"
                  onClick={() => setForgotNotice(true)}
                  className="font-semibold text-[#047857] hover:underline"
                >
                  Forgot password?
                </button>
              </div>
            )}

            {forgotNotice && (
              <div className="rounded-lg border border-emerald-200 bg-emerald-50 px-3.5 py-2.5 text-xs text-[#047857]">
                Password reset emails are not enabled in local mode. Use your registered credentials
                or create a new account.
              </div>
            )}

            {error && (
              <div className="rounded-lg border border-rose-200 bg-rose-50 px-3.5 py-2.5 text-xs font-medium text-rose-700">
                {error}
              </div>
            )}

            <Button type="submit" disabled={loading} className="w-full h-11">
              {loading
                ? mode === 'login'
                  ? 'Signing in...'
                  : 'Creating account...'
                : mode === 'login'
                  ? 'Sign In'
                  : 'Sign Up'}
            </Button>
          </form>

          <p className="mt-6 text-center text-xs text-[#475569]">
            {mode === 'login' ? "Don't have an account? " : 'Already have an account? '}
            <button
              type="button"
              onClick={() => {
                setMode(mode === 'login' ? 'register' : 'login');
                setError(null);
                setForgotNotice(false);
              }}
              className="font-semibold text-[#047857] hover:underline"
            >
              {mode === 'login' ? 'Sign Up' : 'Sign In'}
            </button>
          </p>
        </div>

        <div className="flex items-center justify-between text-xs text-[#475569]">
          <span>SmartReach</span>
          <span>Email Outreach Automation</span>
        </div>
      </div>
    </div>
  );
}
