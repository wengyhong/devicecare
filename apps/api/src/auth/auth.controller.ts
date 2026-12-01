import { StaffAuthGuard } from './staff-auth.guard.js';
import type { StaffRequest } from './staff-request.js';
import type { StaffAccess } from './staff-access.service.js';
import {
  Controller,
  Get,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
@Controller('auth')
@UseGuards(StaffAuthGuard)
export class AuthController {
  @Get('me')
  getMe(@Req() request: StaffRequest): StaffAccess {
    if (!request.staff) {
      throw new UnauthorizedException();
    }

    return request.staff;
  }
}
