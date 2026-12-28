export type ExpiryReminderSettings = {
  enabled:boolean;
  daysBefore:number;
  batchSize:number;
  subject:string;
  heading:string;
  message:string;
  buttonText:string;
  footerText:string;
};
export type ExpiryReminderStatus = "queued"|"sending"|"sent"|"failed"|"skipped";
export type ExpiryReminderOverview = {
  settings:ExpiryReminderSettings;
  smtpConfigured:boolean;
  lastRunAt:string|null;
  counts:Record<ExpiryReminderStatus,number>;
  recent:Array<{
    _id:string; customerId?:number; product:"client-gallery"|"studio-manager"; planName:string;
    expiresAt:string;status:ExpiryReminderStatus;attempts:number;lastError?:string;sentAt?:string;
  }>;
};
