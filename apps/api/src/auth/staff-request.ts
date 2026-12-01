import { Request } from 'express';
import { StaffAccess } from './staff-access.service.js';

export interface StaffRequest extends Request {
  staff?: StaffAccess;
}
