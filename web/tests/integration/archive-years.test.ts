import { describe, expect, it } from 'vitest';
import { archivePosts, groupPostsByYear, newsArchivePosts } from '@/lib/archive';

describe('organização anual de notícias e eventos', () => {
  it('inclui somente as 14 notícias, sem duplicação ou eventos', () => {
    const posts = newsArchivePosts();
    const groups = groupPostsByYear(posts);
    const grouped = groups.flatMap((group) => group.posts);

    expect(posts).toHaveLength(14);
    expect(grouped).toHaveLength(posts.length);
    expect(new Set(grouped.map((post) => post.slug)).size).toBe(posts.length);
    expect(new Set(grouped.map((post) => post.slug))).toEqual(
      new Set(posts.map((post) => post.slug)),
    );
    expect(posts.every((post) => !post.categorySlugs.includes('eventos'))).toBe(true);
    expect(posts.every((post) => !archivePosts('eventos').includes(post))).toBe(true);
  });

  it('inclui somente os quatro eventos publicados', () => {
    const events = archivePosts('eventos');
    const groups = groupPostsByYear(events);

    expect(events).toHaveLength(4);
    expect(groups.flatMap((group) => group.posts)).toHaveLength(events.length);
    const news = newsArchivePosts();
    expect(new Set([...news, ...events].map((post) => post.slug))).toEqual(
      new Set(archivePosts().map((post) => post.slug)),
    );
    expect(
      groups.every((group) => group.posts.every((post) => post.categorySlugs.includes('eventos'))),
    ).toBe(true);
  });

  it('ordena os anos e as notícias de cada ano da mais recente à mais antiga', () => {
    for (const posts of [newsArchivePosts(), archivePosts('eventos')]) {
      const groups = groupPostsByYear(posts);
      const years = groups.map((group) => group.year);
      expect(years).toEqual([...years].sort((a, b) => b.localeCompare(a)));

      for (const group of groups) {
        const dates = group.posts.map((post) => post.date);
        expect(dates).toEqual([...dates].sort((a, b) => b.localeCompare(a)));
        expect(group.posts.every((post) => post.date.startsWith(group.year))).toBe(true);
      }
    }
  });

  it('não altera os registros de entrada', () => {
    const original = newsArchivePosts();
    const input = [...original].reverse();
    const snapshot = input.map((post) => post.slug);

    groupPostsByYear(input);
    expect(input.map((post) => post.slug)).toEqual(snapshot);
  });
});
