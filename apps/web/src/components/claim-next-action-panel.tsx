import type { ReactNode } from 'react';
import type { ClaimDetails } from '@/claims/claim-details';
import { AssessorAssignmentForm } from './assessor-assignment-form';
import { BeginAssessmentButton } from './begin-assessment-button';
import { AssessmentCompletionForm } from './assessment-completion-form';
import { ClaimDecisionForm } from './claim-decision-form';
import { ActionCompletionForm } from './action-completion-form';

type Props = {
  claim: ClaimDetails;
  accessToken: string;
  canAssignAssessor: boolean;
  warehouseStaffId: string | null;
  onChanged: () => void;
};

export function ClaimNextActionPanel({
  claim,
  accessToken,
  canAssignAssessor,
  warehouseStaffId,
  onChanged,
}: Props) {
  const assignedWarehouseStaff =
    warehouseStaffId !== null &&
    claim.assignedAssessor?.id === warehouseStaffId;
  const input = {
    claimId: claim.id,
    expectedVersion: claim.version,
    accessToken,
  };
  let action: ReactNode = null;

  if (canAssignAssessor && claim.status === 'SUBMITTED') {
    action = <AssessorAssignmentForm {...input} onAssigned={onChanged} />;
  } else if (assignedWarehouseStaff && claim.status === 'SUBMITTED') {
    action = <BeginAssessmentButton {...input} onStarted={onChanged} />;
  } else if (assignedWarehouseStaff && claim.status === 'ASSESSMENT') {
    action = <AssessmentCompletionForm {...input} onCompleted={onChanged} />;
  } else if (
    canAssignAssessor &&
    claim.status === 'DECISION_PENDING' &&
    claim.decision === null
  ) {
    action = <ClaimDecisionForm {...input} onRecorded={onChanged} />;
  } else if (
    claim.status === 'ACTION_IN_PROGRESS' &&
    (claim.decision?.outcome === 'REPAIR' ||
      claim.decision?.outcome === 'REPLACEMENT') &&
    (canAssignAssessor || assignedWarehouseStaff)
  ) {
    action = <ActionCompletionForm {...input} onCompleted={onChanged} />;
  }

  return (
    <section aria-label="Next action" className="grid gap-4">
      <h3>Next action</h3>
      <div className="px-2 py-4 sm:px-6 sm:py-6">
        <div className="mx-auto grid w-full min-w-0 max-w-3xl gap-3 rounded-xl border border-border bg-surface-subtle p-5 text-sm sm:p-6">
          {action ?? (
            <p>
              {claim.status === 'RESOLVED'
                ? 'No further workflow actions.'
                : 'No workflow action is available for your role at this stage.'}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
