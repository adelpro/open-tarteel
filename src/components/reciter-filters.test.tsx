import {
  cleanup,
  fireEvent,
  render,
  screen,
  within,
} from '@testing-library/react';
import { Provider } from 'jotai';
import { IntlProvider } from 'react-intl';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '@/locales/en.json';
import { LinkSource, Riwaya } from '@/types';

import ReciterFilters from './reciter-filters';

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = vi.fn(function (
    this: HTMLDialogElement
  ) {
    this.open = true;
  });
  HTMLDialogElement.prototype.close = vi.fn(function (this: HTMLDialogElement) {
    this.open = false;
  });
});

const callbacks = () => ({
  onSourcesChange: vi.fn(),
  onRiwiyatChange: vi.fn(),
  onDownloadableOnlyChange: vi.fn(),
  onFollowAlongOnlyChange: vi.fn(),
  onProvidersChange: vi.fn(),
});

const renderFilters = (
  overrides: {
    followAlongOnly?: boolean;
    enabledProviders?: LinkSource[];
  } = {},
  cbs = callbacks()
) => {
  render(
    <Provider>
      <IntlProvider locale="en" messages={en}>
        <ReciterFilters
          availableSources={[
            { value: LinkSource.QURAN_FOUNDATION, label: 'Quran Foundation' },
          ]}
          availableRiwiyat={[{ value: Riwaya.Hafs, label: 'Hafs' }]}
          selectedSources={[]}
          selectedRiwiyat={[]}
          onSourcesChange={cbs.onSourcesChange}
          onRiwiyatChange={cbs.onRiwiyatChange}
          downloadableOnly={false}
          onDownloadableOnlyChange={cbs.onDownloadableOnlyChange}
          followAlongOnly={overrides.followAlongOnly ?? false}
          onFollowAlongOnlyChange={cbs.onFollowAlongOnlyChange}
          enabledProviders={
            overrides.enabledProviders ?? [
              LinkSource.QURAN_FOUNDATION,
              LinkSource.ITQAN,
            ]
          }
          onProvidersChange={cbs.onProvidersChange}
          resultCount={3}
        />
      </IntlProvider>
    </Provider>
  );
  fireEvent.click(screen.getByRole('button', { name: /Filters/ }));
  return cbs;
};

const disclosure = (title: string): HTMLDetailsElement => {
  const element = screen.getByText(title).closest('details');
  if (!(element instanceof HTMLDetailsElement)) {
    throw new Error(`No disclosure found for ${title}`);
  }
  return element;
};

describe('ReciterFilters', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('toggles the follow-along switch', () => {
    const cbs = renderFilters();

    const toggle = screen.getByRole('switch', { name: 'Follow-along' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    fireEvent.click(toggle);
    expect(cbs.onFollowAlongOnlyChange).toHaveBeenCalledWith(true);
  });

  it('counts the follow-along filter as active', () => {
    renderFilters({ followAlongOnly: true });

    expect(screen.getByText('1')).toBeInTheDocument();
  });

  it('clears the follow-along filter along with the others', () => {
    const cbs = renderFilters({ followAlongOnly: true });

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(cbs.onSourcesChange).toHaveBeenCalledWith([]);
    expect(cbs.onRiwiyatChange).toHaveBeenCalledWith([]);
    expect(cbs.onDownloadableOnlyChange).toHaveBeenCalledWith(false);
    expect(cbs.onFollowAlongOnlyChange).toHaveBeenCalledWith(false);
  });

  it('puts the riwaya checkboxes inside a closable disclosure', () => {
    renderFilters();

    const summary = screen.getByText('Riwaya').closest('summary');
    expect(summary).toBeInTheDocument();
    expect(summary?.parentElement).toHaveAttribute('open');
    expect(
      summary?.parentElement?.querySelector('input[type=checkbox]')
    ).toBeInTheDocument();
  });

  it('still toggles a riwaya checkbox inside the disclosure', () => {
    const cbs = renderFilters();

    fireEvent.click(screen.getByRole('checkbox', { name: 'Hafs' }));
    expect(cbs.onRiwiyatChange).toHaveBeenCalledWith([Riwaya.Hafs]);
  });

  it('keeps the sources section collapsed after a remount', () => {
    renderFilters();

    const details = disclosure('Source');
    expect(details).toHaveAttribute('open');
    details.open = false;
    fireEvent(details, new Event('toggle'));
    expect(localStorage.getItem('filters-sources-open')).toBe('false');

    cleanup();
    renderFilters();
    expect(disclosure('Source')).not.toHaveAttribute('open');
  });

  it('remembers the riwaya section independently of sources', () => {
    renderFilters();

    const details = disclosure('Riwaya');
    details.open = false;
    fireEvent(details, new Event('toggle'));

    expect(localStorage.getItem('filters-riwayat-open')).toBe('false');
    expect(localStorage.getItem('filters-sources-open')).toBeNull();
  });

  it('keeps a single scroll container inside an open flex-column dialog', () => {
    renderFilters();

    const dialog = screen.getByRole('dialog');
    expect(dialog.className).toContain('open:flex');
    expect(dialog.className).toContain('open:flex-col');
    expect(dialog.className).toContain('overflow-hidden');
    expect(dialog.className).not.toContain('lg:h-fit');

    const children = [...dialog.children] as HTMLElement[];
    expect(children).toHaveLength(3);
    expect(children[0].className).toContain('shrink-0');
    expect(children[1].className).toContain('min-h-0');
    expect(children[1].className).toContain('flex-1');
    expect(children[1].className).toContain('overflow-y-auto');
    expect(children[1].className).not.toContain('calc(80dvh');
    expect(children[2].className).toContain('shrink-0');
  });

  it('lists every provider, including ones with no reciters loaded', () => {
    renderFilters();

    const providers = within(disclosure('Providers'));
    expect(providers.getByRole('checkbox', { name: /^Itqan/ })).toBeChecked();
    expect(
      providers.getByRole('checkbox', { name: /^MP3 Quran(?! v4)/ })
    ).not.toBeChecked();
    expect(
      providers.getByRole('checkbox', { name: /^Qurani\.ai/ })
    ).not.toBeChecked();
  });

  it('turns a provider on', () => {
    const cbs = renderFilters();

    const providers = within(disclosure('Providers'));
    fireEvent.click(
      providers.getByRole('checkbox', { name: /^MP3 Quran(?! v4)/ })
    );

    expect(cbs.onProvidersChange).toHaveBeenCalledWith([
      LinkSource.QURAN_FOUNDATION,
      LinkSource.ITQAN,
      LinkSource.MP3QURAN,
    ]);
    expect(cbs.onSourcesChange).not.toHaveBeenCalled();
  });

  it('turns a provider off', () => {
    const cbs = renderFilters();

    const providers = within(disclosure('Providers'));
    fireEvent.click(providers.getByRole('checkbox', { name: /^Itqan/ }));

    expect(cbs.onProvidersChange).toHaveBeenCalledWith([
      LinkSource.QURAN_FOUNDATION,
    ]);
  });

  it('keeps the last enabled provider on', () => {
    const cbs = renderFilters({ enabledProviders: [LinkSource.ITQAN] });

    const providers = within(disclosure('Providers'));
    fireEvent.click(providers.getByRole('checkbox', { name: /^Itqan/ }));

    expect(cbs.onProvidersChange).toHaveBeenCalledWith([LinkSource.ITQAN]);
  });

  it('does not clear the provider switches with the filters', () => {
    const cbs = renderFilters();

    fireEvent.click(screen.getByRole('button', { name: 'Clear all' }));
    expect(cbs.onProvidersChange).not.toHaveBeenCalled();
  });
});
