import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import { ClaimPhotoViewer } from '../../../apps/web/src/components/claim-photo-viewer';

function Harness() {
  const [token, setToken] = useState('fictional-token');
  const [claimId, setClaimId] = useState(
    '11111111-1111-4111-8111-111111111111',
  );
  const [photoId, setPhotoId] = useState(
    '22222222-2222-4222-8222-222222222222',
  );
  const [submits, setSubmits] = useState(0);
  return (
    <>
      <button onClick={() => setToken('')}>Clear token</button>
      <button onClick={() => setClaimId('')}>Clear claim</button>
      <button onClick={() => setPhotoId('')}>Clear photo</button>
      <button
        onClick={() => setPhotoId('33333333-3333-4333-8333-333333333333')}
      >
        Change photo
      </button>
      <form
        onSubmit={(event) => {
          event.preventDefault();
          setSubmits((value) => value + 1);
        }}
      >
        <ClaimPhotoViewer
          accessToken={token}
          claimId={claimId}
          attachmentId={photoId}
        />
      </form>
      <output aria-label="Submission count">{submits}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
