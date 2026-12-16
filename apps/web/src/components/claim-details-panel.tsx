import { useState } from 'react';
import type { ReactNode } from 'react';
import { useClaimDetails } from '@/hooks/use-claim-details';
import { Button } from '@/components/ui/button';
import { ClaimDetailsView } from './claim-details-view';
import { ClaimSummaryPanel } from './claim-summary-panel';
import { ReplyDraftsPanel } from './reply-drafts-panel';
import { ClaimHistoryPanel } from './claim-history-panel';
import { AssessorAssignmentForm } from './assessor-assignment-form';
import { BeginAssessmentButton } from './begin-assessment-button';
import { AssessmentCompletionForm } from './assessment-completion-form';
import { ClaimAssessmentView } from './claim-assessment-view';
import { ClaimDecisionForm } from './claim-decision-form';
import { ClaimDecisionView } from './claim-decision-view';
import { ActionCompletionForm } from './action-completion-form';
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
        <>
          <ClaimDetailsView claim={result.data} />
          <ClaimSummaryPanel
            key={`summary:${result.data.id}:${result.data.version}:${accessToken}`}
            claimId={result.data.id}
            accessToken={accessToken}
          />
          {(staffRole === 'ADMIN' || staffRole === 'SUPPORT_STAFF') && (
            <ReplyDraftsPanel
              key={`drafts:${result.data.id}:${result.data.version}:${accessToken}`}
              claimId={result.data.id}
              accessToken={accessToken}
            />
          )}
          <ClaimAssessmentView assessment={result.data.assessment} />
          <ClaimDecisionView decision={result.data.decision} />
          <ClaimCompletionView completion={result.data.completion} />
          {canAssignAssessor && result.data.status === 'SUBMITTED' && (
            <AssessorAssignmentForm
              key={`${result.data.id}:${result.data.version}`}
              claimId={result.data.id}
              expectedVersion={result.data.version}
              accessToken={accessToken}
              onAssigned={() => {
                setRefreshKey((current) => current + 1);
                onClaimChanged?.();
              }}
            />
          )}
          {warehouseStaffId !== null &&
            result.data.assignedAssessor?.id === warehouseStaffId &&
            result.data.status === 'SUBMITTED' && (
              <BeginAssessmentButton
                key={`${result.data.id}:${result.data.version}:${accessToken}`}
                claimId={result.data.id}
                expectedVersion={result.data.version}
                accessToken={accessToken}
                onStarted={() => {
                  setRefreshKey((current) => current + 1);
                  onClaimChanged?.();
                }}
              />
            )}
          {warehouseStaffId !== null &&
            result.data.assignedAssessor?.id === warehouseStaffId &&
            result.data.status === 'ASSESSMENT' && (
              <AssessmentCompletionForm
                key={`${result.data.id}:${result.data.version}:${accessToken}`}
                claimId={result.data.id}
                expectedVersion={result.data.version}
                accessToken={accessToken}
                onCompleted={() => {
                  setRefreshKey((current) => current + 1);
                  onClaimChanged?.();
                }}
              />
            )}
          {canAssignAssessor && result.data.status === 'DECISION_PENDING' && (
            <ClaimDecisionForm
              key={`${result.data.id}:${result.data.version}:${accessToken}`}
              claimId={result.data.id}
              expectedVersion={result.data.version}
              accessToken={accessToken}
              onRecorded={() => {
                setRefreshKey((current) => current + 1);
                onClaimChanged?.();
              }}
            />
          )}
          {result.data.status === 'ACTION_IN_PROGRESS' &&
            (result.data.decision?.outcome === 'REPAIR' ||
              result.data.decision?.outcome === 'REPLACEMENT') &&
            (canAssignAssessor ||
              (warehouseStaffId !== null &&
                result.data.assignedAssessor?.id === warehouseStaffId)) && (
              <ActionCompletionForm
                key={`${result.data.id}:${result.data.version}:${accessToken}`}
                claimId={result.data.id}
                expectedVersion={result.data.version}
                accessToken={accessToken}
                onCompleted={() => {
                  setRefreshKey((current) => current + 1);
                  onClaimChanged?.();
                }}
              />
            )}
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
          <ClaimAttachmentsPanel
            key={`photos:${result.data.id}`}
            accessToken={accessToken}
            claimId={result.data.id}
            refreshVersion={photosRefreshVersion}
          />
          <ClaimHistoryPanel
            key={result.data.id}
            accessToken={accessToken}
            claimId={result.data.id}
          />
        </>
      );
      break;
  }

  return (
    <section className="system-card" aria-label="Claim details">
      <h2>Claim details</h2>
      <div className="flex flex-wrap gap-3">
        <Button
          type="button"
          variant="outline"
          disabled={result.status === 'checking'}
          onClick={() => setRefreshKey((current) => current + 1)}
        >
          Refresh details
        </Button>
        <Button type="button" variant="outline" onClick={onClose}>
          Close details
        </Button>
      </div>
      {content}
    </section>
  );
}
