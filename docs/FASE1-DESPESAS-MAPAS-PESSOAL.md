# Fase 1 — Despesas, mapas mensal/trimestral e Gestão de Pessoal

Objectivo: registar cada despesa **uma vez** no portal, gerar automaticamente os mapas mensal e trimestral e
disponibilizar fichas de trabalhadores e folhas salariais por equipa.

## O que foi reaproveitado

| Existente | Reaproveitamento |
|---|---|
| `expenses` (fornecedor, NIF, factura, datas, IVA, retenção, líquido, estados, pagamentos parciais, histórico) | mesmos registos; novas colunas `competence`, `familyId`, `subfamilyId`, `supplierKind`, `payrollSheetId` |
| Motor de domínio (`src/domain/engine.ts`) e `/api/actions` | lançamento/correcção com as mesmas regras no cliente e no servidor |
| `suppliers` (fornecedores habituais) | "Fornecedor habitual"; "Outros fornecedores" = prestador ocasional identificado manualmente |
| Categorias fixas (`EXPENSE_CATEGORIES`) | mantidas para os indicadores existentes; cada família indica a sua categoria |
| Estados Pendente/Aprovada/Paga/Parcial/Anulada | dashboard mostra pagas vs. por pagar |
| Dashboard financeiro (`useFinance`, filtros ano/trimestre) | totais inalterados; novo cartão "Despesas por família" com ligação à lista |
| Padrão `src/server/mgmt/*` (transacção com trinco, auditoria, permissões no servidor) | Gestão de Pessoal e exportações |
| Impressão (`.no-print`, `.print-area`) | mapas e folhas com "Elaborado por", "Validação" e "Visto" |

## Regras implementadas

- **Família/subfamília** (`expense_classes`): lista inicial com 12 famílias e 36 subfamílias (água da rede e de
  cisterna, energia/gasóleo/gás, geradores, produtos de piscina → cloro/floculante, elevadores, manutenção, limpeza,
  recolha de lixo, segurança, pessoal, impostos, administração). A administração (Administrador, Gestor, Gestor
  Financeiro) completa-a em *Despesas → Famílias*; desactivar nunca apaga. A classificação é independente do tipo
  de fornecedor.
- **Competência** (`competence`, AAAA-MM): mês do mapa, separado das datas da factura e do pagamento. O trimestre
  (`period`) segue a competência. **Mapa por competência** e **visão por data de pagamento (caixa)** usam os mesmos
  lançamentos; o mapa assinala "pago noutro mês".
- **Registos antigos**: sem competência explícita, usam a regra já existente (mês da data do registo) e aparecem
  como **"competência por rever"**; sem família aparecem como **"Por classificar"** (com a categoria anterior).
  Continuam consultáveis e incluídos em todos os totais. Confirmação em lote em *Despesas → Pendências*.
  Os mapas importados do Excel passam a gravar a competência = mês do título do ficheiro (regra comprovada).
- **Valores**: aritmética em cêntimos inteiros (`src/lib/money.ts`), duas casas decimais, `DECIMAL(14,2)`.
- **Líquido pago**: por omissão `valor + IVA − retenção`. Pode ser registado o **valor apurado pela administração**
  quando difere até 1 Kz (arredondamento); a diferença fica visível no mapa e no histórico.
  Sem IVA ou retenção = 0.
- **Pagamento salarial**: uma folha só pode ter um lançamento vinculado (`payroll_sheets.expenseId` único). Gerar o
  lançamento é recusado se já existir um lançamento de salários da mesma competência por vincular — é proposto
  para reutilização.

## Regra a validar com o cliente (Excel original não disponível)

Nas imagens do relatório, a linha "Recolha de lixo" (valor 184 775,00 · IVA 25 868,50 · retenção 12 010,38) mostra
um líquido de **198 633,13**, enquanto a soma das parcelas arredondadas dá **198 633,12**. É provável que o Excel
calcule com valores não arredondados (14 % e 6,5 %). Sem as fórmulas do ficheiro original, o portal:
1. propõe o cálculo `valor + IVA − retenção` com parcelas arredondadas a cêntimos;
2. aceita o líquido apurado pela administração (diferença ≤ 1 Kz), assinalando a diferença.
**Falta validar:** as taxas e a ordem de arredondamento do Excel (IVA, retenção e líquido).

## Gestão de Pessoal

- *Trabalhadores*: nome, função, email, telefone, equipa (Administração, Limpeza, Segurança), estado, datas, histórico.
- *Folhas salariais*: uma por mês e equipa, linhas individuais com salário base, faltas/descontos disciplinares,
  prémios, subsídios de férias e de Natal, horas extra, outros subsídios (chefia…), ilíquido, matéria colectável e
  IRT, INSS do trabalhador e da entidade empregadora, remanescente, vales/adiantamentos e líquido a pagar.
  Estados: Em preparação → Validada (reabrir com motivo). Impressão A4 horizontal com coluna de assinatura,
  "Elaborado por", "Validação" e "Visto"; exportação CSV.
- O Primavera continua a ser a fonte dos valores. O portal **não calcula IRT nem INSS**: apenas confere somas
  (ilíquido = parcelas; líquido = ilíquido − IRT − INSS trabalhador − adiantamentos) e mostra avisos sem bloquear.
  O tratamento do **remanescente** fica por validar.

## Perfis e permissões (verificados no servidor, nas consultas e nas exportações)

| Permissão | Administrador | Gestor | Gestor Financeiro | Assistente (colaboradora) | Morador / Portaria |
|---|---|---|---|---|---|
| Ver despesas e mapas (`expenses.view`) | ✔ | ✔ | ✔ | ✔ | ✘ |
| Lançar/corrigir (`expenses.record`) | ✘ | ✔ | ✔ | ✔ | ✘ |
| Aprovar/pagar/anular (`expenses.manage`) | ✘ | ✔ | ✔ | ✘ | ✘ |
| Lista de famílias (`expenses.classes`) | ✔ | ✔ | ✔ | ✘ | ✘ |
| Fichas de trabalhadores (`staff.*`) | ✔ | ✔ | ✘ | ✔ | ✘ |
| Detalhe salarial (`payroll.view/manage`) | ✔ | ✔ | ✘ | ✔ | ✘ |
| Validar folhas (`payroll.validate`) | ✔ | ✔ | ✘ | ✘ | ✘ |

O novo perfil `assistente` (Assistente Administrativa) é criado na Gestão de Utilizadores (pelo Administrador ou
pelo Gestor). Não vê quotas, pagamentos de moradores, moradores, visitas, auditoria, utilizadores nem orçamento.

## Decisões pendentes do cliente

1. Confirmar os perfis: "segundo responsável autorizado" assumido como o **Administrador**; o Gestor Financeiro
   ficou **sem** detalhe salarial (vê apenas o total pago em Despesas); a colaboradora pode lançar despesas já
   pagas (constam do mapa de pagamentos) mas não aprova, paga nem anula.
2. Regra do líquido pago e arredondamentos do Excel (ver acima) e tratamento do remanescente nas folhas.
3. Competência dos registos históricos sem mês de mapa (marcados "por rever").
4. Lista definitiva de famílias e subfamílias (a inicial é uma proposta a partir do relatório).
5. Formato de "Elaborado por" / "Visto" (assinatura manual nos impressos nesta fase).
6. **Orçamento anual e execução** (relação entre famílias e rubricas orçamentais), **Fundo Comum de Reserva**,
   **folha de banco**, **formato bancário** e **aprovação de exportações**.
7. A folha bancária de **Julho** deve ser comparada com as folhas salariais de Julho quando estiverem disponíveis —
   as folhas anexadas são de **Agosto**.
8. O mapa de **Janeiro** não foi fornecido: a comparação do 1.º trimestre com o histórico fica incompleta.

## Adiado para etapas seguintes

Carregamento de facturas (OCR/fluxo), comunicações por email, integração com o Primavera, Salão de Festas e WhatsApp.
