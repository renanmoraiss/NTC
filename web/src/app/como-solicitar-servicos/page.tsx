import type { Metadata } from 'next';
import CuratedPage from '@/components/curated-page';
import ServiceRequestForm from '@/components/service-request-form';

export const metadata: Metadata = { title: 'Como Solicitar Serviços' };

export default function HowToPage() {
  return (
    <CuratedPage
      beforeSections={<ServiceRequestForm />}
      sectionHeading="Etapas do atendimento"
      data={{
        presentation: 'steps',
        title: 'Como Solicitar Serviços',
        eyebrow: 'Atendimento a empresas, instituições e pesquisadores',
        introduction:
          'O NTC atende empresas, instituições e pesquisadores. O processo começa com a avaliação da demanda e a elaboração de uma proposta. Após a aprovação, o núcleo formaliza o serviço, realiza as atividades técnicas, entrega o relatório de resultados e conclui o faturamento.',
        sections: [
          {
            title: '1. Contato e avaliação',
            paragraphs: [
              'Descreva o material, o objetivo do serviço e, se houver, o método desejado. O NTC analisa a viabilidade da demanda e prepara uma proposta para avaliação.',
            ],
            items: [
              'Material ou componente a ser avaliado.',
              'Objetivo do ensaio ou desenvolvimento.',
              'Norma ou método desejado, quando conhecido.',
              'Quantidade de amostras, se aplicável.',
            ],
          },
          {
            title: '2. Formalização',
            paragraphs: [
              'Com a proposta aprovada, a contratação pode incluir um Pedido de Compra direcionado à FUPAI. O NTC orienta a documentação necessária e o encaminhamento das amostras, quando aplicável.',
            ],
          },
          {
            title: '3. Execução e resultados',
            paragraphs: [
              'A equipe executa as atividades acordadas, identifica as amostras e registra os resultados em relatório técnico. O NTC emite relatórios de resultados, não laudos.',
            ],
          },
          {
            title: '4. Faturamento e conclusão',
            paragraphs: [
              'A nota fiscal é solicitada à FUPAI e encaminhada ao cliente. Prazos, valores, pagamento e demais condições seguem o que foi estabelecido na contratação.',
            ],
          },
        ],
      }}
    />
  );
}
