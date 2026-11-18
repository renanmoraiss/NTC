import Image from 'next/image';
import Link from 'next/link';
import { archivePosts } from '@/lib/archive';
import { type LocalContentPage } from '@/data/local-content';
import { extractPostArticle, postExcerpt } from '@/lib/post-article';
import styles from './institutional-page.module.css';

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${value.slice(0, 10)}T12:00:00Z`),
  );
}

export default function ArchiveListing({
  category,
  selectedPosts,
}: {
  category?: string;
  selectedPosts?: LocalContentPage[];
}) {
  const posts = selectedPosts ?? archivePosts(category);
  if (!posts.length) return <p>Nenhuma publicação encontrada nesta categoria.</p>;

  return (
    <div className={styles.archive}>
      <div className={styles.newsCards}>
        {posts.map((post) => {
          const image = extractPostArticle(post)?.image;
          const src = image?.attrs.src;
          const label = post.categorySlugs.includes('eventos') ? 'Evento' : 'Notícia';
          return (
            <article className={styles.newsCard} key={post.slug}>
              {src && (
                <figure className={styles.newsCardFigure}>
                  <Link
                    href={post.localPath}
                    className={styles.newsCardImage}
                    aria-label={`Ler publicação: ${post.title}`}
                  >
                    <Image
                      src={src}
                      alt={image?.attrs.alt?.trim() || `Imagem do acervo: ${post.title}`}
                      width={image?.attrs.width || 1002}
                      height={image?.attrs.height || 501}
                      sizes="(max-width: 660px) 100vw, (max-width: 1024px) 50vw, 360px"
                    />
                  </Link>
                  <figcaption>Imagem do acervo do NTC</figcaption>
                </figure>
              )}
              <div className={styles.newsCardBody}>
                <div className={styles.newsCardMeta}>
                  <span>{label}</span>
                  <time dateTime={post.date.slice(0, 10)}>{formatDate(post.date)}</time>
                </div>
                <h3>
                  <Link href={post.localPath}>{post.title}</Link>
                </h3>
                <p className={styles.newsCardExcerpt}>{postExcerpt(post)}</p>
                <Link className={styles.newsCardAction} href={post.localPath}>
                  Ler publicação <span aria-hidden="true">→</span>
                </Link>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
