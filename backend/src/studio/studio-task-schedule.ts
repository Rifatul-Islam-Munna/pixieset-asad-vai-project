import { BadRequestException } from '@nestjs/common';

export function validateTaskSchedule(details: Record<string, unknown>, due: unknown) {
  const startDate = details.startDate;
  const startTime = details.startTime;
  if (startDate !== undefined && (typeof startDate !== 'string' || (startDate !== '' && (!/^\d{4}-\d{2}-\d{2}$/.test(startDate) || !Number.isFinite(Date.parse(startDate + 'T12:00:00Z')) || new Date(startDate + 'T12:00:00Z').toISOString().slice(0,10) !== startDate)))) {
    throw new BadRequestException('Invalid task start date');
  }
  if (startTime !== undefined && (typeof startTime !== 'string' || (startTime !== '' && (!startDate || !/^([01]\d|2[0-3]):[0-5]\d$/.test(startTime))))) {
    throw new BadRequestException('Invalid task start time');
  }
  if (typeof startDate === 'string' && startDate && due) {
    const deadline = new Date(String(due));
    if (Number.isFinite(deadline.getTime()) && deadline.toISOString().slice(0,10) < startDate) {
      throw new BadRequestException('Due date cannot be before the task start date.');
    }
  }
}
