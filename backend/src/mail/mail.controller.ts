import { BadRequestException, Body, Controller, Post, Req, UseGuards } from '@nestjs/common';
import { AuthGuard, type ExpressRequest } from 'src/lib/auth.guard';
import { BrandingEmailService, resolveSenderName } from './branding-email.service';
import { sanitizeEmailHtml } from './html-guard';
import { MailService } from './mail.service';

@Controller('mail')
@UseGuards(AuthGuard)
export class MailController {
  constructor(
    private readonly mailService: MailService,
    private readonly brandingEmailService: BrandingEmailService,
  ) {}

  @Post('send')
  async send(@Req() req: ExpressRequest, @Body() body: Record<string, any>) {
    const to = this.emailList(body.to);
    const cc = this.emailList(body.cc);
    const bcc = this.emailList(body.bcc);
    const replyTo = this.email(body.replyTo);
    const subject = this.text(body.subject, 180);
    const text = this.text(body.text, 8000);
    // Layouts are small once images travel as CID attachments; the generous cap
    // prevents any silent mid-tag truncation, and data: sources are stripped.
    const html = sanitizeEmailHtml(this.text(body.html, 400000));
    const senderName = this.text(body.senderName, 120);
    const inlineImages = Array.isArray(body.inlineImages) ? body.inlineImages.slice(0, 4) : [];
    const attachments = (await Promise.all(inlineImages.map((item: Record<string, unknown>, index: number) =>
      this.mailService.fetchInlineImage(
        this.text(item?.url, 12 * 1024 * 1024),
        this.text(item?.cid, 120) || `gallery-image-${index + 1}`,
        this.text(item?.filename, 140) || `gallery-image-${index + 1}.jpg`,
      ),
    ))).filter((item): item is NonNullable<typeof item> => Boolean(item));

    if (!to.length && !cc.length && !bcc.length) throw new BadRequestException('A valid recipient email is required');
    if (!subject) throw new BadRequestException('Email subject is required');
    if (!text && !html) throw new BadRequestException('Email body is required');

    // The From display name must be the studio's brand name (Settings →
    // Branding), never the platform default. Callers may override explicitly.
    const brand = senderName
      ? null
      : await this.brandingEmailService
          .loadBrandData(req.user.id)
          .catch(() => null);
    const fromName = resolveSenderName(senderName, brand);

    const result = await this.mailService.send({
      to,
      ...(cc.length ? { cc } : {}),
      ...(bcc.length ? { bcc } : {}),
      ...(replyTo ? { replyTo } : {}),
      subject,
      text,
      html,
      ...(fromName ? { fromName } : {}),
      ...(attachments.length ? { attachments } : {}),
    });

    return { data: { ...result, userId: req.user.id } };
  }

  private emailList(value: unknown) {
    const items = Array.isArray(value) ? value : typeof value === 'string' ? value.split(',') : [];
    return items.map((item) => this.email(item)).filter((item): item is string => Boolean(item));
  }

  private email(value: unknown) {
    const text = String(value ?? '').trim().toLowerCase();
    return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(text) ? text : '';
  }

  private text(value: unknown, max: number) {
    return String(value ?? '').trim().slice(0, max);
  }
}
