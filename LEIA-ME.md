# Hora a Hora · protótipo

Dois modos:
- **Teste**: `js/config.js` vazio. Abra `index.html` no navegador; os dados ficam só nele (localStorage).
- **Produção**: `js/config.js` com a URL e a chave anon do Supabase. O site pede login e grava no Supabase.

## Colocar no ar (Supabase + Render)
1. Supabase: crie o projeto, abra SQL Editor, cole `supabase/schema.sql` e rode.
2. Supabase > Authentication > Users > Add user: crie o seu usuário (marque Auto Confirm) e os logins dos tablets.
3. SQL Editor: `update public.perfis set papel = 'admin' where id = (select id from auth.users where email = 'SEU-EMAIL');`
4. Project Settings > API: copie Project URL e a chave anon public para `js/config.js`.
5. Suba a pasta num repositório do GitHub e, no Render, New > Blueprint (usa `render.yaml`) ou New > Static Site, publish directory `.`.
Papéis: **admin** vê todas as abas; **operador** vê só o Quadro (RLS no banco garante isso também).

Feito para tablet (paisagem e retrato, toque), e também funciona no computador e no celular.

## Arquivos
- `index.html`: as telas (Quadro, Ajuste metas e máquinas, Taxas e linhas, Inserir motivos, Produções por máquina)
- `css/style.css`: visual com a paleta Viveo (turquesa #6EE1DC, turquesa escuro #0F4B55; rosa claro, rosa e creme só em destaques)
- `js/app.js`: regras do quadro, cadastros, importação de motivos e o envio sem duplicar
- `js/vendor/xlsx.full.min.js`: leitor de Excel (SheetJS 0.20.3, licença Apache 2.0), fica junto para funcionar sem internet

## Horários
Ficam em "Ajuste metas e máquinas", por máquina e por turno, cada um com a sua meta.
Cada turno tem o início na máquina, que é quando o turno anterior sai (A 06:20, B 15:14, C 23:30) e as linhas do quadro (A 07:00…15:14, B 16:00…23:30, C 00:00…06:00, 06:20).
Cada linha cobre o período desde a linha anterior; a primeira começa no início na máquina (A: 07:00 = 06:20 às 07:00; B: 16:00 = 15:14 às 16:00; C: 00:00 = 23:30 às 00:00).

## Capacidade da semana (só para máquina sem taxa)
Em "Ajuste metas e máquinas" > Importar planilha da semana. Usa as colunas Data, Turno, Maquinas e Capacidade
(Dia, Semana, Codsemana&dia&turno&maq e Meta são ignoradas). Aceita número com vírgula (6137,2).
- A capacidade é do turno inteiro e é dividida entre os horários pelos minutos de cada um
  (turno A de 06:20 a 15:14 = 534 min; 07:00 recebe 40/534, 08:00 recebe 60/534… e 15:14 recebe 14/534). A soma bate com a capacidade.
- Horários com meta manual 0 (intervalo) ficam sem meta e fora da divisão.
- Capacidade 0 = máquina sem programação no turno ("Sem meta").
- Dia sem planilha usa as metas manuais da máquina.
- Reimportar substitui só os dias que estão na planilha nova. Máquinas que não existem podem ser cadastradas na hora.

## Taxas
Aba "Taxas": lista as máquinas cadastradas e recebe a taxa (peças por minuto) de cada uma, digitada à mão.
Quando a máquina tem taxa, a meta de cada linha do quadro = taxa × minutos da linha (13,4 × 60 = 804 numa hora cheia).
A soma das linhas é a capacidade do turno (13,4 × 534 min ≈ 7.156 no turno A). Vale nos 3 turnos e em todos os dias,
mesmo onde a planilha traz capacidade 0: com taxa, a planilha não é usada.
Prioridade da meta: taxa > capacidade da planilha dividida pelos minutos (0 = sem meta) > meta manual.
Pausas ainda não são descontadas: dá para marcar a linha inteira com meta manual 0 (intervalo).

## Motivos por planilha
Em "Inserir motivos" > Escolher planilha (.xlsx, .xls ou .csv). Lê a primeira aba, na coluna com título "Motivo"
(ou a primeira coluna). Mostra uma prévia antes de gravar: novos, já cadastrados e repetidos. Nada é duplicado.

## Como o envio evita duplicar
Cada registro tem a chave única **dia + turno + máquina + hora**.
No envio, para cada hora preenchida:
- não existe no banco: insere (versão 1)
- existe e mudou (produção ou motivos): atualiza no mesmo registro (versão +1)
- existe e é igual: não faz nada

O operador não entra na chave: se trocar de operador no meio do turno, a hora continua sendo uma só, e o registro guarda quem enviou por último.

## Banco (Supabase)
Esquema completo em `supabase/schema.sql`. Resumo da ideia original abaixo.

## Sugestão para o banco de verdade (SQL)
```sql
CREATE TABLE producao_hora (
  id            BIGINT IDENTITY PRIMARY KEY,
  dia           DATE        NOT NULL,   -- dia em que o turno começou
  turno         CHAR(1)     NOT NULL,
  maquina_id    INT         NOT NULL REFERENCES maquina(id),
  hora          TIME        NOT NULL,
  meta          INT         NULL,       -- meta da hora no momento do envio
  producao      INT         NOT NULL,
  operador      VARCHAR(80) NOT NULL,
  versao        INT         NOT NULL DEFAULT 1,
  atualizado_em DATETIME    NOT NULL,
  CONSTRAINT uq_hora UNIQUE (dia, turno, maquina_id, hora)
);
CREATE TABLE producao_hora_motivo (
  producao_hora_id BIGINT REFERENCES producao_hora(id),
  motivo_id        INT    REFERENCES motivo(id),
  PRIMARY KEY (producao_hora_id, motivo_id)
);
```
O envio vira um `MERGE` (SQL Server) ou `INSERT ... ON CONFLICT (dia, turno, maquina_id, hora) DO UPDATE` (PostgreSQL). A restrição `UNIQUE` garante que nem um envio duplo por clique repetido cria linha duplicada.

## Produções por máquina (cards)

- Um card por máquina, agrupado pela **linha** (aba Taxas e linhas). Sem linha cadastrada, vale a linha padrão definida em `MAPA_LINHAS` no `js/app.js` (Algodão, Hastes, Intermediário), que também define a ordem dos cards.
- No card: produção e meta por turno do dia escolhido, eficiência (produção ÷ meta das horas já lançadas) e entrega na semana (segunda a domingo) com o avanço sobre a meta planejada da semana. Os impactos vão para outra tela de consulta (a fazer).
- **Modo TV:** ao abrir pelo menu, a aba entra em tela cheia com 8 cards por página (4 × 2), uma linha por vez, passando sozinha a cada 20 s e voltando ao começo. Os números são buscados de novo a cada minuto. Controles pequenos no canto: voltar, pausar, avançar e ✕ para sair. No tablet também dá para deslizar o dedo.

## Virada de turno

- A cada 15 s o quadro confere o turno. Quando ele muda (ex.: 15:15), as horas digitadas e não enviadas vão para o banco no turno em que foram digitadas, com a matrícula que estava no campo (ou "automático"). Hora vazia continua vazia.
- O quadro passa para o turno novo, mantém a máquina e limpa a matrícula. Se o quadro estava aberto num turno antigo de propósito, ele fica onde está.
- Sem internet, o rascunho fica guardado no tablet e é enviado sozinho quando a conexão volta.

## Entrada operacional (tablets e TV)

- Na tela de login, a Entrada operacional pede só a senha da produção. Ela entra na conta fixa `producao@viveo.com.br` do Supabase, que tem o perfil painel (Quadro e Produções por máquina). A senha fica só no Supabase, nunca no código.
- Para trocar a senha: Supabase > Authentication > Users > producao@viveo.com.br > Reset password / Update user.
- O acesso anônimo antigo é bloqueado no banco e, se algum tablet ainda estiver com ele, o site volta para o login sem perder o que foi digitado.

## Histórico e backup

- Toda correção ou exclusão de lançamento guarda o valor antigo e o novo em `producao_historico`, por gatilho no banco. Só o admin lê, e ninguém grava ali pelo site.
- Em Ajuste metas e máquinas > **Baixar backup**, o admin baixa uma planilha com uma aba por tabela. Não é automático e ainda não há botão de restaurar.
- A matrícula não aparece mais como sugestão no Quadro, e a lista de matrículas não é mais carregada nem alimentada.
