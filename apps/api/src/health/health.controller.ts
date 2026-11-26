import { Controller, Get } from '@nestjs/common';

@Controller('health')
export class HealthController {
  @Get()
  getHealth() {
    return {
      status: 'ok',
      service: 'devicecare-api',
      version: '0.1.0',
      timestamp: new Date().toISOString(),
      checks: { application: 'up', database: 'not_configured' },
    };
  }
}
