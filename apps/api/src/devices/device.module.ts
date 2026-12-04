import { Module } from '@nestjs/common';
import { DevicesController } from './devices.controller.js';
import { DevicesService } from './devices.service.js';

@Module({
  providers: [DevicesService],
  controllers: [DevicesController],
})
export class DeviceModule {}
