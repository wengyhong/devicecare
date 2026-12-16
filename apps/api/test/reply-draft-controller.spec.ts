import 'reflect-metadata';
import { expect, it, jest } from '@jest/globals';
import { ReplyDraftController } from '../src/ai/reply-draft.controller.js';
import type { ReplyDraftService } from '../src/ai/reply-draft.service.js';
import type { StaffRequest } from '../src/auth/staff-request.js';

it('rejects a missing verified staff context before creating a reply draft', async () => {
  const create = jest.fn<ReplyDraftService['create']>();
  const controller = new ReplyDraftController({
    create,
  } as unknown as ReplyDraftService);
  await expect(
    controller.create('fictional-claim', {} as StaffRequest),
  ).rejects.toMatchObject({ status: 401 });
  expect(create).not.toHaveBeenCalled();
});

it('rejects a missing verified staff context before listing reply drafts', async () => {
  const list = jest.fn<ReplyDraftService['list']>();
  const controller = new ReplyDraftController({
    list,
  } as unknown as ReplyDraftService);
  await expect(
    controller.list('fictional-claim', {} as StaffRequest),
  ).rejects.toMatchObject({ status: 401 });
  expect(list).not.toHaveBeenCalled();
});

it('rejects a missing verified staff context before editing a reply draft', async () => {
  const update = jest.fn<ReplyDraftService['update']>();
  const controller = new ReplyDraftController({
    update,
  } as unknown as ReplyDraftService);
  await expect(
    controller.update(
      'fictional-claim',
      'fictional-draft',
      {
        subject: 'Fictional update',
        body: 'Awaiting assessment.',
        references: [{ source: 'claim', field: 'status' }],
        expectedVersion: 1,
      },
      {} as StaffRequest,
    ),
  ).rejects.toMatchObject({ status: 401 });
  expect(update).not.toHaveBeenCalled();
});

it('rejects a missing verified staff context before reviewing a reply draft', async () => {
  const review = jest.fn<ReplyDraftService['review']>();
  const controller = new ReplyDraftController({
    review,
  } as unknown as ReplyDraftService);
  await expect(
    controller.review(
      'fictional-claim',
      'fictional-draft',
      { expectedVersion: 1 },
      {} as StaffRequest,
    ),
  ).rejects.toMatchObject({ status: 401 });
  expect(review).not.toHaveBeenCalled();
});
