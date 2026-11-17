import Image from 'next/image';
import Link from 'next/link';
import { archivePosts, isPlaceholder } from '@/lib/archive';
import { type ContentNode, type LocalContentPage } from '@/data/local-content';
import styles from './institutional-page.module.css';

function formatDate(value: string): string {
  return new Intl.DateTimeFormat('pt-BR', { dateStyle: 'long', timeZone: 'UTC' }).format(
    new Date(`${value.slice(0, 10)}T12:00:00Z`),
  );
}

/** Primeira imagem editorial local, sem carregar fotos externas nem thumbnails falsos. */
function imageFromNodes(nodes: ContentNode[]): string | null {
  for (const node of nodes) {
    if (node.type !== 'element') continue;
    if (node.tag === 'img' && node.attrs.src?.startsWith('/images/content/')) return node.attrs.src;
    const nested = imageFromNodes(node.children);
    if (nested) return nested;
  }
  return null;
}

export default function ArchiveListing({
  category,
  showPlaceholders = false,
  selectedPosts,
}: {
  category?: string;
  showPlaceholders?: boolean;
  selectedPosts?: LocalContentPage[];
}) {
  const posts =
    selectedPosts ??
    archivePosts(category).filter((post) => showPlaceholders || !isPlaceholder(post));
  if (!posts.length) return <p>Nenhuma publicação encontrada nesta categoria.</p>;
  return (
    <div className={styles.archive}>
      <div className={styles.newsCards}>
        {posts.map((post) => {
          const img = imageFromNodes(post.nodes);
          return (
            <article className={styles.newsCard} key={post.slug}>
              {img && (
                <Link href={post.localPath} className={styles.newsCardImage}>
                  <Image
                    src={img}
                    alt={`Imagem da publicação: ${post.title}`}
                    width={640}
                    height={400}
                    sizes="(max-width:800px) 90vw, 360px"
                  />
                </Link>
              )}
              <div className={styles.newsCardBody}>
                <time dateTime={post.date}>{formatDate(post.date)}</time>
                <h3>
                  <Link href={post.localPath}>
                    {post.title} <span aria-hidden="true">→</span>
                  </Link>
                </h3>
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
