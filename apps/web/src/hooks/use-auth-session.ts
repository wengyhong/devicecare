import { supabase } from '@/lib/supabase';
import { Session } from '@supabase/supabase-js';
import { useState, useEffect } from 'react';

type AuthSessionState = {
  loading: boolean;
  session: Session | null;
};

export function useAuthSession() {
  const [state, setState] = useState<AuthSessionState>({
    loading: supabase != null,
    session: null,
  });

  useEffect(() => {
    if (supabase == null) return;

    const { data } = supabase.auth.onAuthStateChange((_event, session) => {
      setState({ loading: false, session });
    });

    return () => {
      data.subscription.unsubscribe();
    };
  }, []);

  return state;
}
