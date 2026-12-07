import {
  Body,
  Controller,
  Get,
  InternalServerErrorException,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import { StaffAuthGuard } from '../auth/staff-auth.guard.js';
import { DevicesService } from './devices.service.js';
import { ZodValidationPipe } from '../common/zod-validation.pipe.js';
import {
  RegisterDeviceInput,
  registerDeviceSchema,
} from './register-device.schema.js';
import type { StaffRequest } from '../auth/staff-request.js';
import {
  LookupDeviceInput,
  lookupDeviceSchema,
} from './lookup-device.schema.js';

@Controller('devices')
@UseGuards(StaffAuthGuard)
export class DevicesController {
  constructor(private readonly devices: DevicesService) {}

  @Post()
  async register(
    @Body(new ZodValidationPipe(registerDeviceSchema))
    input: RegisterDeviceInput,
    @Req() request: StaffRequest,
  ) {
    if (!request.staff) {
      throw new UnauthorizedException();
    }

    const device = await this.devices.register(input, request.staff);

    if (device.purchase === null) {
      throw new InternalServerErrorException(
        'Device registration returned no purchase',
      );
    }

    return {
      id: device.id,
      serialNumber: device.serialNumber,
      brand: device.brand,
      modelName: device.modelName,
      purchase: {
        id: device.purchase.id,
        storeId: device.purchase.storeId,
        purchasedOn: device.purchase.purchasedOn.toISOString().slice(0, 10),
        warrantyMonths: device.purchase.warrantyMonths,
      },
    };
  }

  @Get('registration-stores')
  async listRegistrationStores(@Req() request: StaffRequest) {
    if (!request.staff) throw new UnauthorizedException();

    return this.devices.listRegistrationStores(request.staff);
  }

  @Get('lookup')
  async lookupDevice(
    @Query(new ZodValidationPipe(lookupDeviceSchema))
    input: LookupDeviceInput,

    @Req() request: StaffRequest,
  ) {
    if (!request.staff) throw new UnauthorizedException();
    const device = await this.devices.lookup(input, request.staff);

    if (device.purchase === null) {
      throw new InternalServerErrorException();
    }

    return {
      id: device.id,
      serialNumber: device.serialNumber,
      brand: device.brand,
      modelName: device.modelName,
      purchase: {
        id: device.purchase.id,
        storeId: device.purchase.storeId,
        purchasedOn: device.purchase.purchasedOn.toISOString().slice(0, 10),
        warrantyMonths: device.purchase.warrantyMonths,
      },
    };
  }
}
