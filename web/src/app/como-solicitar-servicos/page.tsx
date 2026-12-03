import type { Metadata } from 'next';
import { canonicalMetadata } from '@/lib/publication-policy';
import CuratedPage from '@/components/curated-page';
import ServiceRequestForm from '@/components/service-request-form';

export const metadata: Metadata = {
  title: 'Como Solicitar Serviços',
  ...canonicalMetadata('/como-solicitar-servicos/'),
};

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
          'Atendemos empresas, instituições e pesquisadores. Primeiro avaliamos a demanda e preparamos uma proposta. Após a aprovação, formalizamos o serviço, realizamos as atividades técnicas, entregamos o relatório de resultados e concluímos o faturamento.',
        sections: [
          {
            title: '1. Contato e avaliação',
            paragraphs: [
              'Descreva o material, o objetivo do serviço e, se houver, o método desejado. Avaliamos a viabilidade técnica e preparamos uma proposta.',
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
              'Com a proposta aprovada, a contratação pode incluir um Pedido de Compra direcionado à FUPAI. Orientamos sobre a documentação e o envio das amostras, quando aplicável.',
            ],
          },
          {
            title: '3. Execução e resultados',
            paragraphs: [
              'Executamos as atividades acordadas, identificamos as amostras e registramos os resultados em relatório técnico. Emitimos relatórios de resultados, não laudos.',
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
