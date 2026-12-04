import { BadRequestException } from '@nestjs/common';
import { MailController } from './mail.controller';

describe('private campaign recipients', () => {
  const request = { user: { id: 'owner' } } as any;
  const mailService = { send: jest.fn().mockResolvedValue({ sent: true }), fetchInlineImage: jest.fn() };
  const brand = { loadBrandData: jest.fn().mockResolvedValue({ brandText: 'Studio' }) };
  const controller = new MailController(mailService as any, brand as any);

  beforeEach(() => jest.clearAllMocks());

  it('accepts a BCC-only campaign and does not expose recipients in To', async () => {
    await controller.send(request, { to: [], bcc: ['one@example.test', 'two@example.test'], subject: 'Gallery ready', text: 'Your photos' });
    expect(mailService.send).toHaveBeenCalledWith(expect.objectContaining({ to: [], bcc: ['one@example.test', 'two@example.test'], fromName: 'Studio' }));
  });

  it('still rejects an empty recipient list', async () => {
    await expect(controller.send(request, { to: [], bcc: [], subject: 'Gallery ready', text: 'Your photos' })).rejects.toBeInstanceOf(BadRequestException);
    expect(mailService.send).not.toHaveBeenCalled();
  });
});
