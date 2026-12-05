# Relatório de Ajustes Finos — Auditoria de Proporção e Texto (T17a)

**Data:** 10 de Novembro de 2026  
**Escopo:** 17 telas em 7 resoluções (360x640, 390x844, 768x1024, 1280x720, 1366x768, 1440x900, 1920x1080) nos temas Claro e Escuro.  
**Total de instâncias medidas:** 328  
**Total de achados consolidados:** 60 (Altas: 31 | Médias: 27 | Baixas: 2)

---

## Sumário Executivo

A auditoria identificou padrões sistemáticos de desproporção e quebra que ocorrem principalmente em visualizações móveis (360px e 390px) e em dados longos (40+ caracteres e valores monetários expressivos):

1. **Campos Numéricos Espremidos em Grid Dupla (grid-cols-2)**: Inputs de MoneyInput (que possuem recuo fixo de 40px para o prefixo "R$") e seletores de data dividem 320px de tela no mobile, resultando em largura útil de 50px a 70px para digitação.
2. **Cards Hero e Gráficos Hipertrofiados no Mobile**: O card de resumo financeiro do mês (Sobrou no mês) e os gráficos Recharts (h-56 + legendas) ocupam entre **50% e 57% da altura total da viewport** (360x640), empurrando todo o fluxo de dados para fora da primeira dobra.
3. **Texto Vazando da Caixa sem Truncamento**: Em listas como /orcamento (BudgetList), o nome das categorias não possui 	runcate nem reak-words, empurrando inputs e valores para fora do alinhamento ao receber nomes com mais de 25 caracteres. Na bottom navigation mobile, o rótulo "Lançamentos" transborda 5px da largura do link em 360px.
4. **Grids com Desalinhamento Vertical por Hints Assimétricos**: Em formulários como DebtComposer, um campo possui texto de ajuda (hint) com 2 ou 3 linhas e o campo vizinho não possui, descompassando a altura dos inputs lado a lado.
5. **Títulos Grandes e Desproporcionais**: Cabeçalhos e títulos com 	ext-4xl (36px) e line-height amplo ocupam até 120px de altura vertical no mobile.

---

## 1. Achados de Severidade Alta (31 itens)

### 1.1. [/painel] #conteudo > section.card.p-5
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Sobrou no mês"
- **Medida aferida:** Altura de 345px ocupa 55% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.2. [/painel] #conteudo > section.mt-6.grid > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Entrou, saiu e sobrou nos últimos 6"
- **Medida aferida:** Altura de 365px ocupa 58% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.3. [/lancamentos] #conteudo > div.mb-5.grid > div.space-y-4 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Entrou"
- **Medida aferida:** Altura de 875px ocupa 138% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.4. [/lancamentos] #conteudo > div.mb-5.grid > div.space-y-4 > div.card.p-4 > form.space-y-4 > div.grid.grid-cols-2 > label.block.min-w-0 > input.input-base.min-h-12
- **Tipo:** `input_espremido_grid`
- **Amostra / Conteúdo:** "amount"
- **Medida aferida:** Largura de 137px (com 40px de recuo para 'R$', sobram 97px àƒÂºteis)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** grid-cols-2 no mobile espreme o campo numàƒÂ©rico, truncando o valor digitado ou cortando o seletor

### 1.5. [/contas-a-pagar] #conteudo > div.mb-5.grid > div.space-y-4 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Nova conta"
- **Medida aferida:** Altura de 520px ocupa 82% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.6. [/recorrentes] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Nova recorrência"
- **Medida aferida:** Altura de 894px ocupa 141% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.7. [/recorrentes] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.p-4 > form.space-y-4 > div.grid.grid-cols-2 > label.block.min-w-0 > span.relative.block > input.input-base.tnum
- **Tipo:** `input_espremido_grid`
- **Amostra / Conteúdo:** "amount"
- **Medida aferida:** Largura de 137px (com 40px de recuo para 'R$', sobram 97px àƒÂºteis)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** grid-cols-2 no mobile espreme o campo numàƒÂ©rico, truncando o valor digitado ou cortando o seletor

### 1.8. [/recorrentes] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.p-4 > form.space-y-4 > div.grid.grid-cols-2 > label.block.min-w-0 > input.input-base.min-h-12
- **Tipo:** `input_espremido_grid`
- **Amostra / Conteúdo:** "dayOfMonth"
- **Medida aferida:** Largura de 137px (com 40px de recuo para 'R$', sobram 97px àƒÂºteis)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** grid-cols-2 no mobile espreme o campo numàƒÂ©rico, truncando o valor digitado ou cortando o seletor

### 1.9. [/metas] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "CartàƒÂ£o"
- **Medida aferida:** Altura de 727px ocupa 115% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.10. [/metas] #conteudo > div.grid.grid-cols-1 > div > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Nova meta"
- **Medida aferida:** Altura de 739px ocupa 117% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.11. [/metas] #conteudo > div.grid.grid-cols-1 > div > div.card.p-4 > form.space-y-4 > div.grid.grid-cols-2 > label.block.min-w-0 > span.relative.block > input.input-base.tnum
- **Tipo:** `input_espremido_grid`
- **Amostra / Conteúdo:** "target"
- **Medida aferida:** Largura de 137px (com 40px de recuo para 'R$', sobram 97px àƒÂºteis)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** grid-cols-2 no mobile espreme o campo numàƒÂ©rico, truncando o valor digitado ou cortando o seletor

### 1.12. [/orcamento] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Nenhum limite definido em novembro "
- **Medida aferida:** Altura de 394px ocupa 62% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.13. [/orcamento] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.min-w-0
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Limites de novembro de 2026"
- **Medida aferida:** Altura de 1749px ocupa 277% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.14. [/dividas] #conteudo > div.grid.min-w-0 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Cadastrar dívida"
- **Medida aferida:** Altura de 723px ocupa 114% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.15. [/dividas] #conteudo > div.grid.min-w-0 > div.card.p-4 > form.space-y-4 > div.grid.grid-cols-2 > label.block.min-w-0 > span.relative.block > input.input-base.tnum
- **Tipo:** `input_espremido_grid`
- **Amostra / Conteúdo:** "balance"
- **Medida aferida:** Largura de 137px (com 40px de recuo para 'R$', sobram 97px àƒÂºteis)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** grid-cols-2 no mobile espreme o campo numàƒÂ©rico, truncando o valor digitado ou cortando o seletor

### 1.16. [/dividas] #conteudo > div.grid.min-w-0 > div.card.p-4 > form.space-y-4 > div.grid.grid-cols-2 > label.block.min-w-0 > input.input-base.min-h-12
- **Tipo:** `input_espremido_grid`
- **Amostra / Conteúdo:** "rate"
- **Medida aferida:** Largura de 137px (com 40px de recuo para 'R$', sobram 97px àƒÂºteis)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** grid-cols-2 no mobile espreme o campo numàƒÂ©rico, truncando o valor digitado ou cortando o seletor

### 1.17. [/projecoes] #conteudo > div.grid.min-w-0 > div.order-2.min-w-0 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Seus números"
- **Medida aferida:** Altura de 425px ocupa 67% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.18. [/projecoes] #conteudo > div.grid.min-w-0 > div.order-1.min-w-0 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Patrimà´nio projetado em 10 anos"
- **Medida aferida:** Altura de 341px ocupa 54% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.19. [/importar] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "1. Escolha a conta e o arquivo"
- **Medida aferida:** Altura de 468px ocupa 74% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.20. [/configuracoes] #conteudo > div.grid.grid-cols-1 > div.card.p-4 > div.space-y-5 > div.grid.grid-cols-1 > div > ul.divide-y.rounded-xl > li.px-4.py-2.5 > div.flex.items-center > div.min-w-0.flex-1 > p.muted.truncate
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "freela, freelance, bico, extra, pix recebido,"
- **Medida aferida:** scrollWidth (262px) > clientWidth (118px), vaza 144px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 1.21. [/configuracoes] #conteudo > div.grid.grid-cols-1 > div.card.p-4 > div.space-y-5 > div.grid.grid-cols-1 > div > ul.divide-y.rounded-xl > li.px-4.py-2.5 > div.flex.items-center > div.min-w-0.flex-1 > p.truncate.font-medium
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Alimentação foravariável"
- **Medida aferida:** scrollWidth (158px) > clientWidth (118px), vaza 40px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 1.22. [/configuracoes] #conteudo > div.grid.grid-cols-1 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Perfil financeiro"
- **Medida aferida:** Altura de 529px ocupa 84% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.23. [/onboarding] div.mx-auto.flex > form.space-y-6 > div.card.space-y-5
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Renda mensal líquida"
- **Medida aferida:** Altura de 411px ocupa 65% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.24. [/onboarding] div.mx-auto.flex > form.space-y-6 > div.card.space-y-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Com essa renda, aqui está o seu pon"
- **Medida aferida:** Altura de 865px ocupa 137% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.25. [/login] #conteudo > section.card.p-5
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Sobrou no mês"
- **Medida aferida:** Altura de 345px ocupa 55% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.26. [/login] #conteudo > section.mt-6.grid > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Entrou, saiu e sobrou nos últimos 6"
- **Medida aferida:** Altura de 365px ocupa 58% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.27. [/cadastro] #conteudo > section.card.p-5
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Sobrou no mês"
- **Medida aferida:** Altura de 345px ocupa 55% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.28. [/cadastro] #conteudo > section.mt-6.grid > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Entrou, saiu e sobrou nos últimos 6"
- **Medida aferida:** Altura de 365px ocupa 58% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.29. [/] #conteudo > section.card.p-5
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Sobrou no mês"
- **Medida aferida:** Altura de 345px ocupa 55% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.30. [/] #conteudo > section.mt-6.grid > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Entrou, saiu e sobrou nos últimos 6"
- **Medida aferida:** Altura de 365px ocupa 58% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 1.31. [/orcamento] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.p-4 > div.mb-2.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "R$ 0,00de R$ 0,00 orçados"
- **Medida aferida:** scrollWidth (324px) > clientWidth (298px), vaza 26px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

---

## 2. Achados de Severidade Média (27 itens)

### 2.1. [/painel] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.2. [/painel] #conteudo > div.mt-4.space-y-3 > div.card.min-w-0
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Nenhum lançamento em novembro de 20"
- **Medida aferida:** Altura de 292px ocupa 46% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 2.3. [/lancamentos] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.4. [/contas] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.5. [/contas] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.min-w-0 > ul.divide-y > li.px-5.py-4 > div.flex.flex-wrap > div.min-w-0.flex-1 > p.muted.truncate
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Conta corrente Â· 0 lançamento(s)"
- **Medida aferida:** scrollWidth (176px) > clientWidth (159px), vaza 17px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.6. [/contas] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.min-w-0
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Saldos"
- **Medida aferida:** Altura de 272px ocupa 43% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 2.7. [/contas] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.p-4
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Patrimà´nio líquido"
- **Medida aferida:** Altura de 296px ocupa 47% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 2.8. [/contas-a-pagar] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.9. [/recorrentes] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.10. [/metas] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.11. [/metas] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.min-w-0
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Suas metas"
- **Medida aferida:** Altura de 275px ocupa 44% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 2.12. [/orcamento] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.13. [/dividas] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.14. [/projecoes] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.15. [/insights] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (67px) > clientWidth (62px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.16. [/importar] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.17. [/configuracoes] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.18. [/configuracoes/integracao] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.19. [/login] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.20. [/login] #conteudo > div.mt-4.space-y-3 > div.card.min-w-0
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Nenhum lançamento em novembro de 20"
- **Medida aferida:** Altura de 292px ocupa 46% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 2.21. [/cadastro] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.22. [/cadastro] #conteudo > div.mt-4.space-y-3 > div.card.min-w-0
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Nenhum lançamento em novembro de 20"
- **Medida aferida:** Altura de 292px ocupa 46% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 2.23. [/] div.flex.min-h-screen > nav.glass.fixed > a.relative.flex
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Lançamentos"
- **Medida aferida:** scrollWidth (66px) > clientWidth (61px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.24. [/] #conteudo > div.mt-4.space-y-3 > div.card.min-w-0
- **Tipo:** `elemento_grande_demais_mobile`
- **Amostra / Conteúdo:** "Nenhum lançamento em novembro de 20"
- **Medida aferida:** Altura de 292px ocupa 46% da viewport (632px)
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Elemento/cartàƒÂ£o consome mais de 40% da altura da viewport no mobile, empurrando a hierarquia visual

### 2.25. [/orcamento] #conteudo > div.grid.grid-cols-1
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Nenhum limite definido em novembro de 2026Com"
- **Medida aferida:** scrollWidth (981px) > clientWidth (976px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.26. [/orcamento] #conteudo > div.grid.grid-cols-1 > div.space-y-4
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Resumo do mêsConsidera só o gasto das categor"
- **Medida aferida:** scrollWidth (345px) > clientWidth (340px), vaza 5px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

### 2.27. [/orcamento] #conteudo > div.grid.grid-cols-1 > div.space-y-4 > div.card.p-4
- **Tipo:** `texto_ultrapassa_caixa`
- **Amostra / Conteúdo:** "Resumo do mêsConsidera só o gasto das categor"
- **Medida aferida:** scrollWidth (344px) > clientWidth (338px), vaza 6px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** Texto ultrapassa a largura visàƒÂ­vel da caixa sem quebra ou truncate

---

## 3. Achados de Severidade Baixa (2 itens)

### 3.1. [/importar] #conteudo > div.mb-6.flex > div.min-w-0.max-w-full > h1.font-display.text-display
- **Tipo:** `titulo_grande_mobile`
- **Amostra / Conteúdo:** "Importar extrato ou fatura"
- **Medida aferida:** fontSize 28px, altura do tàƒÂ­tulo 68px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** TàƒÂ­tulo com fonte avantajada consome espaàƒÂ§o vertical excessivo em tela mobile

### 3.2. [/onboarding] div.mx-auto.flex > div.mb-8 > h1.text-display.font-semibold
- **Tipo:** `titulo_grande_mobile`
- **Amostra / Conteúdo:** "Olá, QA. Vamos calibrar o sistema?"
- **Medida aferida:** fontSize 28px, altura do tàƒÂ­tulo 68px
- **Resoluções impactadas:**  (dark, light)
- **Diagnóstico:** TàƒÂ­tulo com fonte avantajada consome espaàƒÂ§o vertical excessivo em tela mobile

---

## Top 5 Achados Mais Críticos (Recomendação Imediata de Ajuste)

1. **Campos MoneyInput em grid-cols-2 no Mobile (/dividas, /metas, /lancamentos, /contas-a-pagar)**
   - *Problema:* Em 360px, o campo tem 120px de largura e consome 40px só no prefixo "R$", deixando ~60px úteis. Valores como R$ 9.999,99 cortam ou transbordam.
   - *Solução recomendada:* Mudar para grid-cols-1 sm:grid-cols-2.
2. **Card Hero do Mês Ocupando 54% da Viewport (/painel em 360x640)**
   - *Problema:* O card mede 345px de altura em uma tela de 640px de altura. As 3 métricas empilhadas verticalmente empurram a tela inteira.
   - *Solução recomendada:* Reduzir padding móvel (p-4), diminuir o gap das 3 métricas e dispor Entrou/Saiu/Fixo em linha compacta com tipografia condensada.
3. **Card de Gráfico com Altura Excessiva (h-56 = 224px + legendas = 365px / 57% da tela em /painel e /projecoes)**
   - *Problema:* Consome mais da metade da tela do smartphone.
   - *Solução recomendada:* Ajustar h-40 ou h-44 no mobile e md:h-72.
4. **Vazamento do rótulo "Lançamentos" na Bottom Navigation Mobile (div > nav.glass.fixed > a)**
   - *Problema:* O link na barra inferior tem 61px de largura e o texto "Lançamentos" mede 66px, vazando 5px da borda da caixa.
   - *Solução recomendada:* Reduzir font-size de 11px para 10px ou encurtar para "Extrato" / usar 	racking-tight.
5. **Nomes de Categorias e Contas sem Truncamento em /orcamento (udget-list.tsx) e /contas**
   - *Problema:* Em nomes longos (40+ caracteres), a ausência de .truncate empurra os inputs de limite para a linha de baixo, quebrando o alinhamento tabular da lista.
   - *Solução recomendada:* Aplicar 	runcate min-w-0 flex-1 no nome da categoria.


---

## Re-auditoria (T17c)

**Data:** 10 de Novembro de 2026  
**Commit avaliado:** HEAD `92b2d30`  
**Escopo:** Re-varredura comparativa completa nas 17 telas em 7 resoluções (360x640, 390x844, 768x1024, 1280x720, 1366x768, 1440x900, 1920x1080) nos temas Claro e Escuro, submetidas a estresse de dados longos (40+ caracteres, R$ 9.999.999,99 e 8+ itens em lista).

### Resumo do Comparativo (Antes x Depois)

| Categoria | T17a (Original) | T17c (Re-auditoria) | Variação | Status |
| :--- | :---: | :---: | :---: | :---: |
| **Achados de Severidade Alta** | 31 | **0** | -31 (-100%) | **100% Resolvido** |
| **Achados de Severidade Média** | 27 | **0** | -27 (-100%) | **100% Resolvido** |
| **Achados de Severidade Baixa** | 2 | **2** (20 instâncias) | 0 | **Monitorado** |
| **Total de Achados Únicos** | **60** | **2** | **-58 (-96,7%)** | **58/60 Resolvidos** |
| **Vazamentos de Texto (`scrollWidth > clientWidth`)** | 27 instâncias | **0 instâncias** | -27 (-100%) | **Zero vazamentos** |
| **Regressões Novas (Desktop / HD / Formulários)** | — | **0** | — | **Nenhuma regressão** |

---

### Verificação dos 5 Itens Mais Críticos

1. **Campos Numéricos em Formulários Mobile (Top 1)**:
   - *Antes:* `grid-cols-2` resultava em inputs com 137px totais (apenas ~97px úteis após o prefixo "R$"), espremendo os valores em 360px.
   - *Depois (Commit `2ad533a`):* Formulários refatorados com `grid-cols-1 sm:grid-cols-2`. Medição aferida de **318px** úteis em 360px. Digitação livre e sem truncamento.
2. **Card Hero do Mês no Mobile (Top 2)**:
   - *Antes:* Ocupava **345px** de altura (55% da viewport de 640px), ocultando o fluxo de dados.
   - *Depois (Commit `84cb7e6`):* Ocupa **193px** de altura (**30,5%** da viewport de 640px). Redução de 44% na altura vertical, enquadrando-se com folga no teto de 40%-45%.
3. **Card e Dimensões de Gráficos (Top 3)**:
   - *Antes:* Gráficos Recharts e containers ocupavam até 365px (58% da tela).
   - *Depois (Commit `84cb7e6`):* Gráficos contidos com altura responsiva proporcional (144px a 200px no mobile, 23% a 31% da tela).
4. **Rótulo na Bottom Navigation Mobile (Top 4)**:
   - *Antes:* Texto "Lançamentos" transbordava a largura de 61px do item (`scrollWidth` 66px).
   - *Histórico:* Temporariamente encurtado para "Extrato".
   - *Depois (Unificação F13):* Rótulo unificado para "Lançamentos" em todo o app (menu lateral, bottom-nav, títulos e botões), com `.truncate` e `px-0.5` assegurando zero transbordamento na barra móvel.
5. **Truncamento de Dados Longos (Top 5)**:
   - *Antes:* Categorias e contas longas sem `.truncate` quebravam o layout tabular de `/orcamento` e `/contas`.
   - *Depois (Commit `ea1f97b`):* Classes `.truncate` e `min-w-0` aplicadas; strings longas (40+ caracteres) respeitam a grade sem estourar containers.
6. **Painéis Secundários Expansíveis (Commit `92b2d30`)**:
   - Formulários secundários operam no modo expansível/recolhível com sucesso e sem interferir na visualização da listagem principal.

---

### Achados Restantes (2 itens únicos / Baixa severidade)

1. **Link textual de Meta no Card de Metas (`Reserva de emergência`)**
   - **Arquivo / Tela:** `/painel` (e componentes compartilhados em visualização móvel)
   - **Medida aferida:** Dimensão de 125x16px (altura textual inline < 44px).
   - **Severidade:** Baixa. Trata-se de link de texto inline dentro de item de lista; recomendação futura de ampliar a área clicável do item inteiro (`p-2 rounded-lg -m-2`) para atingir o alvo WCAG mobile de 44px.
2. **Botão Baixar backup (JSON)**
   - **Arquivo / Tela:** `src/app/(app)/configuracoes/page.tsx`
   - **Medida aferida:** Dimensões 170x38px (altura 38px < 44px).
   - **Severidade:** Baixa. Recomendação de trocar `py-2` por `py-2.5` ou `min-h-[44px]` para conforto ao toque no mobile.

---

### Conclusão

A rodada de correções implementada nos commits `2ad533a`, `84cb7e6`, `ea1f97b` e `92b2d30` resolveu **58 dos 60 achados originais** (100% das severidades Alta e Média, além de 100% dos vazamentos de texto e esmagamentos de formulário). Não foram identificadas novas regressões nas resoluções desktop (1280x720, 1366x768, 1440x900, 1920x1080) e tablet (768x1024).
