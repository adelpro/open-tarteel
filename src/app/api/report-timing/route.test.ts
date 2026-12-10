import { NextRequest } from 'next/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const sendMailMock = vi.fn();

vi.mock('@/utils/node-mailer', () => ({
  isMailConfigured: true,
  mailOptions: { from: 'noreply@example.com', to: 'team@example.com' },
  getTransporter: () => ({ sendMail: sendMailMock }),
}));

import { POST } from './route';

const makeRequest = (body: unknown, ip = '198.51.100.1') =>
  new NextRequest('http://localhost/api/report-timing', {
    method: 'POST',
    headers: {
      'content-type': 'application/json',
      'x-forwarded-for': ip,
    },
    body: JSON.stringify(body),
  });

const validPayload = {
  source: 'quran.foundation',
  moshafId: '7',
  surah: 1,
  ayah: 3,
  wordIndex: 2,
  positionMs: 12340,
  leadMs: 500,
  direction: 'early',
  comment: 'Highlighted slightly early',
  deepLink: '/reciter/quran.foundation-7?moshafId=7&surah=1&t=12',
};

describe('POST /api/report-timing', () => {
  beforeEach(() => {
    sendMailMock.mockReset();
    sendMailMock.mockResolvedValue({ messageId: 'ok' });
  });

  it('rejects missing or invalid payload fields with 422', async () => {
    const missingField = await POST(
      makeRequest({ ...validPayload, source: '' }, '198.51.100.10')
    );
    expect(missingField.status).toBe(422);

    const invalidSurah = await POST(
      makeRequest({ ...validPayload, surah: 999 }, '198.51.100.11')
    );
    expect(invalidSurah.status).toBe(422);

    const invalidLink = await POST(
      makeRequest(
        { ...validPayload, deepLink: 'javascript:alert(1)' },
        '198.51.100.12'
      )
    );
    expect(invalidLink.status).toBe(422);
    expect(sendMailMock).not.toHaveBeenCalled();
  });

  it('sanitises comment and renders deep link as an anchor in email', async () => {
    const response = await POST(
      makeRequest(
        {
          ...validPayload,
          comment: '<script>alert("xss")</script>Too early on word 2',
        },
        '198.51.100.20'
      )
    );

    expect(response.status).toBe(200);
    expect(sendMailMock).toHaveBeenCalledTimes(1);
    const mail = sendMailMock.mock.calls[0]?.[0] as {
      html: string;
      text: string;
    };
    expect(mail.html).not.toContain('<script>');
    expect(mail.html).toContain('Too early on word 2');
    expect(mail.html).toContain(
      '<a href="/reciter/quran.foundation-7?moshafId=7&amp;surah=1&amp;t=12">/reciter/quran.foundation-7?moshafId=7&amp;surah=1&amp;t=12</a>'
    );
    expect(mail.text).toContain(validPayload.deepLink);
  });

  it('rate-limits requests at 5 per minute per IP', async () => {
    const ip = '198.51.100.30';
    for (let index = 0; index < 5; index += 1) {
      const response = await POST(makeRequest(validPayload, ip));
      expect(response.status).toBe(200);
    }

    const sixth = await POST(makeRequest(validPayload, ip));
    expect(sixth.status).toBe(429);
    expect(sendMailMock).toHaveBeenCalledTimes(5);
  });
});
