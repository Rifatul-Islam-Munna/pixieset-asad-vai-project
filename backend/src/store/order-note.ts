import { BadRequestException } from '@nestjs/common';

export const MAX_ORDER_NOTE_LENGTH = 1000;

export function normalizeOrderNote(value: unknown): string {
  if (value == null) return '';
  if (typeof value !== 'string' || value.length > MAX_ORDER_NOTE_LENGTH) {
    throw new BadRequestException('Order notes must be text and at most 1000 characters');
  }
  return value.trim();
}
