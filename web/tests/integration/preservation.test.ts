import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { homeContent } from '@/lib/institutional-content';
import { navigationDestinations } from '@/lib/navigation';
import { localContentPages } from '@/data/local-content';

const root = resolve(process.cwd(), '..');

describe('consistência institucional da versão autônoma', () => {
  it('mantém uma Home completa sem consulta a serviços externos', () => {
    for (const paragraph of [
      homeContent.about,
      homeContent.infrastructure,
      homeContent.market,
      homeContent.installations,
    ]) {
      expect(paragraph.trim().length).toBeGreaterThan(10);
    }
    expect(homeContent.activities.length).toBeGreaterThan(0);
    for (const activity of homeContent.activities) {
      expect(activity.title.trim().length).toBeGreaterThan(0);
      expect(activity.text.trim().length).toBeGreaterThan(10);
    }
  });
  it('mantém os caminhos principais dentro da própria aplicação', () => {
    expect(navigationDestinations).toHaveLength(24);
    expect(new Set(navigationDestinations.map((item) => item.href)).size).toBe(24);
    for (const destination of navigationDestinations) {
      expect(destination.href).toMatch(/^\/(?!\/)/);
      expect(destination.href).not.toMatch(/^\/\//);
    }
  });
  it('não importa dados externos no catálogo de publicações', () => {
    expect(localContentPages).toHaveLength(32);
    const source = readFileSync(resolve(root, 'web/src/data/site-content.json'), 'utf8');
    expect(source).not.toMatch(/ntc\.eng\.br|wordpress|wp-(?:content|admin|json|includes)/i);
    for (const page of localContentPages) {
      expect(page.localPath).toMatch(/^\/(?!\/)/);
      expect(page).not.toHaveProperty('sourceUrl');
    }
    expect(existsSync(resolve(root, 'web/public/images/ntc-logo.png'))).toBe(true);
  });
});
