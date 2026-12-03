import type { Metadata } from 'next';
import { canonicalMetadata } from '@/lib/publication-policy';
import CuratedPage from '@/components/curated-page';

export const metadata: Metadata = {
  title: 'Gestão da Qualidade e Imparcialidade',
  ...canonicalMetadata('/gestao-da-qualidade/'),
};

export default function QualityPage() {
  return (
    <CuratedPage
      data={{
        presentation: 'principles',
        title: 'Gestão da Qualidade e Imparcialidade',
        eyebrow: 'Compromissos institucionais e imparcialidade',
        introduction:
          'Adotamos práticas de gestão voltadas à competência técnica, à confiabilidade dos resultados e à melhoria contínua. Imparcialidade, ética e confidencialidade orientam nossos serviços laboratoriais.',
        sections: [
          {
            title: 'Política da Qualidade',
            paragraphs: [
              'Nossos compromissos de qualidade abrangem métodos adequados, controle de equipamentos, qualificação da equipe, rastreabilidade metrológica e melhoria contínua.',
            ],
            items: [
              'Confiabilidade e validade dos resultados.',
              'Capacitação técnica da equipe.',
              'Tratamento de riscos, não conformidades e ações de melhoria.',
              'Análise dos requisitos e necessidades dos clientes.',
            ],
          },
          {
            title: 'Imparcialidade',
            paragraphs: [
              'As decisões técnicas devem ser fundamentadas em evidências objetivas, sem pressões comerciais, pessoais, financeiras ou institucionais.',
              'Possíveis conflitos de interesse devem ser identificados e tratados.',
            ],
          },
          {
            title: 'Confidencialidade',
            paragraphs: [
              'Tratamos as informações técnicas, comerciais e científicas recebidas com confidencialidade, respeitando as autorizações e obrigações legais.',
              'A divulgação de resultados e dados de clientes depende das condições aplicáveis e da autorização pertinente.',
            ],
          },
          {
            title: 'Adequação normativa e acreditação',
            paragraphs: [
              'Trabalhamos na adequação do sistema de gestão aos requisitos da ABNT NBR ISO/IEC 17025:2017 e na preparação para a acreditação.',
              'A preparação não significa que o processo esteja concluído nem constitui declaração de acreditação.',
            ],
          },
        ],
      }}
    />
  );
}
