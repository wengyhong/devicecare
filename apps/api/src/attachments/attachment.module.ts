import { DynamicModule, Module } from '@nestjs/common';
import { AttachmentService } from './attachment.service.js';
import {
  createStorageClientProvider,
  STORAGE_BUCKET,
  STORAGE_CLIENT,
} from './storage-client.provider.js';
import { AttachmentStorageService } from './attachment-storage.service.js';
import { DEFAULT_ATTACHMENT_BUCKET } from './attachment-policy.js';
import { AttachmentController } from './attachment.controller.js';

@Module({
  providers: [AttachmentService],
  exports: [AttachmentService],
})
export class AttachmentModule {
  static register(
    supabaseUrl: string,
    secretKey: string | undefined,
    bucket: string = DEFAULT_ATTACHMENT_BUCKET,
  ): DynamicModule {
    return {
      module: AttachmentModule,
      controllers: [AttachmentController],
      providers: [
        createStorageClientProvider(supabaseUrl, secretKey),
        AttachmentStorageService,
        {
          provide: STORAGE_BUCKET,
          useValue: bucket,
        },
      ],
      exports: [STORAGE_CLIENT],
    };
  }
}
