import { useState } from 'react';
import { useForm } from 'react-hook-form';
import { zodResolver } from '@hookform/resolvers/zod';
import { z } from 'zod';
import { ArrowRight, Eye, EyeOff } from 'lucide-react';
import { Brand } from '@/components/brand';
import { Button } from '@/components/ui/button';
import { api, setAccess } from '@/lib/api';

const titles: Record<string, string> = {
  login: 'Welcome back',
  register: 'Create your account',
  'forgot-password': 'Forgot your password?',
  'reset-password': 'Set a new password',
  'verify-email': 'Verify your email',
  'resend-verification': 'Get a new link',
};
function Art() {
  return (
    <section className="poster" aria-label="Live music lessons">
      <Brand />
      <svg viewBox="0 0 620 560" aria-hidden>
        <circle cx="286" cy="258" r="222" fill="#efb15e" />
        <path d="M40 352Q209 86 423 209T610 447V534H40" fill="#1f4640" />
        <g transform="translate(374 295) rotate(27)">
          <path
            d="M-32 -70C-112 -64 -85 4 -107 21C-237 118 -31 251 94 161C164 113 131 64 96 26C61 -10 112 -77 18 -72Z"
            fill="#ee8668"
            stroke="#172e2f"
            strokeWidth="7"
          />
          <circle cy="39" r="56" fill="#ecb661" />
          <circle cy="39" r="47" fill="#203635" />
          <path d="M-23 -28L-18 -261H18L23 -28Z" fill="#172e2f" />
          <rect
            x="-26"
            y="-316"
            width="52"
            height="79"
            rx="12"
            fill="#ee8668"
            stroke="#172e2f"
            strokeWidth="6"
          />
          {[0, 1, 2].map((i) => (
            <path
              key={i}
              d={'M-34 ' + (-294 + i * 20) + 'h68'}
              strokeWidth="8"
              stroke="#172e2f"
              strokeLinecap="round"
            />
          ))}
          <rect x="-46" y="106" width="92" height="16" rx="4" fill="#172e2f" />
          {[-12, -4, 4, 12].map((x) => (
            <path key={x} d={'M' + x + ' -300V114'} stroke="#ffe7bd" strokeWidth="2" />
          ))}
        </g>
        <g transform="translate(63 290) rotate(19)">
          {Array.from({ length: 10 }, (_, i) => (
            <rect
              key={i}
              x={i * 32}
              y="0"
              width="31"
              height="159"
              rx="4"
              fill="#fff5df"
              stroke="#1c3835"
              strokeWidth="3"
            />
          ))}
          {[1, 2, 4, 5, 6, 8, 9].map((i) => (
            <rect key={i} x={i * 32 - 10} width="20" height="96" rx="2" fill="#162e2d" />
          ))}
        </g>
        <g fill="#1c3835" transform="translate(147 137) rotate(-14)">
          <ellipse cy="70" rx="25" ry="17" />
          <ellipse cx="89" cy="52" rx="25" ry="17" />
          <path d="M16 70V-9L105 -27V52" stroke="#1c3835" strokeWidth="12" fill="none" />
          <path d="M16 6L105 -12" stroke="#1c3835" strokeWidth="14" />
        </g>
        {[
          [72, 190],
          [343, 85],
          [542, 350],
          [520, 432],
          [112, 268],
        ].map(([x, y]) => (
          <path
            key={x}
            transform={'translate(' + x + ' ' + y + ')'}
            d="M0 -25Q1 0 23 0Q0 1 0 25Q-1 0 -23 0Q0 -1 0 -25"
            fill="#fff2cc"
          />
        ))}
      </svg>
      <h2>Find your rhythm.</h2>
      <p>Live lessons, guided practice and feedback.</p>
    </section>
  );
}
export default function Auth({ onLogin }: { onLogin: () => void }) {
  const [mode, setMode] = useState(() => {
    const path = location.pathname.slice(1);
    return Object.hasOwn(titles, path) ? path : 'login';
  });
  const [note, setNote] = useState(''),
    [error, setError] = useState(''),
    [show, toggle] = useState(false);
  const signup = mode === 'register',
    login = mode === 'login',
    reset = mode === 'reset-password',
    verify = mode === 'verify-email';
  const schema = z
    .object({
      email: z.string().optional(),
      password: z.string().optional(),
      fullName: z.string().optional(),
      ageCategory: z.string().optional(),
    })
    .superRefine((v, ctx) => {
      const fail = (field: string, message: string) =>
        ctx.addIssue({ code: 'custom', path: [field], message });
      if (!verify && !reset && !z.email().safeParse(v.email).success)
        fail('email', 'Enter a valid email address');
      if ((reset || signup) && (v.password || '').length < 12)
        fail('password', 'Use at least 12 characters');
      if (signup && (v.fullName || '').trim().length < 2) fail('fullName', 'Enter your name');
    });
  const {
    register,
    handleSubmit,
    formState: { errors, isSubmitting },
    reset: clear,
  } = useForm({ resolver: zodResolver(schema), shouldUnregister: true });
  function go(next: string) {
    clear();
    setNote('');
    setError('');
    setMode(next);
    history.replaceState(null, '', '/' + next);
  }
  return (
    <main className="auth">
      <Art />
      <section className="entry">
        <div className="w-full max-w-[390px]">
          <div className="lg:hidden mb-10">
            <Brand />
          </div>
          <p className="eyebrow">Aryam music school</p>
          <h1>{titles[mode]}</h1>
          <p className="sub mb-8">
            {login
              ? 'Sign in to your music classroom.'
              : signup
                ? 'Register as a student to explore live lessons.'
                : verify
                  ? 'Confirm your address to finish setting up your account.'
                  : reset
                    ? 'Use at least 12 characters.'
                    : 'Enter the email you use for your lessons.'}
          </p>
          <form
            onSubmit={handleSubmit(async (values) => {
              setError('');
              try {
                const token = location.hash.slice(1);
                if ((reset || verify) && !token) throw Error('Open the link in your email first.');
                const result = await api<{ accessToken: string }>('/auth/' + mode, 'POST', {
                  ...values,
                  ...(reset || verify ? { token } : {}),
                });
                if (login) {
                  setAccess(result.accessToken);
                  onLogin();
                  return;
                }
                go('login');
                setNote(
                  reset
                    ? 'Password changed. Sign in below.'
                    : verify
                      ? 'Email verified. You can sign in now.'
                      : 'Check your inbox for the next step.',
                );
              } catch (e) {
                setError((e as Error).message);
              }
            })}
          >
            {signup && (
              <>
                <label>
                  Full name
                  <input {...register('fullName')} required maxLength={80} />
                </label>
                <label>
                  Age category
                  <select {...register('ageCategory')} required>
                    <option value="">Select category</option>
                    <option value="ADULT">Adult</option>
                    <option value="MINOR">Minor</option>
                  </select>
                </label>
                <p className="sub text-sm">
                  Classmates see your name. Keep contact details out of chat. Minors need school
                  confirmation of guardian permission before signing in.
                </p>
              </>
            )}
            {!verify && !reset && (
              <label>
                Email address
                <input
                  type="email"
                  autoComplete="email"
                  placeholder="you@example.com"
                  required
                  {...register('email')}
                />
              </label>
            )}
            {(login || reset || signup) && (
              <label>
                Password
                <span className="relative block">
                  <input
                    required
                    type={show ? 'text' : 'password'}
                    placeholder={login ? 'Enter your password' : 'At least 12 characters'}
                    autoComplete={login ? 'current-password' : 'new-password'}
                    {...register('password')}
                  />
                  <button
                    type="button"
                    aria-label={show ? 'Hide password' : 'Show password'}
                    onClick={() => toggle(!show)}
                    className="absolute right-3 top-4"
                  >
                    {show ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </span>
              </label>
            )}
            {login && (
              <button type="button" className="link self-end" onClick={() => go('forgot-password')}>
                Forgot password?
              </button>
            )}
            {Object.values(errors).map((e) => (
              <p role="alert" key={e?.message}>
                {e?.message}
              </p>
            ))}
            {error && <p role="alert">{error}</p>}
            {note && <p role="status">{note}</p>}
            <Button className="h-12 mt-1" disabled={isSubmitting}>
              {login
                ? 'Sign in'
                : signup
                  ? 'Create account'
                  : verify
                    ? 'Verify email'
                    : reset
                      ? 'Save password'
                      : 'Send link'}
              <ArrowRight size={17} />
            </Button>
          </form>
          <div className="text-center mt-7 text-sm">
            {login ? 'New to Aryam? ' : ''}
            <button className="link" onClick={() => go(login ? 'register' : 'login')}>
              {login ? 'Create an account' : 'Back to sign in'}
            </button>
          </div>
          {login && (
            <button className="link block mx-auto mt-4" onClick={() => go('resend-verification')}>
              Resend verification email
            </button>
          )}
        </div>
      </section>
    </main>
  );
}
