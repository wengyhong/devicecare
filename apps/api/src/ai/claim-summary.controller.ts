import {
  Controller,
  HttpCode,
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

@Controller('claims')
@UseGuards(StaffAuthGuard)
export class ClaimSummaryController {
  constructor(private readonly summaryService: ClaimSummaryService) {}

  @Post(':id/summary')
  @HttpCode(200)
  async generate(
    @Param('id', new ParseUUIDPipe()) claimId: string,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();

    const summary = await this.summaryService.generate(claimId, request.staff);
    return { mode: 'mock' as const, summary };
  }
}
