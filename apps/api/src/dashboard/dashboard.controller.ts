import {
  Controller,
  Get,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { StaffAuthGuard } from '../auth/staff-auth.guard.js';
import { DashboardService } from './dashboard.service.js';
import { StaffRequest } from '../auth/staff-request.js';
import { DashboardSummary } from './dashboard-summary.js';

@Controller('dashboard')
@UseGuards(StaffAuthGuard)
export class DashboardController {
  constructor(private readonly dashboardService: DashboardService) {}

  @Get()
  getSummary(@Req() request: StaffRequest): Promise<DashboardSummary> {
    if (!request.staff) {
      throw new UnauthorizedException();
    }
    return this.dashboardService.getSummary(request.staff);
  }
}
