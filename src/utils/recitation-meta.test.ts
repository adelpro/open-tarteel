import { createIntl, createIntlCache } from 'react-intl';
import { describe, expect, it } from 'vitest';

import arMessages from '@/locales/ar.json';
import deMessages from '@/locales/de.json';
import enMessages from '@/locales/en.json';
import { Riwaya } from '@/types';

import {
  formatRecitationStyle,
  formatRiwayaWithTariq,
  normalizeRecitationStyle,
} from './recitation-meta';

const makeIntl = (locale: 'ar' | 'en' | 'de') =>
  createIntl(
    {
      locale,
      messages:
        locale === 'ar'
          ? arMessages
          : locale === 'de'
            ? deMessages
            : enMessages,
    },
    createIntlCache()
  );

describe('recitation-meta', () => {
  it('keeps only murattal, mujawwad, and muallim when normalizing style', () => {
    expect(normalizeRecitationStyle('Murattal')).toBe('murattal');
    expect(normalizeRecitationStyle('mujawwad')).toBe('mujawwad');
    expect(normalizeRecitationStyle('Muallim')).toBe('muallim');
    expect(normalizeRecitationStyle('featured')).toBeUndefined();
    expect(normalizeRecitationStyle('archival')).toBeUndefined();
    expect(normalizeRecitationStyle('Kids repeat')).toBeUndefined();
    expect(normalizeRecitationStyle(null)).toBeUndefined();
  });

  it('formats Arabic Warsh tariq paths verbatim when populated and leaves null tariq plain', () => {
    const { formatMessage } = makeIntl('ar');

    expect(
      formatRiwayaWithTariq(
        { riwaya: Riwaya.Warsh, tariqCode: 'azraq', tariqName: 'الأَزْرَق' },
        formatMessage
      )
    ).toBe('ورش عن طريق الأزرق');

    expect(
      formatRiwayaWithTariq(
        {
          riwaya: Riwaya.Warsh,
          tariqCode: 'asbahani',
          tariqName: 'الأَصْبَهَانِي',
        },
        formatMessage
      )
    ).toBe('ورش عن طريق الأصبهاني');

    expect(
      formatRiwayaWithTariq(
        {
          riwaya: Riwaya.Qaloon,
          tariqCode: 'abu_nashit',
          tariqName: 'أَبِي نَشِيط',
        },
        formatMessage
      )
    ).toBe('قالون عن طريق أبي نشيط');

    expect(formatRiwayaWithTariq({ riwaya: Riwaya.Warsh }, formatMessage)).toBe(
      'ورش'
    );
  });

  it('formats English/German tariq paths and localized styles cleanly', () => {
    const en = makeIntl('en');
    const ar = makeIntl('ar');
    const de = makeIntl('de');

    expect(
      formatRiwayaWithTariq(
        { riwaya: Riwaya.Warsh, tariqCode: 'azraq' },
        en.formatMessage
      )
    ).toBe('Warsh (al-Azraq)');
    expect(
      formatRiwayaWithTariq(
        { riwaya: Riwaya.Warsh, tariqCode: 'azraq' },
        de.formatMessage
      )
    ).toBe('Warsh (al-Azraq)');

    expect(formatRecitationStyle('murattal', ar.formatMessage)).toBe('مرتل');
    expect(formatRecitationStyle('mujawwad', ar.formatMessage)).toBe('مجود');
    expect(formatRecitationStyle('muallim', ar.formatMessage)).toBe('معلم');
    expect(formatRecitationStyle('murattal', en.formatMessage)).toBe(
      'Murattal'
    );
    expect(formatRecitationStyle(undefined, ar.formatMessage)).toBeNull();
  });
});
