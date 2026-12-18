import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UseGuards,
} from '@nestjs/common';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import { AutomationGuard } from './automation-callback.guard.js';
import { NotificationPreviewService } from './notification-preview.service.js';
import { processSubmissionSchema } from './process-submission.schema.js';
import type { ProcessSubmissionInput } from './process-submission.schema.js';
import type { DeliveryConfirmation } from './delivery-confirmation.schema.js';

@Controller('internal/automation')
@UseGuards(AutomationGuard)
export class AutomationCallbackController {
  constructor(
    private readonly notificationPreviewService: NotificationPreviewService,
  ) {}

  @Post('claim-submitted')
  @HttpCode(HttpStatus.OK)
  processSubmission(
    @Body(new ZodValidationPipe(processSubmissionSchema))
    input: ProcessSubmissionInput,
  ): Promise<DeliveryConfirmation> {
    return this.notificationPreviewService.processSubmission(input.eventId);
  }

  @Post('assessment-overdue')
  @HttpCode(HttpStatus.OK)
  processAssessmentOverdue(
    @Body(new ZodValidationPipe(processSubmissionSchema))
    input: ProcessSubmissionInput,
  ): Promise<DeliveryConfirmation> {
    return this.notificationPreviewService.processAssessmentOverdue(
      input.eventId,
    );
  }

  @Post('decision-recorded')
  @HttpCode(HttpStatus.OK)
  processDecisionRecorded(
    @Body(new ZodValidationPipe(processSubmissionSchema))
    input: ProcessSubmissionInput,
  ): Promise<DeliveryConfirmation> {
    return this.notificationPreviewService.processDecisionRecorded(
      input.eventId,
    );
  }

  @Post('staff-email')
  @HttpCode(HttpStatus.OK)
  prepareStaffEmail(
    @Body(new ZodValidationPipe(processSubmissionSchema))
    input: ProcessSubmissionInput,
  ) {
    return this.notificationPreviewService.prepareStaffEmail(input.eventId);
  }
}
