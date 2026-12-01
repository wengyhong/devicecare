import { supabase } from '@/lib/supabase';
import { useState } from 'react';

export default function SignOutButton() {
  const [pending, setPending] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  async function click() {
    if (pending || !supabase) return;

    setPending(true);
    setErrorMessage(null);
    try {
      const { error } = await supabase.auth.signOut({ scope: 'local' });

      if (error) {
        setErrorMessage('Unable to complete sign-out. Please try again.');
        return;
      }
    } catch {
      setErrorMessage('Unable to complete sign-out. Please try again.');
    } finally {
      setPending(false);
    }
  }

  return (
    <div>
      {errorMessage && <div role="alert">{errorMessage}</div>}
      <button type="button" disabled={pending || !supabase} onClick={click}>
        {pending ? 'Signing out…' : 'Sign out'}
      </button>
    </div>
  );
}
