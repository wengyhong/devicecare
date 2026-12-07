import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { PrismaService } from '../database/prisma.service.js';
import type { RegisterDeviceInput } from './register-device.schema.js';
import { StaffAccess } from '../auth/staff-access.service.js';
import { assertCanRegisterDevice } from './device-registration-access.js';
import { toPurchaseDate } from './purchase-date.js';
import { Prisma, StaffRole } from '../generated/prisma/client.js';
import type { LookupDeviceInput } from './lookup-device.schema.js';
@Injectable()
export class DevicesService {
  constructor(private readonly prisma: PrismaService) {}

  async register(input: RegisterDeviceInput, staff: StaffAccess) {
    assertCanRegisterDevice(staff, input.storeId);

    const store = await this.prisma.store.findUnique({
      where: {
        id: input.storeId,
      },
      select: {
        id: true,
      },
    });

    if (!store) {
      throw new NotFoundException('Store not found');
    }

    try {
      return await this.prisma.device.create({
        data: {
          serialNumber: input.serialNumber,
          brand: input.brand,
          modelName: input.modelName,

          purchase: {
            create: {
              storeId: store.id,
              purchasedOn: toPurchaseDate(input.purchasedOn),
              warrantyMonths: input.warrantyMonths,
            },
          },
        },
        include: { purchase: true },
      });
    } catch (error: unknown) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException(
          'Device registration conflicts with an existing record',
        );
      }

      throw error;
    }
  }

  async listRegistrationStores(staff: StaffAccess) {
    if (
      staff.role !== StaffRole.ADMIN &&
      staff.role !== StaffRole.STORE_STAFF
    ) {
      throw new ForbiddenException();
    }
    const where =
      staff.role === StaffRole.ADMIN ? {} : { id: { in: staff.storeIds } };

    return this.prisma.store.findMany({
      where,
      select: {
        id: true,
        code: true,
        name: true,
      },
      orderBy: { code: 'asc' },
    });
  }

  async lookup(input: LookupDeviceInput, staff: StaffAccess) {
    if (
      staff.role !== StaffRole.ADMIN &&
      staff.role !== StaffRole.STORE_STAFF
    ) {
      throw new ForbiddenException();
    }

    const purchase =
      staff.role === StaffRole.ADMIN
        ? {
            isNot: null,
          }
        : {
            is: {
              storeId: {
                in: staff.storeIds,
              },
            },
          };

    const result = await this.prisma.device.findFirst({
      where: {
        serialNumber: input.serialNumber,
        purchase,
      },
      include: { purchase: true },
    });

    if (result === null) {
      throw new NotFoundException('Device not found');
    }

    return result;
  }
}
