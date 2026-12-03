import { localContentPages } from '@/data/local-content';
import { currentTeam } from '@/lib/current-team';
import { navigationDestinations } from '@/lib/navigation';

export function sitemapPaths(): string[] {
  return [
    ...new Set([
      ...navigationDestinations.map((item) => item.href),
      ...localContentPages.filter((page) => page.kind === 'post').map((page) => page.localPath),
      ...currentTeam.map((member) => `/equipe/${member.slug}/`),
    ]),
  ].sort();
}
