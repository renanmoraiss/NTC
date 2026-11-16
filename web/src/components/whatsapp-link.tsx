import { verifiedWhatsApp, whatsappHref } from '@/lib/institutional-content';
import { ContactChannel } from './social-links';
import styles from './whatsapp-link.module.css';

/** Habilitar somente após registrar número e evidência oficial no contrato. */
export default function WhatsAppLink() {
  const href = whatsappHref(verifiedWhatsApp);
  return (
    <div className={styles.floating}>
      <ContactChannel
        name="WhatsApp"
        icon="whatsapp"
        href={href}
        className={styles.link}
        iconSize={28}
        placement="above"
      />
    </div>
  );
}
