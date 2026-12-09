import {
  Inject,
  Injectable,
  ServiceUnavailableException,
} from '@nestjs/common';
import { STORAGE_CLIENT } from './storage-client.provider.js';
import { SupabaseClient } from '@supabase/supabase-js';
import {
  ATTACHMENT_URL_TTL_SECONDS,
  AttachmentMimeType,
} from './attachment-policy.js';

@Injectable()
export class AttachmentStorageService {
  constructor(
    @Inject(STORAGE_CLIENT)
    private readonly client: SupabaseClient | null,
  ) {}

  async upload(
    bucket: string,
    objectPath: string,
    buffer: Uint8Array,
    mimeType: AttachmentMimeType,
  ): Promise<void> {
    if (this.client === null)
      throw new ServiceUnavailableException('Photo storage is not configured');

    try {
      const { error } = await this.client.storage
        .from(bucket)
        .upload(objectPath, buffer, {
          contentType: mimeType,
          //prevents overwriting an existing
          upsert: false,
        });

      if (error !== null) {
        throw new Error(error.message);
      }
    } catch {
      throw new ServiceUnavailableException('Unable to upload photo');
    }
  }

  async remove(bucket: string, objectPath: string): Promise<void> {
    if (this.client === null)
      throw new ServiceUnavailableException('Photo storage is not configured');

    try {
      const { error } = await this.client.storage
        .from(bucket)
        .remove([objectPath]);

      if (error !== null) {
        throw new Error(error.message);
      }
    } catch {
      throw new ServiceUnavailableException('Unable to remove photo');
    }
  }

  async createSignedUrl(bucket: string, objectPath: string): Promise<string> {
    if (this.client === null)
      throw new ServiceUnavailableException('Photo storage is not configured');

    try {
      const { data, error } = await this.client.storage
        .from(bucket)
        .createSignedUrl(objectPath, ATTACHMENT_URL_TTL_SECONDS);

      if (error !== null || !data?.signedUrl) {
        throw new Error();
      }

      return data.signedUrl;
    } catch {
      throw new ServiceUnavailableException(
        'Unable to create photo access URL',
      );
    }
  }
}
