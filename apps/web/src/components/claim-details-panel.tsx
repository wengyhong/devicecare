import { RefreshButton } from './ui/refresh-button';
import { useState } from 'react';
import { ArrowLeft } from 'lucide-react';
import type { ReactNode } from 'react';
import { useClaimDetails } from '@/hooks/use-claim-details';
import { Button } from '@/components/ui/button';
import { ClaimDetailsView } from './claim-details-view';
import { ClaimNextActionPanel } from './claim-next-action-panel';
import { ClaimSummaryPanel } from './claim-summary-panel';
import { ReplyDraftsPanel } from './reply-drafts-panel';
import { ClaimHistoryPanel } from './claim-history-panel';
import { ClaimAssessmentView } from './claim-assessment-view';
import { ClaimDecisionView } from './claim-decision-view';
import { ClaimCompletionView } from './claim-completion-view';
import { ClaimAttachmentsPanel } from './claim-attachments-panel';
import type { StaffAccess } from '@/auth/staff-access';
import { ClaimPhotoUploadForm } from './claim-photo-upload-form';

type Props = {
  staffRole: StaffAccess['role'];
  accessToken: string;
  claimId: string | null;
  onClose: () => void;
  canAssignAssessor: boolean;
  warehouseStaffId: string | null;
  onClaimChanged?: () => void;
};

export function ClaimDetailsPanel({
  staffRole,
  accessToken,
  claimId,
  onClose,
  canAssignAssessor,
  warehouseStaffId,
  onClaimChanged,
}: Props) {
  const [refreshKey, setRefreshKey] = useState(0);
  const [photosRefreshVersion, setPhotosRefreshVersion] = useState(0);
  const result = useClaimDetails(accessToken, claimId, refreshKey);
  let content: ReactNode;

  switch (result.status) {
    case 'signed_out':
    case 'idle':
      return null;
    case 'checking':
      content = <p role="status">Loading claim details…</p>;
      break;
    case 'invalid':
      content = <p role="alert">The claim ID is invalid.</p>;
      break;
    case 'unauthenticated':
      content = (
        <p role="alert">
          Your session could not be verified. Please sign out and sign in again.
        </p>
      );
      break;
    case 'forbidden':
      content = (
        <p role="alert">You do not have permission to view this claim.</p>
      );
      break;
    case 'not_found':
      content = <p role="alert">No claim was found in your permitted scope.</p>;
      break;
    case 'error':
      content = <p role="alert">{result.message}</p>;
      break;
    case 'ready':
      content = (
        <div className="claim-record">
          <ClaimDetailsView claim={result.data} />
          <ClaimNextActionPanel
            key={`action:${result.data.id}:${result.data.version}:${accessToken}`}
            claim={result.data}
            accessToken={accessToken}
            canAssignAssessor={canAssignAssessor}
            warehouseStaffId={warehouseStaffId}
            onChanged={() => {
              setRefreshKey((current) => current + 1);
              onClaimChanged?.();
            }}
          />
          <ClaimAssessmentView assessment={result.data.assessment} />
          <ClaimAttachmentsPanel
            key={`photos:${result.data.id}`}
            accessToken={accessToken}
            claimId={result.data.id}
            refreshVersion={photosRefreshVersion}
          >
            {result.data.status !== 'RESOLVED' &&
              (staffRole === 'ADMIN' ||
                staffRole === 'STORE_STAFF' ||
                (staffRole === 'WAREHOUSE_STAFF' &&
                  warehouseStaffId !== null &&
                  result.data.assignedAssessor?.id === warehouseStaffId)) && (
                <ClaimPhotoUploadForm
                  key={`upload:${result.data.id}:${accessToken}`}
                  claimId={result.data.id}
                  accessToken={accessToken}
                  onUploaded={() =>
                    setPhotosRefreshVersion((current) => current + 1)
                  }
                />
              )}
          </ClaimAttachmentsPanel>
          <ClaimDecisionView decision={result.data.decision} />
          <ClaimCompletionView completion={result.data.completion} />
          {(staffRole === 'ADMIN' || staffRole === 'SUPPORT_STAFF') && (
            <ReplyDraftsPanel
              key={`drafts:${result.data.id}:${result.data.version}:${accessToken}`}
              claimId={result.data.id}
              accessToken={accessToken}
            />
          )}
          <ClaimHistoryPanel
            key={result.data.id}
            accessToken={accessToken}
            claimId={result.data.id}
          />
        </div>
      );
      break;
  }

  return (
    <section className="system-card" aria-label="Claim details">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            type="button"
            variant="outline"
            aria-label="Back from claim details"
            title="Back from claim details"
            className="h-10 w-10 shrink-0 p-0"
            onClick={onClose}
          >
            <ArrowLeft aria-hidden="true" size={18} />
          </Button>
          <h2>Claim details</h2>
        </div>
        <div className="ml-auto flex items-center gap-3">
          {result.status === 'ready' && (
            <ClaimSummaryPanel
              key={`summary:${result.data.id}:${result.data.version}:${accessToken}`}
              claimId={result.data.id}
              accessToken={accessToken}
            />
          )}
          <RefreshButton
            label="Refresh details"
            loading={result.status === 'checking'}
            disabled={result.status === 'checking'}
            onClick={() => setRefreshKey((current) => current + 1)}
          />
        </div>
      </div>

      {content}
    </section>
  );
}
