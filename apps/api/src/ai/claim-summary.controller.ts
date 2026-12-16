import {
  Controller,
  HttpCode,
  Inject,
  Param,
  ParseUUIDPipe,
  Post,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { StaffAuthGuard } from '../auth/staff-auth.guard.js';
import type { StaffRequest } from '../auth/staff-request.js';
import { ClaimSummaryService } from './claim-summary.service.js';
import { AI_CONFIGURATION, AiConfiguration } from './ai-configuration.js';

@Controller('claims')
@UseGuards(StaffAuthGuard)
export class ClaimSummaryController {
  constructor(
    private readonly summaryService: ClaimSummaryService,
    @Inject(AI_CONFIGURATION)
    private readonly configuration: AiConfiguration,
  ) {}

  @Post(':id/summary')
  @HttpCode(200)
  async generate(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    const summary = await this.summaryService.generate(claimId, request.staff);
    return { mode: this.configuration.mode, summary };
  }
}
