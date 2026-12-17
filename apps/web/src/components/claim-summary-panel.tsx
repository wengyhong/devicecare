import { useEffect, useRef, useState } from 'react';
import { generateClaimSummary } from '@/ai/generate-claim-summary';
import type { ClaimSummaryResponse } from '@/ai/claim-summary';
import { Button } from './ui/button';
import { FloatingSummaryWindow } from './floating-summary-window';
import { Sparkles } from 'lucide-react';

type Props = { claimId: string; accessToken: string };

const failureMessages = {
  invalid: 'The claim ID is invalid.',
  unauthenticated:
    'Your session could not be verified. Please sign out and sign in again.',
  forbidden: 'You do not have permission to generate this summary.',
  not_found: 'No claim was found in your permitted scope.',
};

export function ClaimSummaryPanel(props: Props) {
  return (
    <ClaimSummaryContent
      key={`${props.claimId}:${props.accessToken}`}
      {...props}
    />
  );
}

function ClaimSummaryContent({ claimId, accessToken }: Props) {
  const [pending, setPending] = useState(false);
  const [data, setData] = useState<ClaimSummaryResponse | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [windowTop, setWindowTop] = useState(96);
  const trigger = useRef<HTMLButtonElement>(null);
  const wasOpen = useRef(false);
  const inFlight = useRef(false);
  const activeRequest = useRef<AbortController | null>(null);

  useEffect(
    () => () => {
      activeRequest.current?.abort();
    },
    [],
  );

  useEffect(() => {
    if (wasOpen.current && !open)
      trigger.current?.focus({ preventScroll: true });
    wasOpen.current = open;
  }, [open]);

  function closeWindow() {
    activeRequest.current?.abort();
    activeRequest.current = null;
    inFlight.current = false;
    setPending(false);
    setOpen(false);
  }

  function showWindow() {
    if (!open) {
      setWindowTop(
        (trigger.current?.getBoundingClientRect().bottom ?? 84) + 12,
      );
      setOpen(true);
    }
  }

  async function handleGenerate() {
    if (inFlight.current) return;
    inFlight.current = true;
    const controller = new AbortController();
    activeRequest.current = controller;
    setPending(true);
    showWindow();
    setData(null);
    setErrorMessage(null);
    try {
      const result = await generateClaimSummary(
        claimId,
        accessToken,
        controller.signal,
      );
      if (controller.signal.aborted) return;
      if (result.status === 'ready') setData(result.data);
      else setErrorMessage(failureMessages[result.status]);
    } catch {
      if (!controller.signal.aborted)
        setErrorMessage(
          'Unable to generate the claim summary. Please try again.',
        );
    } finally {
      if (activeRequest.current === controller) {
        activeRequest.current = null;
        inFlight.current = false;
        if (!controller.signal.aborted) setPending(false);
      }
    }
  }

  return (
    <section className="min-w-0" aria-label="Claim summary" aria-busy={pending}>
      <Button
        ref={trigger}
        type="button"
        variant="outline"
        disabled={pending}
        onClick={() => {
          if (data) showWindow();
          else void handleGenerate();
        }}
      >
        <Sparkles aria-hidden="true" size={16} />
        {data ? 'Show summary' : 'Generate summary'}
      </Button>
      {open && (
        <FloatingSummaryWindow onClose={closeWindow} initialTop={windowTop}>
          {pending && <p role="status">Generating summary…</p>}
          {errorMessage && <p role="alert">{errorMessage}</p>}
          {data && (
            <>
              <p role="status">
                {data.mode === 'mock'
                  ? 'Mock AI summary'
                  : 'AI-generated summary'}
                {' — review against the claim record'}
              </p>
              <p className="break-words">{data.summary.overview}</p>
              {data.summary.keyEvents.length > 0 && (
                <ul className="list-disc space-y-1 pl-5">
                  {data.summary.keyEvents.map((event, index) => (
                    <li key={index} className="break-words">
                      {event}
                    </li>
                  ))}
                </ul>
              )}
              <p className="break-words">
                {data.summary.outstandingAction ??
                  'No outstanding action identified.'}
              </p>
            </>
          )}
          {!pending && (
            <Button
              type="button"
              variant="outline"
              className="justify-self-start"
              onClick={() => void handleGenerate()}
            >
              Regenerate summary
            </Button>
          )}
        </FloatingSummaryWindow>
      )}
    </section>
  );
}
