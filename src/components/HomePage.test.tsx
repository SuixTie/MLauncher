import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, waitFor, fireEvent } from '@testing-library/react';
import '@testing-library/jest-dom/vitest';
import HomePage from './HomePage';
import * as newsModule from '../types/news';
import type { MinecraftArticle } from '../types/news';

/**
 * HomePage news spec.
 *
 * Target behavior (matches the current design):
 * - HomePage loads news via fetchMinecraftNews() from src/types/news.ts
 * - HomePage does NOT make direct HTTP requests to Mojang APIs
 * - No hardcoded fallback news data; errors render an error message
 * - News cards open their article URL in a new tab (window.open fallback)
 * - Broken images fall back to the ⛏️ placeholder
 * - Loading state renders 6 skeleton cards
 */

const testArticles: MinecraftArticle[] = [
  {
    title: 'Test News 1',
    url: 'https://test.com/1',
    image_url: 'https://test.com/image1.jpg',
    description: 'Test description 1',
    date: 'Jan 5, 2024',
    category: 'release',
  },
  {
    title: 'Test News 2',
    url: 'https://test.com/2',
    image_url: 'https://test.com/image2.jpg',
    description: 'Test description 2',
    date: 'Feb 1, 2024',
    category: 'snapshot',
  },
];

describe('HomePage news', () => {
  const originalFetch = globalThis.fetch;
  const originalOpen = window.open;

  beforeEach(() => {
    vi.clearAllMocks();
  });

  afterEach(() => {
    vi.restoreAllMocks();
    globalThis.fetch = originalFetch;
    window.open = originalOpen;
  });

  it('renders articles from fetchMinecraftNews without direct Mojang HTTP calls', async () => {
    const mockFetchMinecraftNews = vi.spyOn(newsModule, 'fetchMinecraftNews');
    mockFetchMinecraftNews.mockResolvedValue(testArticles);

    const fetchSpy = vi.fn();
    globalThis.fetch = fetchSpy as any;

    render(<HomePage />);

    await waitFor(() => {
      expect(screen.getByText('Test News 1')).toBeInTheDocument();
    });
    expect(screen.getByText('Test News 2')).toBeInTheDocument();
    expect(mockFetchMinecraftNews).toHaveBeenCalled();
    expect(fetchSpy).not.toHaveBeenCalled();

    // No legacy carousel navigation buttons
    expect(screen.queryByText('‹')).not.toBeInTheDocument();
    expect(screen.queryByText('›')).not.toBeInTheDocument();
  });

  it('shows an error message when news loading fails', async () => {
    vi.spyOn(newsModule, 'fetchMinecraftNews').mockRejectedValue(new Error('API Error'));

    globalThis.fetch = vi.fn().mockRejectedValue(new Error('Network error')) as any;

    render(<HomePage />);

    await waitFor(() => {
      expect(screen.getByText(/Couldn’t load news/i)).toBeInTheDocument();
    });

    // No stale hardcoded fallback content
    expect(screen.queryByText(/Minecraft 24.51 Snapshot/i)).not.toBeInTheDocument();
  });

  it('shows 6 skeleton cards while news is loading', async () => {
    vi.spyOn(newsModule, 'fetchMinecraftNews').mockImplementation(
      () => new Promise(() => {})
    );

    const { container } = render(<HomePage />);

    await waitFor(() => {
      const skeletons = container.querySelectorAll('.home-news__item--skeleton');
      expect(skeletons.length).toBe(6);
    });
  });

  it('opens the article URL in a new tab when a card is clicked', async () => {
    vi.spyOn(newsModule, 'fetchMinecraftNews').mockResolvedValue(testArticles);

    const mockOpen = vi.fn();
    window.open = mockOpen as any;

    const { container } = render(<HomePage />);

    await waitFor(() => {
      expect(container.querySelectorAll('.home-news__item').length).toBeGreaterThan(0);
    });

    const firstCard = container.querySelector('.home-news__item') as HTMLElement;
    fireEvent.click(firstCard);

    // Tauri shell open fails in jsdom, so the window.open fallback must fire
    await waitFor(() => {
      expect(mockOpen).toHaveBeenCalled();
    });
    expect(mockOpen.mock.calls[0][1]).toBe('_blank');
  });

  it('shows the ⛏️ fallback when a news image fails to load', async () => {
    vi.spyOn(newsModule, 'fetchMinecraftNews').mockResolvedValue(testArticles);

    const { container } = render(<HomePage />);

    await waitFor(() => {
      expect(container.querySelector('.home-news__item img')).toBeInTheDocument();
    });

    const img = container.querySelector('.home-news__item img') as HTMLImageElement;
    fireEvent.error(img);

    await waitFor(() => {
      expect(img).not.toBeVisible();
      expect(container.querySelector('.home-news__fallback')).toBeVisible();
    });
  });

  it('renders hero and recent instances sections', async () => {
    vi.spyOn(newsModule, 'fetchMinecraftNews').mockResolvedValue([]);

    render(<HomePage />);

    await waitFor(() => {
      expect(screen.getByRole('region', { name: /Continue playing/i })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /^Instances$/i })).toBeInTheDocument();
      expect(screen.getByRole('heading', { name: /News/i })).toBeInTheDocument();
    });
  });
});
