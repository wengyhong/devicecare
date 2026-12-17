import { StrictMode, useState } from 'react';
import { createRoot } from 'react-dom/client';
import '../../../apps/web/src/styles.css';
import { ClaimPhotoUploadForm } from '../../../apps/web/src/components/claim-photo-upload-form';

function Harness() {
  const [claimId, setClaimId] = useState(
    '11111111-1111-4111-8111-111111111111',
  );
  const [token, setToken] = useState('fictional-upload-token');
  const [visible, setVisible] = useState(true);
  const [confirmed, setConfirmed] = useState(0);
  return (
    <>
      <button onClick={() => setVisible(false)}>Unmount form</button>
      <button
        onClick={() => setClaimId('33333333-3333-4333-8333-333333333333')}
      >
        Change claim
      </button>
      <button onClick={() => setToken('fictional-new-token')}>
        Change token
      </button>
      {visible && (
        <ClaimPhotoUploadForm
          key={`${claimId}:${token}`}
          claimId={claimId}
          accessToken={token}
          onUploaded={() => setConfirmed((count) => count + 1)}
        />
      )}
      <output aria-label="Upload confirmation count">{confirmed}</output>
    </>
  );
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <Harness />
  </StrictMode>,
);
