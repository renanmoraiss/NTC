import type { Metadata } from 'next';
import CuratedPage from '@/components/curated-page';
export const metadata: Metadata = { title: 'Como Solicitar Serviços' };
export default function HowToPage() {
  return (
    <CuratedPage
      data={{
        title: 'Como Solicitar Serviços',
        eyebrow: 'Atendimento a empresas, instituições e pesquisadores',
        introduction:
          'O processo de prestação de serviços do NTC contempla avaliação da demanda, orçamento, formalização, execução técnica, relatório de resultados e encerramento financeiro, conforme o procedimento encaminhado pelo laboratório.',
        sections: [
          {
            title: '1. Contato e proposta',
            paragraphs: [
              'Entre em contato com o NTC e descreva o material, o objetivo da análise e a demanda técnica. A equipe avalia a viabilidade, prepara o orçamento e pode realizar ajustes mediante solicitação.',
            ],
            items: [
              'Descrição do material ou componente.',
              'Objetivo do ensaio ou desenvolvimento.',
              'Norma ou método desejado, quando conhecido.',
              'Quantidade e informações das amostras, se aplicável.',
            ],
          },
          {
            title: '2. Formalização',
            paragraphs: [
              'Após aprovação da proposta, o procedimento interno prevê a emissão de Pedido de Compra direcionado à FUPAI. A fundação recebe a documentação, notifica o NTC e as amostras são encaminhadas quando necessárias. Os detalhes da formalização devem ser confirmados antes do pedido.',
            ],
          },
          {
            title: '3. Execução e relatório técnico',
            paragraphs: [
              'O NTC executa as atividades contratadas conforme as instruções aplicáveis, identifica amostras, registra informações relevantes e elabora um relatório técnico de resultados. Eventuais correções são tratadas mediante análise. A documentação fornecida ressalta que o NTC não emite laudos.',
            ],
          },
          {
            title: '4. Faturamento e encerramento',
            paragraphs: [
              'O procedimento descreve solicitação de nota fiscal à FUPAI, envio ao cliente e pagamento nas condições estabelecidas. Valores, prazos, logística e responsabilidades são determinados no processo de contratação.',
            ],
          },
        ],
        attribution:
          'Detalhamento Sequencial do Processo de Prestação de Serviços no NTC; Organização da Documentação para Credenciamento, páginas 5–9; Manual de Operações NTC',
        related: [
          { label: 'Entre em contato', href: '/contato/' },
          { label: 'Caracterização de materiais', href: '/caracterizacao-de-materiais/' },
          { label: 'Gestão da qualidade', href: '/gestao-da-qualidade/' },
        ],
      }}
    />
  );
}
