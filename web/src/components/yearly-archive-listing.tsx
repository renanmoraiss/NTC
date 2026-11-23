import ArchiveListing from './archive-listing';
import { archivePosts, groupPostsByYear, newsArchivePosts } from '@/lib/archive';
import styles from './institutional-page.module.css';

type ArchiveKind = 'noticias' | 'eventos';

function recordCountLabel(count: number): string {
  return `${count} ${count === 1 ? 'registro' : 'registros'}`;
}

export default function YearlyArchiveListing({ kind }: { kind: ArchiveKind }) {
  const posts = kind === 'noticias' ? newsArchivePosts() : archivePosts('eventos');
  const groups = groupPostsByYear(posts);
  const label = kind === 'noticias' ? 'notícias' : 'eventos';
  const yearRange = `${groups[groups.length - 1]?.year}–${groups[0]?.year}`;

  if (!posts.length) return <p>Nenhum registro disponível nesta categoria.</p>;

  return (
    <section
      className={styles.yearlyArchive}
      id={`inicio-${kind}`}
      aria-label={`Arquivo de ${label} por ano`}
    >
      <div className={styles.archiveSummary}>
        <strong>{recordCountLabel(posts.length)}</strong>
        <span>{yearRange}</span>
      </div>

      <nav className={styles.archiveYearNav} aria-label={`Navegar por ano de ${label}`}>
        {groups.map(({ year, posts: entries }) => (
          <a key={year} href={`#${kind}-${year}`}>
            <span>{year}</span>
            <small>{entries.length}</small>
          </a>
        ))}
      </nav>

      <div className={styles.archiveYearGroups}>
        {groups.map(({ year, posts: entries }) => (
          <section
            className={styles.archiveYearGroup}
            id={`${kind}-${year}`}
            key={year}
            aria-labelledby={`titulo-${kind}-${year}`}
          >
            <div data-reveal="" className={styles.archiveYearHeading}>
              <h2 id={`titulo-${kind}-${year}`}>{year}</h2>
              <span>{recordCountLabel(entries.length)}</span>
            </div>
            <ArchiveListing selectedPosts={entries} />
          </section>
        ))}
      </div>

      <div className={styles.archiveFooter}>
        <a className={styles.publicationsBackToTop} href={`#inicio-${kind}`}>
          <span aria-hidden="true">↑</span>
          Voltar ao topo
        </a>
      </div>
    </section>
  );
}
