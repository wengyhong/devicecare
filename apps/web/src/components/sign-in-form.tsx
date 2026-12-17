import { supabase } from '@/lib/supabase';
import { useState, type SubmitEvent } from 'react';
import { Button } from './ui/button';

export default function SignInForm() {
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function handleSubmit(event: SubmitEvent<HTMLFormElement>) {
    event.preventDefault();

    if (pending || !supabase) return;

    setErrorMessage(null);
    setPending(true);

    try {
      const { error } = await supabase.auth.signInWithPassword({
        email: email.trim(),
        password,
      });

      if (error) {
        setErrorMessage(
          'Unable to sign in. Check your credentials and try again.',
        );
        return;
      }

      setPassword('');
    } catch {
      setErrorMessage('Unable to reach sign-in. Please try again.');
    } finally {
      setPending(false);
    }
  }

  if (!supabase) {
    return <p role="alert">Sign-in configuration is unavailable.</p>;
  }

  return (
    <div className="sign-in-container">
      <form className="sign-in-form" onSubmit={handleSubmit}>
        <h2>Sign In</h2>
        {errorMessage && <div role="alert">{errorMessage}</div>}

        <div className="form-group">
          <label htmlFor="email">Email</label>
          <input
            className="form-control"
            required
            type="email"
            id="email"
            value={email}
            autoComplete="username"
            onChange={(e) => setEmail(e.target.value)}
          ></input>
        </div>

        <div className="form-group">
          <label htmlFor="password">Password</label>
          <input
            className="form-control"
            required
            type="password"
            id="password"
            value={password}
            autoComplete="current-password"
            onChange={(e) => setPassword(e.target.value)}
          ></input>
        </div>

        <Button type="submit" className="mt-1.5 h-11 w-full" disabled={pending}>
          {pending ? 'Signing in…' : 'Sign in'}
        </Button>
      </form>
    </div>
  );
}
