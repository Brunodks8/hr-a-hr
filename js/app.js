/* =========================================================================
   Hora a Hora · protótipo
   Tudo fica salvo no localStorage do navegador. A função `banco` simula
   o banco de dados: cada registro tem a chave única
   dia + turno + máquina + hora, e o envio faz "upsert" (insere ou atualiza),
   então reenviar o quadro nunca duplica uma linha.
   ========================================================================= */
(function () {
  'use strict';

  /* ---------------- Armazenamento ---------------- */
  const CHAVES = {
    maquinas: 'hh_maquinas',
    horarios: 'hh_horarios',
    motivos: 'hh_motivos',
    banco: 'hh_banco',
    rascunhos: 'hh_rascunhos',
    capacidades: 'hh_capacidades',
    matriculas: 'hh_matriculas',
  };

  /* Início de cada turno na máquina (quando o turno anterior sai) e as linhas
     do quadro. Cada linha é o período que termina nela: a primeira cobre do
     início até ela (A: 06:20 às 07:00; B: 15:14 às 16:00; C: 23:30 às 00:00).
     O pessoal do B e do C chega antes (14:50 e 22:56), mas só pega a máquina
     quando o turno anterior vai embora, então a meta conta a partir daí. */
  const INICIO_PADRAO = { A: '06:20', B: '15:14', C: '23:30' };
  const INICIO_ANTIGO = { B: '14:50', C: '22:56' };
  const HORARIOS_PADRAO = {
    A: ['07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '15:14'],
    B: ['16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00', '23:00', '23:30'],
    C: ['00:00', '01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '06:20'],
  };
  // finais antigos do turno C (07:00 e 06:40) que passam para 06:20
  const C_ANTIGOS = [
    ['00:00', '01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00'],
    ['00:00', '01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '06:40'],
  ].map((l) => JSON.stringify(l));
  // horários da versão anterior (a primeira linha era a própria entrada)
  const HORARIOS_ANTIGOS = {
    A: ['06:20', '07:00', '08:00', '09:00', '10:00', '11:00', '12:00', '13:00', '14:00', '15:00', '15:14'],
    B: ['14:50', '15:00', '16:00', '17:00', '18:00', '19:00', '20:00', '21:00', '22:00', '23:00', '23:30'],
    C: ['22:56', '23:00', '00:00', '01:00', '02:00', '03:00', '04:00', '05:00', '06:00', '07:00'],
  };

  const MOTIVOS_PADRAO = [
    'Haste falhada', 'Algodão ruptura', 'Sem cartucho',
    'Manutenção corretiva', 'Setup / troca de produto', 'Falta de material', 'Intervalo',
  ];

  function ler(chave, padrao) {
    try {
      const v = localStorage.getItem(chave);
      return v === null ? padrao : JSON.parse(v);
    } catch (e) { return padrao; }
  }
  function gravar(chave, valor) { localStorage.setItem(chave, JSON.stringify(valor)); }
  function novoId(prefixo) { return prefixo + '_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6); }
  function clonar(o) { return JSON.parse(JSON.stringify(o)); }

  function iniciarDados() {
    // horários agora ficam em cada máquina; máquinas antigas recebem os horários gerais
    const horariosAntigos = ler(CHAVES.horarios, null);
    const maqs = ler(CHAVES.maquinas, null);
    if (maqs && maqs.some((m) => !m.horarios || !m.inicio)) {
      maqs.forEach((m) => {
        if (!m.horarios) m.horarios = clonar(horariosAntigos || HORARIOS_ANTIGOS);
        if (m.inicio) return;
        // separa a entrada do turno das linhas; quem usava o padrão antigo recebe o padrão novo
        m.inicio = {};
        ['A', 'B', 'C'].forEach((t) => {
          const lista = m.horarios[t] || [];
          if (JSON.stringify(lista) === JSON.stringify(HORARIOS_ANTIGOS[t]) || lista.length < 2) {
            m.inicio[t] = INICIO_PADRAO[t]; m.horarios[t] = clonar(HORARIOS_PADRAO[t]);
          } else { m.inicio[t] = lista[0]; m.horarios[t] = lista.slice(1); }
        });
      });
      gravar(CHAVES.maquinas, maqs);
    }
    // B e C passam a contar a meta de quando o turno anterior sai (15:14 e 23:30)
    const maqs3 = ler(CHAVES.maquinas, null);
    const inicioAntigo = (m) => m.inicio && ['B', 'C'].some((t) => m.inicio[t] === INICIO_ANTIGO[t]);
    if (maqs3 && maqs3.some(inicioAntigo)) {
      maqs3.forEach((m) => { ['B', 'C'].forEach((t) => { if (m.inicio && m.inicio[t] === INICIO_ANTIGO[t]) m.inicio[t] = INICIO_PADRAO[t]; }); });
      gravar(CHAVES.maquinas, maqs3);
    }
    // turno C passou a terminar 06:20 (antes 07:00, que batia com a primeira linha do turno A)
    const maqs2 = ler(CHAVES.maquinas, null);
    const cAntigo = (m) => m.horarios && C_ANTIGOS.includes(JSON.stringify(m.horarios.C));
    if (maqs2 && maqs2.some(cAntigo)) {
      maqs2.forEach((m) => {
        if (cAntigo(m)) {
          m.horarios.C = clonar(HORARIOS_PADRAO.C);
          if (m.metas && m.metas.C) { delete m.metas.C['07:00']; delete m.metas.C['06:40']; }
        }
      });
      gravar(CHAVES.maquinas, maqs2);
    }
    if (!localStorage.getItem(CHAVES.motivos)) {
      gravar(CHAVES.motivos, MOTIVOS_PADRAO.map((nome) => ({ id: novoId('mot'), nome, ativo: true })));
    }
    if (!localStorage.getItem(CHAVES.maquinas)) {
      gravar(CHAVES.maquinas, [
        { id: novoId('maq'), nome: 'Haste Maq 6', metaPadrao: 786, turnos: ['A', 'B', 'C'], inicio: clonar(INICIO_PADRAO), horarios: clonar(HORARIOS_PADRAO), metas: { A: { '15:14': 183 }, B: { '23:30': 393 }, C: { '03:00': 0 } }, ativa: true },
        { id: novoId('maq'), nome: 'Haste Maq 5', metaPadrao: 720, turnos: ['A', 'B'], inicio: clonar(INICIO_PADRAO), horarios: clonar(HORARIOS_PADRAO), metas: {}, ativa: true },
      ]);
    }
  }

  /* ---------------- Nuvem (Supabase) ----------------
     Com js/config.js preenchido, os dados ficam no Supabase e o site pede login.
     Sem config, funciona como protótipo, salvando só neste navegador. */
  const CFG = window.HH_CONFIG || {};
  const REMOTO = !!(CFG.supabaseUrl && CFG.supabaseAnonKey);
  const sb = REMOTO && window.supabase ? window.supabase.createClient(CFG.supabaseUrl, CFG.supabaseAnonKey) : null;
  const mem = { maquinas: [], motivos: [], capacidades: {}, banco: {} };
  let perfil = { papel: 'admin', nome: '' }; // no modo local tudo fica liberado
  const ehAdmin = () => perfil.papel === 'admin';
  // admin vê tudo; painel (tablet da TV) vê Quadro e Produções; operador só o Quadro
  const ROTAS_PAPEL = { painel: ['quadro', 'producoes'], operador: ['quadro'] };
  const podeVer = (rota) => ehAdmin() || (ROTAS_PAPEL[perfil.papel] || ['quadro']).includes(rota);

  const deMaquina = (r) => ({
    id: r.id, nome: r.nome, metaPadrao: Number(r.meta_padrao) || 0, turnos: r.turnos || [], inicio: r.inicio || {},
    horarios: r.horarios || {}, metas: r.metas || {}, ativa: r.ativa !== false, linha: r.linha || '',
    ...(r.taxa === null || r.taxa === undefined ? {} : { taxa: Number(r.taxa) }),
  });
  const paraMaquina = (m) => ({
    id: m.id, nome: m.nome, meta_padrao: Number(m.metaPadrao) || 0, turnos: m.turnos || [], inicio: m.inicio || {},
    horarios: m.horarios || {}, metas: m.metas || {}, taxa: Number(m.taxa) > 0 ? Number(m.taxa) : null, ativa: m.ativa !== false,
    linha: String(m.linha || '').trim() || null,
  });
  const paraMotivo = (m) => ({ id: m.id, nome: m.nome, ativo: m.ativo !== false });
  const deRegistro = (r) => ({
    dia: r.dia, turno: r.turno, maquinaId: r.maquina_id, maquinaNome: r.maquina_nome, hora: r.hora, meta: r.meta,
    producao: r.producao, motivos: r.motivos || [], operador: r.operador, versao: r.versao, criadoEm: r.criado_em, atualizadoEm: r.atualizado_em,
  });
  const paraRegistro = (g) => ({
    dia: g.dia, turno: g.turno, maquina_id: g.maquinaId, maquina_nome: g.maquinaNome, hora: g.hora,
    meta: g.meta === null || g.meta === undefined ? null : Math.round(g.meta), producao: g.producao, motivos: g.motivos, operador: g.operador,
  });

  async function ok(consulta) {
    const { data, error } = await consulta;
    if (error) throw new Error(error.message || 'erro no servidor');
    return data;
  }

  const nuvem = {
    fila: Promise.resolve(),

    // lê a tabela toda, de 1000 em 1000 linhas
    async tudo(tabela, ajustar) {
      const linhas = [];
      for (let de = 0; ; de += 1000) {
        let q = sb.from(tabela).select('*');
        if (ajustar) q = ajustar(q);
        const parte = await ok(q.range(de, de + 999));
        linhas.push(...parte);
        if (parte.length < 1000) break;
      }
      return linhas;
    },

    async carregar() {
      const { data } = await sb.auth.getSession();
      const uid = data.session && data.session.user.id;
      const p = await ok(sb.from('perfis').select('papel,nome').eq('id', uid).maybeSingle());
      perfil = { papel: (p && p.papel) || 'pendente', nome: (p && p.nome) || data.session.user.email };
      const desde = hojeISO(new Date(Date.now() - 35 * 86400000));
      const [maqs, mots, caps] = await Promise.all([
        this.tudo('maquinas'), this.tudo('motivos'),
        this.tudo('capacidades', (q) => q.gte('dia', desde)),
      ]);
      mem.maquinas = maqs.map(deMaquina);
      mem.motivos = mots.map(paraMotivo);
      mem.capacidades = {};
      caps.forEach((c) => { mem.capacidades[[c.dia, c.turno, c.maquina].join('|')] = Number(c.capacidade); });
    },

    // grava só o que mudou entre a lista antiga e a nova (máquinas, motivos)
    sincronizar(tipo, nova) {
      const antiga = mem[tipo];
      mem[tipo] = clonar(nova);
      const tarefa = async () => {
        const conv = tipo === 'maquinas' ? paraMaquina : paraMotivo;
        const antes = new Map(antiga.map((x) => [x.id, JSON.stringify(conv(x))]));
        const mudou = nova.filter((x) => antes.get(x.id) !== JSON.stringify(conv(x))).map(conv);
        const ids = new Set(nova.map((x) => x.id));
        const removidos = antiga.filter((x) => !ids.has(x.id)).map((x) => x.id);
        for (let i = 0; i < mudou.length; i += 500) await ok(sb.from(tipo).upsert(mudou.slice(i, i + 500)));
        if (removidos.length) await ok(sb.from(tipo).delete().in('id', removidos));
      };
      this.fila = this.fila.then(tarefa).catch(async (err) => {
        toast('Não consegui salvar no servidor: ' + err.message, true);
        try { await this.carregar(); navegar(); } catch (e) { /* sem conexão: fica como está */ }
      });
      return this.fila;
    },

    async substituirCapacidades(dias, registros) {
      const porChave = new Map();
      registros.forEach((r) => {
        const linha = { dia: r.dia, turno: r.turno, maquina: codigoMaquina(r.maquina), capacidade: r.cap };
        porChave.set([linha.dia, linha.turno, linha.maquina].join('|'), linha);
      });
      const linhas = [...porChave.values()];
      await ok(sb.from('capacidades').delete().in('dia', dias));
      for (let i = 0; i < linhas.length; i += 500) await ok(sb.from('capacidades').upsert(linhas.slice(i, i + 500)));
    },

    async buscarRegistros(dia, turno, maquinaId) {
      const dados2 = await ok(sb.from('producao_hora').select('*').eq('dia', dia).eq('turno', turno).eq('maquina_id', maquinaId));
      const prefixo = [dia, turno, maquinaId].join('|') + '|';
      Object.keys(mem.banco).forEach((k) => { if (k.startsWith(prefixo)) delete mem.banco[k]; });
      dados2.forEach((r) => { const g = deRegistro(r); mem.banco[chaveRegistro(g.dia, g.turno, g.maquinaId, g.hora)] = g; });
    },

    // upsert pela chave única (dia, turno, máquina, hora): reenviar nunca duplica
    async salvarRegistros(registros) {
      const { dia, turno, maquinaId } = registros[0];
      await this.buscarRegistros(dia, turno, maquinaId);
      const r = { novos: 0, atualizados: 0, iguais: 0 };
      const enviar = [];
      registros.forEach((reg) => {
        const atual = mem.banco[chaveRegistro(reg.dia, reg.turno, reg.maquinaId, reg.hora)];
        if (!atual) { r.novos++; enviar.push(reg); }
        else if (!mesmoConteudo(atual, { prod: reg.producao, motivos: reg.motivos })) { r.atualizados++; enviar.push(reg); }
        else r.iguais++;
      });
      if (enviar.length) {
        const volta = await ok(sb.from('producao_hora').upsert(enviar.map(paraRegistro), { onConflict: 'dia,turno,maquina_id,hora' }).select());
        volta.forEach((x) => { const g = deRegistro(x); mem.banco[chaveRegistro(g.dia, g.turno, g.maquinaId, g.hora)] = g; });
      }
      return r;
    },

    async periodo(de, ate) {
      return (await this.tudo('producao_hora', (q) => q.gte('dia', de).lte('dia', ate).order('id'))).map(deRegistro);
    },

    async recentes(limite = 500) {
      return (await ok(sb.from('producao_hora').select('*').order('atualizado_em', { ascending: false }).limit(limite))).map(deRegistro);
    },
  };

  let cacheCap = null;
  const dados = {
    get maquinas() { return REMOTO ? clonar(mem.maquinas) : ler(CHAVES.maquinas, []); },
    set maquinas(v) { if (REMOTO) nuvem.sincronizar('maquinas', v); else gravar(CHAVES.maquinas, v); },
    get motivos() { return REMOTO ? clonar(mem.motivos) : ler(CHAVES.motivos, []); },
    set motivos(v) { if (REMOTO) nuvem.sincronizar('motivos', v); else gravar(CHAVES.motivos, v); },
    get banco() { return REMOTO ? mem.banco : ler(CHAVES.banco, {}); },
    set banco(v) { if (REMOTO) mem.banco = v; else gravar(CHAVES.banco, v); },
    get rascunhos() { return ler(CHAVES.rascunhos, {}); },
    set rascunhos(v) { gravar(CHAVES.rascunhos, v); },
    get capacidades() { if (REMOTO) return mem.capacidades; if (!cacheCap) cacheCap = ler(CHAVES.capacidades, {}); return cacheCap; },
    set capacidades(v) { if (REMOTO) mem.capacidades = v; else { cacheCap = v; gravar(CHAVES.capacidades, v); } },
  };

  /* ---------------- Utilidades ---------------- */
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => Array.from(el.querySelectorAll(s));
  const fmtTaxa = (n) => Number(n).toLocaleString('pt-BR', { maximumFractionDigits: 4 });
  const fmt = (n) => (n === null || n === undefined || n === '' ? '–' : Number(n).toLocaleString('pt-BR'));
  const minutos = (h) => { const [a, b] = h.split(':').map(Number); return a * 60 + b; };
  const relativo = (h, inicio) => (minutos(h) - minutos(inicio) + 1440) % 1440;
  const semAcento = (s) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const hojeISO = (d = new Date()) => new Date(d.getTime() - d.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
  const formatarDia = (iso) => iso ? iso.split('-').reverse().join('/') : '';

  function ordenarHorarios(lista, inicio) {
    if (!lista.length) return lista;
    return [...new Set(lista)].sort((a, b) => relativo(a, inicio) - relativo(b, inicio));
  }

  function inicioDe(maquina, turno) {
    return (maquina && maquina.inicio && maquina.inicio[turno]) || INICIO_PADRAO[turno];
  }

  function horariosDe(maquina, turno) {
    return (maquina && maquina.horarios && maquina.horarios[turno]) || HORARIOS_PADRAO[turno] || [];
  }

  function metaManual(maquina, turno, hora) {
    const m = maquina.metas && maquina.metas[turno] && maquina.metas[turno][hora];
    return (m === undefined || m === null || m === '') ? Number(maquina.metaPadrao) : Number(m);
  }

  /* ---------- Capacidade importada da planilha da semana ----------
     A capacidade é do turno inteiro. Ela é dividida entre os horários
     proporcionalmente aos minutos de cada um: com entrada 06:20, a linha 07:00
     cobre 06:20–07:00 (40 min), a 08:00 cobre 07:00–08:00 (60 min)… Horários com
     meta manual 0 na máquina (intervalo) também ficam fora da divisão. */
  const codigoMaquina = (nome) => semAcento(String(nome)).replace(/\s+/g, '').toUpperCase();
  const chaveCapacidade = (dia, turno, nome) => [dia, turno, codigoMaquina(nome)].join('|');

  function capacidadeDe(maquina, turno, dia) {
    if (!maquina || !dia) return null;
    const c = dados.capacidades[chaveCapacidade(dia, turno, maquina.nome)];
    return c === undefined ? null : c;
  }

  /* minutos de cada linha: do horário anterior (ou do início na máquina) até ela;
     linha com meta manual 0 é intervalo e conta 0 */
  function duracoes(maquina, turno) {
    const horas = horariosDe(maquina, turno);
    return horas.map((h, i) => {
      if (maquina.metas && maquina.metas[turno] && maquina.metas[turno][h] === 0) return 0;
      return relativo(h, i === 0 ? inicioDe(maquina, turno) : horas[i - 1]);
    });
  }

  const taxaDe = (maquina) => (maquina && Number(maquina.taxa) > 0 ? Number(maquina.taxa) : null);

  function distribuirCapacidade(maquina, turno, capacidade) {
    const horas = horariosDe(maquina, turno);
    const dur = duracoes(maquina, turno);
    const total = dur.reduce((a, b) => a + b, 0);
    const alvo = Math.round(capacidade);
    const exatas = dur.map((d) => (total ? (capacidade * d) / total : 0));
    const metas = exatas.map(Math.floor);
    // distribui o que sobrou do arredondamento para os horários com maior fração,
    // assim a soma das horas bate com a capacidade do turno
    let sobra = alvo - metas.reduce((a, b) => a + b, 0);
    exatas.map((v, i) => [v - Math.floor(v), i]).filter(([, i]) => dur[i] > 0)
      .sort((a, b) => b[0] - a[0]).forEach(([, i]) => { if (sobra > 0) { metas[i]++; sobra--; } });
    return Object.fromEntries(horas.map((h, i) => [h, metas[i]]));
  }

  /* Meta de cada linha do turno, nesta ordem de prioridade:
     1. taxa da máquina (aba Taxas): taxa × minutos da linha, nos 3 turnos e em todos
        os dias; a capacidade importada não entra na conta
     2. sem taxa, capacidade importada: dividida pelos minutos das linhas (0 = sem meta)
     3. meta manual da máquina */
  function metasDoTurno(maquina, turno, dia) {
    const horas = horariosDe(maquina, turno);
    const taxa = taxaDe(maquina);
    if (taxa) { const dur = duracoes(maquina, turno); return Object.fromEntries(horas.map((h, i) => [h, Math.round(taxa * dur[i])])); }
    const cap = capacidadeDe(maquina, turno, dia);
    if (cap === 0) return Object.fromEntries(horas.map((h) => [h, 0]));
    if (cap !== null) return distribuirCapacidade(maquina, turno, cap);
    return Object.fromEntries(horas.map((h) => [h, metaManual(maquina, turno, h)]));
  }

  // capacidade do turno = soma das metas das linhas
  const somaMetas = (metas) => Object.values(metas).reduce((a, b) => a + (Number(b) || 0), 0);
  const metaPlanejada = (m, turno, dia) => somaMetas(metasDoTurno(m, turno, dia));

  const cacheMetas = new Map();
  function metaDe(maquina, turno, hora, dia) {
    if (!maquina) return null;
    const k = [maquina.id, turno, dia, capacidadeDe(maquina, turno, dia), maquina.taxa, maquina.metaPadrao, inicioDe(maquina, turno), JSON.stringify(horariosDe(maquina, turno)), JSON.stringify((maquina.metas || {})[turno] || {})].join('#');
    if (!cacheMetas.has(k)) cacheMetas.set(k, metasDoTurno(maquina, turno, dia));
    const v = cacheMetas.get(k)[hora];
    return v === undefined ? metaManual(maquina, turno, hora) : v;
  }

  let timerToast;
  function toast(texto, erro) {
    const t = $('#toast');
    t.textContent = texto;
    t.className = 'toast' + (erro ? ' erro' : '');
    t.hidden = false;
    clearTimeout(timerToast);
    timerToast = setTimeout(() => { t.hidden = true; }, 3200);
  }

  /* ---------------- "Banco de dados" (upsert) ---------------- */
  const chaveRegistro = (dia, turno, maquinaId, hora) => [dia, turno, maquinaId, hora].join('|');

  function mesmoConteudo(reg, linha) {
    return reg && Number(reg.producao) === Number(linha.prod) &&
      JSON.stringify(reg.motivos || []) === JSON.stringify(linha.motivos || []);
  }

  /* Insere ou atualiza. Nunca cria duas linhas com a mesma chave. */
  function upsert(registros) {
    const banco = dados.banco;
    const agora = new Date().toISOString();
    const r = { novos: 0, atualizados: 0, iguais: 0 };
    registros.forEach((reg) => {
      const k = chaveRegistro(reg.dia, reg.turno, reg.maquinaId, reg.hora);
      const atual = banco[k];
      if (!atual) {
        banco[k] = { ...reg, versao: 1, criadoEm: agora, atualizadoEm: agora };
        r.novos++;
      } else if (!mesmoConteudo(atual, { prod: reg.producao, motivos: reg.motivos })) {
        banco[k] = { ...atual, ...reg, versao: atual.versao + 1, atualizadoEm: agora };
        r.atualizados++;
      } else {
        r.iguais++;
      }
    });
    dados.banco = banco;
    return r;
  }

  /* ---------------- Navegação ---------------- */
  const ROTAS = ['quadro', 'maquinas', 'taxas', 'motivos', 'producoes'];
  let logado = !REMOTO;
  function navegar() {
    if (!logado) return;
    const rota = (location.hash || '#quadro').slice(1);
    let atual = ROTAS.includes(rota) ? rota : 'quadro';
    if (!podeVer(atual)) atual = 'quadro';
    $('#view-login').hidden = true;
    ROTAS.forEach((r) => { $('#view-' + r).hidden = r !== atual; });
    $$('.nav a').forEach((a) => a.classList.toggle('ativo', a.dataset.route === atual));
    if (atual === 'quadro') prepararQuadro();
    if (atual === 'maquinas') { edicaoMaq = null; renderMaquinas(); }
    if (atual === 'motivos') renderMotivos();
    if (atual === 'producoes') { renderProducoes(true); if (querTV) ligarTV(false); } else desligarTV();
    if (atual === 'taxas') renderTaxas();
  }

  /* =======================================================================
     QUADRO HORA A HORA
     ======================================================================= */
  const fDia = $('#f-dia'), fTurno = $('#f-turno'), fMaquina = $('#f-maquina'), fOperador = $('#f-operador');
  let linhas = {};          // { '07:00': { prod: '', motivos: [], editando: false } }
  let contextoAtual = '';

  function turnoAgora(d = new Date()) {
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    for (const t of ['A', 'B', 'C']) {
      const lista = HORARIOS_PADRAO[t], ini = INICIO_PADRAO[t];
      if (relativo(hm, ini) <= relativo(lista[lista.length - 1], ini)) {
        // dentro do turno; para C depois da meia-noite, o "dia" é o dia em que o turno começou
        const diaInicio = relativo(hm, ini) > minutos(hm) ? new Date(d.getTime() - 86400000) : d;
        return { turno: t, dia: hojeISO(diaInicio) };
      }
    }
    return { turno: '', dia: hojeISO(d) };
  }

  let quadroIniciado = false;
  function prepararQuadro() {
    if (!quadroIniciado) {
      const agora = turnoAgora();
      fDia.value = agora.dia;
      fTurno.value = agora.turno;
      quadroIniciado = true;
    }
    preencherMaquinas();
    carregarContexto(true);
  }

  function preencherMaquinas() {
    const turno = fTurno.value;
    const anterior = fMaquina.value;
    const lista = dados.maquinas.filter((m) => m.ativa && (!turno || m.turnos.includes(turno)))
      .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
    fMaquina.innerHTML = '<option value="">Selecione…</option>' +
      lista.map((m) => `<option value="${m.id}">${esc(m.nome)}</option>`).join('');
    if (lista.some((m) => m.id === anterior)) fMaquina.value = anterior;
    else if (lista.length === 1) fMaquina.value = lista[0].id;
  }

  const ctxChave = () => [fDia.value, fTurno.value, fMaquina.value].join('|');
  const maquinaSel = () => dados.maquinas.find((m) => m.id === fMaquina.value);

  /* Monta as linhas a partir do rascunho (o que ainda não foi enviado)
     ou, se não houver, do que já está no banco. */
  async function carregarContexto(forcar) {
    const ctx = ctxChave();
    if (!forcar && ctx === contextoAtual) return;
    contextoAtual = ctx;
    linhas = {};
    const turno = fTurno.value;
    if (REMOTO && turno && fMaquina.value && fDia.value) {
      // busca no servidor o que já foi enviado para este dia, turno e máquina
      $('#tabela-corpo').innerHTML = '<tr><td colspan="5" class="carregando">Carregando…</td></tr>';
      try { await nuvem.buscarRegistros(fDia.value, turno, fMaquina.value); } catch (e) { toast('Sem conexão com o servidor: ' + e.message, true); }
      if (ctx !== contextoAtual) return; // trocaram de máquina/turno enquanto carregava
    }
    if (turno && fMaquina.value && fDia.value) {
      const rasc = dados.rascunhos[ctx] || {};
      const banco = dados.banco;
      horariosDe(maquinaSel(), turno).forEach((hora) => {
        const reg = banco[chaveRegistro(fDia.value, turno, fMaquina.value, hora)];
        if (rasc[hora]) linhas[hora] = { ...rasc[hora], editando: false };
        else if (reg) linhas[hora] = { prod: String(reg.producao), motivos: [...(reg.motivos || [])], editando: false };
        else linhas[hora] = { prod: '', motivos: [], editando: false };
      });
    }
    renderQuadro();
  }

  function salvarRascunho() {
    const ctx = ctxChave();
    const r = dados.rascunhos;
    const banco = dados.banco;
    const pendentes = {};
    Object.entries(linhas).forEach(([hora, l]) => {
      const reg = banco[chaveRegistro(fDia.value, fTurno.value, fMaquina.value, hora)];
      const vazio = l.prod === '' && !l.motivos.length;
      if ((reg && !mesmoConteudo(reg, l)) || (!reg && !vazio)) pendentes[hora] = { prod: l.prod, motivos: l.motivos };
    });
    if (Object.keys(pendentes).length) r[ctx] = pendentes; else delete r[ctx];
    dados.rascunhos = r;
    const msg = $('#msg-envio');
    msg.textContent = Object.keys(pendentes).length ? 'Há horas pendentes de envio.' : '';
    if (Object.keys(pendentes).length) lembrarMatricula();
    msg.className = 'msg';
  }

  function horaAtual() {
    const turno = fTurno.value;
    if (!turno || fDia.value !== turnoAgora().dia || turnoAgora().turno !== turno) return null;
    const lista = horariosDe(maquinaSel(), turno);
    const ini = inicioDe(maquinaSel(), turno);
    const d = new Date();
    const hm = String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0');
    // a linha "agora" é a primeira hora que ainda não chegou (ela fecha o período em andamento)
    const agora = relativo(hm, ini);
    if (!lista.length || agora > relativo(lista[lista.length - 1], ini)) return null;
    return lista.find((h) => relativo(h, ini) > agora) || null;
  }

  function renderQuadro(foco) {
    const maq = maquinaSel();
    const turno = fTurno.value;
    const corpo = $('#tabela-corpo');
    $('#quadro-titulo').textContent = maq && turno
      ? `${maq.nome} · Turno ${turno} · ${formatarDia(fDia.value)}`
      : 'Selecione dia, turno e máquina';

    const info = $('#info-meta');
    const cap = maq && turno ? capacidadeDe(maq, turno, fDia.value) : null;
    // só avisa quando a máquina está sem programação no turno
    const semProgramacao = !!(maq && turno && !taxaDe(maq) && cap === 0);
    info.className = 'info-meta' + (semProgramacao ? ' alerta' : '');
    info.textContent = semProgramacao ? 'Capacidade 0 na planilha: máquina sem programação neste turno.' : '';
    if (!maq || !turno || !fDia.value) {
      corpo.innerHTML = `<tr><td colspan="5" style="text-align:center;padding:40px;color:var(--texto-suave)">
        Escolha o dia, o turno e a máquina acima para abrir o quadro.</td></tr>`;
      atualizarTotais();
      return;
    }

    // guarda onde estava o foco para devolvê-lo depois de redesenhar
    const ae = document.activeElement;
    if (!foco && ae && corpo.contains(ae) && ae.closest('tr')) {
      foco = { hora: ae.closest('tr').dataset.hora, alvo: ae.classList.contains('inp-prod') ? 'prod-sem-selecao' : 'motivos' };
    }
    const banco = dados.banco;
    const agora = horaAtual();
    corpo.innerHTML = '';
    horariosDe(maq, turno).forEach((hora) => {
      const l = linhas[hora];
      const meta = metaDe(maq, turno, hora, fDia.value);
      const reg = banco[chaveRegistro(fDia.value, turno, maq.id, hora)];
      const preenchido = l.prod !== '';
      const travadoProd = preenchido && !l.editando;
      const igualBanco = reg && mesmoConteudo(reg, l);
      const travadoMot = igualBanco && !l.editando;

      const tr = document.createElement('tr');
      tr.dataset.hora = hora;
      if (hora === agora) tr.classList.add('atual');
      if (preenchido && meta > 0) tr.classList.add(Number(l.prod) >= meta ? 'st-ok' : 'st-baixo');

      const selo = igualBanco ? '<span class="selo enviado" title="Já está no banco">Enviado</span>'
        : (reg || preenchido || l.motivos.length) ? '<span class="selo alterado" title="Ainda não foi enviado">Pendente</span>' : '';

      tr.innerHTML = `
        <td class="hora">${hora}</td>
        <td class="meta ${meta > 0 ? '' : 'sem'}">${meta > 0 ? fmt(meta) : 'Sem meta'}</td>
        <td><input class="inp-prod" type="number" inputmode="numeric" min="0" step="1"
             value="${esc(l.prod)}" ${travadoProd ? 'readonly tabindex="-1"' : ''} aria-label="Produção ${hora}"></td>
        <td><div class="motivos ${travadoMot ? 'travado' : ''}"></div></td>
        <td><div class="acao-linha">${selo}
          ${preenchido ? `<button class="btn mini btn-editar">${l.editando ? 'OK' : 'Editar'}</button>` : ''}</div></td>`;
      corpo.appendChild(tr);

      const inp = $('.inp-prod', tr);
      const confirmar = () => {
        if (inp.readOnly) return true;
        const v = inp.value.trim();
        if (v !== '' && !/^\d+$/.test(v)) { toast('Produção precisa ser um número inteiro', true); inp.value = l.prod; return false; }
        l.prod = v;
        if (v !== '') l.editando = false;
        salvarRascunho();
        return true;
      };
      inp.addEventListener('keydown', (e) => {
        if (e.key === 'Enter') { e.preventDefault(); if (confirmar()) renderQuadro({ hora, alvo: 'proximo' }); }
      });
      // ao sair do campo (Tab ou clique fora) trava o valor e redesenha mantendo o foco onde o operador foi
      inp.addEventListener('change', () => { if (confirmar()) setTimeout(() => renderQuadro(), 0); });

      const btnEd = $('.btn-editar', tr);
      if (btnEd) btnEd.addEventListener('pointerdown', (e) => {
        e.preventDefault(); // não deixa o campo perder o foco antes do clique
        if (l.editando) { if (confirmar()) { l.editando = false; renderQuadro(); } return; }
        l.editando = true;
        renderQuadro({ hora, alvo: 'prod' });
      });
      if (btnEd) btnEd.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); btnEd.dispatchEvent(new Event('pointerdown')); } });

      seletorMotivos($('.motivos', tr), l.motivos, travadoMot, (novos) => {
        l.motivos = novos;
        salvarRascunho();
        renderQuadro({ hora, alvo: 'motivos' });
      });
    });

    atualizarTotais();
    ajustarAlturaQuadro();

    if (foco) {
      const tr = corpo.querySelector(`tr[data-hora="${foco.hora}"]`);
      if (foco.alvo === 'prod' && tr) { const i = $('.inp-prod', tr); i.focus(); i.select(); }
      if (foco.alvo === 'prod-sem-selecao' && tr) { const i = $('.inp-prod', tr); if (!i.readOnly) i.focus(); }
      if (foco.alvo === 'motivos' && tr) { const i = $('.motivos input', tr); if (i) i.focus(); }
      if (foco.alvo === 'proximo') {
        // Enter vai para a produção da hora de baixo (a próxima que ainda pode ser digitada)
        const trs = $$('tr[data-hora]', corpo);
        const idx = trs.findIndex((t) => t.dataset.hora === foco.hora);
        const prox = trs.slice(idx + 1).map((t) => $('.inp-prod', t)).find((i) => i && !i.readOnly);
        if (prox) { prox.focus(); prox.select(); } else if (document.activeElement) document.activeElement.blur();
      }
    }
  }

  /* Ajusta a altura das linhas do quadro para o turno inteiro caber na janela,
     sem rolagem (computador e tablet). No celular as horas viram cartões e rolam. */
  function ajustarAlturaQuadro() {
    const view = $('#view-quadro'), card = $('.card.quadro');
    if (view.hidden || innerWidth <= 640) { view.style.removeProperty('--alt'); return; }
    const linhasTab = $$('#tabela-corpo tr').length || 1;
    let alt = 50;
    for (let i = 0; i < 5; i++) {
      view.style.setProperty('--alt', alt + 'px');
      const sobra = innerHeight - Math.max(document.documentElement.scrollHeight, card.getBoundingClientRect().bottom + scrollY + 6);
      if (sobra >= 0 && sobra < linhasTab) break;
      const novo = Math.max(24, Math.min(50, alt + (sobra < 0 ? Math.floor(sobra / linhasTab) - 1 : Math.floor(sobra / linhasTab))));
      if (novo === alt) break;
      alt = novo;
    }
  }
  let timerAltura;
  addEventListener('resize', () => { clearTimeout(timerAltura); timerAltura = setTimeout(ajustarAlturaQuadro, 100); });

  function atualizarTotais() {
    const maq = maquinaSel(), turno = fTurno.value;
    if (!maq || !turno) { $('#tot-meta').textContent = '–'; $('#tot-prod').textContent = '–'; $('#tot-perc').textContent = '–'; $('#tot-perc').className = 'perc'; return; }
    // meta até a hora "agora" (incluída) no turno em andamento; turno encerrado conta inteiro.
    // Eficiência = produção ÷ essa meta, contando também as horas passadas que ficaram vazias.
    const agora = horaAtual();
    const horas = Object.keys(linhas);
    const ate = agora ? horas.indexOf(agora) : horas.length - 1;
    let meta = 0, prod = 0, algum = false;
    horas.forEach((hora, i) => {
      if (i <= ate) meta += metaDe(maq, turno, hora, fDia.value) || 0;
      const l = linhas[hora];
      if (l.prod !== '') { prod += Number(l.prod); algum = true; }
    });
    $('#tot-meta').textContent = fmt(meta);
    $('#tot-meta-rot').textContent = agora ? `Meta até ${agora}` : 'Meta';
    $('#tot-prod').textContent = fmt(prod);
    const perc = $('#tot-perc');
    if (meta > 0 && algum) {
      const p = Math.round((prod / meta) * 100);
      perc.textContent = agora ? `${p}% da meta até agora` : `${p}% da meta do turno`;
      perc.className = 'perc ' + (p >= 100 ? 'ok' : 'baixo');
    } else { perc.textContent = 'Nenhuma hora preenchida'; perc.className = 'perc'; }
  }

  /* ---------- Campo de motivos com busca (máx. 3) ---------- */
  const MAX_MOTIVOS = 3;
  function seletorMotivos(caixa, selecionados, travado, aoMudar) {
    const desenhar = () => {
      caixa.innerHTML = selecionados.map((m, i) =>
        `<span class="chip">${esc(m)}<button type="button" data-i="${i}" aria-label="Remover ${esc(m)}">×</button></span>`).join('');
      if (travado) { if (!selecionados.length) caixa.insertAdjacentHTML('beforeend', '<span style="color:var(--texto-suave);font-size:13px;padding:4px">—</span>'); return; }
      if (selecionados.length < MAX_MOTIVOS) {
        caixa.insertAdjacentHTML('beforeend',
          `<input type="text" placeholder="${selecionados.length ? 'Adicionar…' : 'Digite o motivo…'}" autocomplete="off" aria-label="Motivo de impacto">`);
      }
    };
    desenhar();
    if (travado) return;

    caixa.addEventListener('click', (e) => {
      const b = e.target.closest('button[data-i]');
      if (b) { const novos = selecionados.filter((_, i) => i !== Number(b.dataset.i)); aoMudar(novos); return; }
      const i = $('input', caixa); if (i) i.focus();
    });

    const input = $('input', caixa);
    if (!input) return;
    let lista = null, opcoes = [], ativo = 0;

    const fechar = () => { if (lista) { lista.remove(); lista = null; } };
    const abrir = () => {
      const termo = semAcento(input.value.trim());
      const todas = dados.motivos.filter((m) => m.ativo && !selecionados.includes(m.nome) && semAcento(m.nome).includes(termo));
      // quem começa com o que foi digitado aparece primeiro; mostra no máximo 40
      todas.sort((a, b) => (semAcento(a.nome).startsWith(termo) ? 0 : 1) - (semAcento(b.nome).startsWith(termo) ? 0 : 1) || a.nome.localeCompare(b.nome, 'pt-BR'));
      opcoes = todas.slice(0, 40);
      ativo = 0;
      if (!lista) { lista = document.createElement('ul'); lista.className = 'sugestoes'; caixa.appendChild(lista); }
      if (!opcoes.length) { lista.innerHTML = '<li class="vazio">Nenhum motivo encontrado. Cadastre em "Inserir motivos".</li>'; return; }
      lista.innerHTML = opcoes.map((m, i) => {
        let nome = esc(m.nome);
        if (termo) {
          const pos = semAcento(m.nome).indexOf(termo);
          nome = esc(m.nome.slice(0, pos)) + '<mark>' + esc(m.nome.slice(pos, pos + termo.length)) + '</mark>' + esc(m.nome.slice(pos + termo.length));
        }
        return `<li data-i="${i}" class="${i === ativo ? 'ativo' : ''}">${nome}</li>`;
      }).join('') + (todas.length > opcoes.length ? `<li class="vazio">+${todas.length - opcoes.length} motivos. Continue digitando para filtrar.</li>` : '');
      $$('li[data-i]', lista).forEach((li) => li.addEventListener('mousedown', (e) => {
        e.preventDefault(); escolher(opcoes[Number(li.dataset.i)]);
      }));
    };
    const marcar = () => $$('li[data-i]', lista || document.createElement('ul')).forEach((li, i) => li.classList.toggle('ativo', i === ativo));
    const escolher = (m) => { if (m) { fechar(); aoMudar([...selecionados, m.nome]); } };

    input.addEventListener('focus', abrir);
    input.addEventListener('input', abrir);
    input.addEventListener('blur', () => setTimeout(fechar, 120));
    input.addEventListener('keydown', (e) => {
      if (e.key === 'ArrowDown') { e.preventDefault(); ativo = Math.min(ativo + 1, opcoes.length - 1); marcar(); }
      else if (e.key === 'ArrowUp') { e.preventDefault(); ativo = Math.max(ativo - 1, 0); marcar(); }
      else if (e.key === 'Enter') { e.preventDefault(); escolher(opcoes[ativo]); }
      else if (e.key === 'Escape') { fechar(); }
      else if (e.key === 'Backspace' && input.value === '' && selecionados.length) { aoMudar(selecionados.slice(0, -1)); }
    });
  }

  /* ---------- Envio manual ---------- */
  let enviando = false;
  async function enviar() {
    if (enviando) return;
    const msg = $('#msg-envio');
    msg.className = 'msg';
    $$('.filtros .campo').forEach((c) => c.classList.remove('erro'));

    const faltando = [];
    [[fDia, 'Dia'], [fTurno, 'Turno'], [fMaquina, 'Máquina'], [fOperador, 'Matrícula']].forEach(([el, nome]) => {
      if (!el.value.trim()) { faltando.push(nome); el.closest('.campo').classList.add('erro'); }
    });
    if (faltando.length) {
      msg.textContent = 'Preencha: ' + faltando.join(', ') + '.';
      msg.classList.add('erro');
      return;
    }

    // confirma qualquer produção que ainda esteja sendo digitada
    $$('#tabela-corpo .inp-prod').forEach((i) => { if (!i.readOnly) i.dispatchEvent(new Event('change')); });

    const maq = maquinaSel(), turno = fTurno.value, dia = fDia.value;
    const banco = dados.banco;
    const semProducao = Object.entries(linhas)
      .filter(([hora, l]) => l.prod === '' && (l.motivos.length || banco[chaveRegistro(dia, turno, maq.id, hora)]))
      .map(([h]) => h);
    if (semProducao.length) {
      msg.textContent = `Informe a produção de ${semProducao.join(', ')} (use 0 se não produziu).`;
      msg.classList.add('erro');
      return;
    }

    const operador = fOperador.value.trim();
    const registros = Object.entries(linhas).filter(([, l]) => l.prod !== '').map(([hora, l]) => ({
      dia, turno, maquinaId: maq.id, maquinaNome: maq.nome, hora,
      meta: metaDe(maq, turno, hora, dia), producao: Number(l.prod), motivos: [...l.motivos], operador,
    }));
    if (!registros.length) { msg.textContent = 'Nenhuma hora preenchida para enviar.'; msg.classList.add('erro'); return; }

    let r;
    if (REMOTO) {
      const btn = $('#btn-enviar');
      enviando = true; btn.disabled = true; btn.textContent = 'Enviando…';
      try { r = await nuvem.salvarRegistros(registros); }
      catch (err) {
        msg.textContent = 'Não consegui enviar (' + err.message + '). Nada foi perdido: confira a internet e toque em Enviar de novo.';
        msg.className = 'msg erro';
        return;
      } finally { enviando = false; btn.disabled = false; btn.textContent = 'Enviar'; }
    } else r = upsert(registros);

    const rasc = dados.rascunhos; delete rasc[ctxChave()]; dados.rascunhos = rasc;
    const mats = ler(CHAVES.matriculas, {}); delete mats[ctxChave()]; gravar(CHAVES.matriculas, mats);
    Object.values(linhas).forEach((l) => { l.editando = false; });
    renderQuadro();

    const partes = [];
    if (r.novos) partes.push(`${r.novos} ${r.novos === 1 ? 'hora nova' : 'horas novas'}`);
    if (r.atualizados) partes.push(`${r.atualizados} ${r.atualizados === 1 ? 'atualizada' : 'atualizadas'}`);
    if (r.iguais) partes.push(`${r.iguais} sem alteração`);
    msg.textContent = 'Enviado: ' + partes.join(', ') + '.';
    msg.classList.add('ok');
    toast(r.novos || r.atualizados ? 'Quadro enviado' : 'Nada mudou desde o último envio');
  }

  fDia.addEventListener('change', () => carregarContexto());
  fTurno.addEventListener('change', () => { preencherMaquinas(); carregarContexto(); });
  fMaquina.addEventListener('change', () => carregarContexto());
  [fDia, fTurno, fMaquina, fOperador].forEach((el) => el.addEventListener('input', () => el.closest('.campo').classList.remove('erro')));

  /* ---------- Virada de turno: envio automático e quadro limpo ----------
     Quando o turno acaba (ex.: 15:15), as horas digitadas e não enviadas vão
     para o banco no turno em que foram digitadas, e o quadro passa para o turno
     novo com a matrícula em branco. Se estiver sem internet, o rascunho fica
     guardado no tablet e é enviado assim que a conexão voltar. Quem abriu de
     propósito um turno antigo para corrigir não é tirado de lá. */
  const chaveTurno = (dia, turno) => dia + '|' + turno;
  const ORDEM_T = { A: 0, B: 1, C: 2 };
  // turno (dia + turno) já terminou em relação ao turno atual?
  function turnoEncerrado(dia, turno, agora) {
    if (!agora.turno) return false;
    return dia < agora.dia || (dia === agora.dia && ORDEM_T[turno] < ORDEM_T[agora.turno]);
  }
  function lembrarMatricula() {
    if (!fDia.value || !fTurno.value || !fMaquina.value) return;
    const m = ler(CHAVES.matriculas, {});
    const v = fOperador.value.trim();
    if (v) m[ctxChave()] = v; else delete m[ctxChave()];
    gravar(CHAVES.matriculas, m);
  }
  fOperador.addEventListener('change', lembrarMatricula);

  let turnoVisto = chaveTurno(turnoAgora().dia, turnoAgora().turno);
  let enviandoAuto = false;

  async function enviarRascunhosEncerrados(agora) {
    if (enviandoAuto || enviando) return;
    enviandoAuto = true;
    try {
      const rasc = dados.rascunhos;
      const mats = ler(CHAVES.matriculas, {});
      const aberto = !$('#view-quadro').hidden ? ctxChave() : '';
      let enviados = 0;
      for (const ctx of Object.keys(rasc)) {
        const [dia, turno, maqId] = ctx.split('|');
        if (ctx === aberto || !turnoEncerrado(dia, turno, agora)) continue;
        const maq = dados.maquinas.find((m) => m.id === maqId);
        if (!maq) continue;
        // só vai o que tem produção digitada; hora vazia continua vazia
        const regs = Object.entries(rasc[ctx]).filter(([, l]) => l.prod !== '' && l.prod !== null && l.prod !== undefined).map(([hora, l]) => ({
          dia, turno, maquinaId: maq.id, maquinaNome: maq.nome, hora,
          meta: metaDe(maq, turno, hora, dia), producao: Number(l.prod), motivos: [...(l.motivos || [])],
          operador: mats[ctx] || 'automático',
        }));
        if (!regs.length) continue;
        try {
          if (REMOTO) await nuvem.salvarRegistros(regs); else upsert(regs);
        } catch (e) { continue; } // sem conexão: tenta de novo no próximo ciclo
        const r2 = dados.rascunhos; delete r2[ctx]; dados.rascunhos = r2;
        const m2 = ler(CHAVES.matriculas, {}); delete m2[ctx]; gravar(CHAVES.matriculas, m2);
        enviados += regs.length;
      }
      if (enviados) toast(`${enviados} ${enviados === 1 ? 'hora enviada' : 'horas enviadas'} automaticamente no fim do turno`);
    } finally { enviandoAuto = false; }
  }

  async function verificarVirada() {
    const agora = turnoAgora();
    const chave = chaveTurno(agora.dia, agora.turno);
    if (chave !== turnoVisto) {
      const anterior = turnoVisto;
      turnoVisto = chave;
      // o quadro estava no turno que acabou: guarda o que foi digitado e passa para o turno novo
      if (chaveTurno(fDia.value, fTurno.value) === anterior) {
        $$('#tabela-corpo .inp-prod').forEach((i) => { if (!i.readOnly) i.dispatchEvent(new Event('change')); });
        if (fMaquina.value) { salvarRascunho(); lembrarMatricula(); }
        fDia.value = agora.dia;
        fTurno.value = agora.turno;
        fOperador.value = '';
        preencherMaquinas();
        if (!$('#view-quadro').hidden) await carregarContexto(true); else contextoAtual = '';
        $('#msg-envio').textContent = '';
        toast(`Turno ${agora.turno} começou: quadro pronto para o próximo operador`);
      }
    }
    await enviarRascunhosEncerrados(agora);
    if (!$('#view-quadro').hidden) atualizarTotais();
  }
  setInterval(() => { if (logado) verificarVirada(); }, 15000);
  document.addEventListener('visibilitychange', () => { if (!document.hidden && logado) verificarVirada(); });
  addEventListener('online', () => { if (logado) verificarVirada(); });
  $('#btn-enviar').addEventListener('click', enviar);

  /* =======================================================================
     AJUSTE METAS E MÁQUINAS
     ======================================================================= */
  let maquinaEditando = null;

  const POR_PAGINA = 5;
  let filtroMaq = '', paginaMaq = 1, diaMetas = hojeISO();

  function resumoCapDia(m) {
    if (taxaDe(m)) return ['A', 'B', 'C'].filter((t) => (m.turnos || []).includes(t)).map((t) => `<b>${t}</b> ${fmt(metaPlanejada(m, t, diaMetas))}`).join('<i>·</i>');
    const caps = ['A', 'B', 'C'].map((t) => [t, capacidadeDe(m, t, diaMetas)]).filter(([, c]) => c !== null);
    if (!caps.length) return `Sem planilha em ${formatarDia(diaMetas).slice(0, 5)}` + (Number(m.metaPadrao) > 0 ? ` · manual ${fmt(m.metaPadrao)}/h` : '');
    return `${formatarDia(diaMetas).slice(0, 5)}: ` + caps.map(([t, c]) => `${t} ${c > 0 ? fmt(Math.round(c)) : '0'}`).join(' · ');
  }

  function renderMaquinas() {
    renderResumoCapacidade();
    const locais = ler(CHAVES.maquinas, null);
    $('#importar-local').hidden = !(REMOTO && ehAdmin() && !localStorage.getItem('hh_copiado') && locais && locais.some((m) => !/^Haste Maq [56]$/.test(m.nome)));
    const todas = dados.maquinas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
    const termo = semAcento(filtroMaq.trim()).replace(/\s+/g, '');
    const lista = termo ? todas.filter((m) => semAcento(m.nome).replace(/\s+/g, '').includes(termo)) : todas;
    const paginas = Math.max(1, Math.ceil(lista.length / POR_PAGINA));
    paginaMaq = Math.min(Math.max(1, paginaMaq), paginas);
    if (!todas.some((m) => m.id === maquinaEditando)) maquinaEditando = todas.length ? todas[0].id : null;
    const visiveis = lista.slice((paginaMaq - 1) * POR_PAGINA, paginaMaq * POR_PAGINA);

    $('#qtd-maquinas').textContent = termo ? `${lista.length} de ${todas.length}` : `${todas.length}`;
    $('#filtro-dia-maq').value = diaMetas;
    $('#lista-maquinas').innerHTML = visiveis.length ? visiveis.map((m) => `
      <li class="${m.id === maquinaEditando ? 'selecionada' : ''} ${m.ativa ? '' : 'inativo'}" data-id="${m.id}">
        <span class="nome">${esc(m.nome)}${m.ativa ? '' : ' <small>inativa</small>'}${taxaDe(m) ? `<small class="taxa">${fmtTaxa(m.taxa)}/min</small>` : ''}</span>
        <span class="info">${resumoCapDia(m)}</span>
      </li>`).join('') : `<li>${todas.length ? 'Nenhuma máquina com esse nome.' : 'Nenhuma máquina cadastrada.'}</li>`;
    $$('#lista-maquinas li[data-id]').forEach((li) => li.addEventListener('click', () => {
      maquinaEditando = li.dataset.id; edicaoMaq = null; renderMaquinas();
      if (window.innerWidth <= 1100) $('#painel-metas').scrollIntoView({ behavior: 'smooth', block: 'start' });
    }));

    // paginação: ‹ 1 2 3 … ›
    const pag = $('#paginacao-maq');
    if (paginas <= 1) { pag.innerHTML = ''; } else {
      const nums = [];
      for (let n = 1; n <= paginas; n++) {
        if (n === 1 || n === paginas || Math.abs(n - paginaMaq) <= 1) nums.push(n);
        else if (nums[nums.length - 1] !== '…') nums.push('…');
      }
      pag.innerHTML = `<button class="pag" data-p="${paginaMaq - 1}" ${paginaMaq === 1 ? 'disabled' : ''} aria-label="Página anterior">‹</button>` +
        nums.map((n) => n === '…' ? '<span class="pag-sep">…</span>'
          : `<button class="pag ${n === paginaMaq ? 'atual' : ''}" data-p="${n}">${n}</button>`).join('') +
        `<button class="pag" data-p="${paginaMaq + 1}" ${paginaMaq === paginas ? 'disabled' : ''} aria-label="Próxima página">›</button>`;
    }
    renderPainelMetas();
  }

  $('#filtro-maquina').addEventListener('input', (e) => { filtroMaq = e.target.value; paginaMaq = 1; renderMaquinas(); });
  $('#filtro-dia-maq').addEventListener('change', (e) => {
    if (!e.target.value) return;
    const painel = $('#painel-metas');
    coletarPainel(painel); diaMetas = e.target.value; renderMaquinas();
  });
  $('#btn-nova-maquina').addEventListener('click', () => {
    const f = $('#form-maquina');
    f.hidden = !f.hidden;
    if (!f.hidden) $('#nova-maquina').focus();
  });
  $('#paginacao-maq').addEventListener('click', (e) => {
    const b = e.target.closest('button[data-p]');
    if (b && !b.disabled) { paginaMaq = Number(b.dataset.p); renderMaquinas(); }
  });

  /* Painel da máquina: dados, escala, e por turno a lista de horários
     (editáveis) com a meta de cada um. Os horários valem para esta máquina. */
  let edicaoMaq = null; // cópia em edição: { ..., horarios: {A:[{hora, meta}]}, ... }

  function abrirEdicao(maq) {
    const h = {};
    ['A', 'B', 'C'].forEach((t) => {
      h[t] = horariosDe(maq, t).map((hora) => {
        const v = maq.metas && maq.metas[t] && maq.metas[t][hora];
        return { hora, meta: v === undefined || v === null ? '' : String(v) };
      });
    });
    const inicio = { A: inicioDe(maq, 'A'), B: inicioDe(maq, 'B'), C: inicioDe(maq, 'C') };
    edicaoMaq = { id: maq.id, nome: maq.nome, metaPadrao: String(maq.metaPadrao), turnos: [...maq.turnos], ativa: maq.ativa, inicio, horarios: h };
  }

  function coletarPainel(painel) {
    if (!edicaoMaq || !$('.metas-turno', painel)) return;
    $$('.metas-turno', painel).forEach((bloco) => {
      edicaoMaq.inicio[bloco.dataset.turno] = $('.in-inicio', bloco).value;
      edicaoMaq.horarios[bloco.dataset.turno] = $$('.meta-linha', bloco).map((l) => ({
        hora: $('.in-hora', l).value, meta: $('.in-meta', l).value,
      }));
    });
  }

  // meta que o quadro vai usar, com os horários, intervalos e meta padrão ainda em edição
  function metasPainel(maq, e, t) {
    const ls = e.horarios[t];
    const temp = {
      nome: maq.nome, taxa: maq.taxa, metaPadrao: Number(e.metaPadrao) || 0,
      inicio: { [t]: e.inicio[t] }, horarios: { [t]: ls.map((l) => l.hora).filter(Boolean) },
      metas: { [t]: Object.fromEntries(ls.filter((l) => l.meta !== '').map((l) => [l.hora, Number(l.meta)])) },
    };
    return metasDoTurno(temp, t, diaMetas);
  }

  function renderPainelMetas() {
    const painel = $('#painel-metas');
    const maq = dados.maquinas.find((m) => m.id === maquinaEditando);
    if (!maq) { edicaoMaq = null; painel.innerHTML = '<h2>Metas e horários</h2><p class="ajuda">Escolha uma máquina na lista.</p>'; return; }
    if (!edicaoMaq || edicaoMaq.id !== maq.id) abrirEdicao(maq);
    const e = edicaoMaq;
    painel.innerHTML = `
      <div class="painel-cab">
        <div>
          <span class="painel-rotulo">Editando</span>
          <h2>${esc(maq.nome)}</h2>
        </div>
        <div class="painel-selos">
          <span class="selo-info">${esc(linhaDe(maq))}</span>
          ${taxaDe(maq) ? `<span class="selo-info">Taxa ${fmtTaxa(maq.taxa)}/min</span>` : '<span class="selo-info sem">Sem taxa</span>'}
          <span class="selo-info ${maq.ativa ? 'ok' : 'sem'}">${maq.ativa ? 'Ativa' : 'Inativa'}</span>
          <span class="selo-info">Metas de ${formatarDia(diaMetas)}</span>
        </div>
      </div>
      <div class="metas-grid">
        ${['A', 'B', 'C'].map((t) => {
          const cap = capacidadeDe(maq, t, diaMetas);
          // meta que a planilha dá para cada horário, já com os horários e intervalos em edição
          const dist = metasPainel(maq, e, t);
          const selo = taxaDe(maq)
            ? `<span class="selo-cap" data-soma>Capacidade ${fmt(somaMetas(dist))}</span>`
            : (cap === null ? '<span class="selo-cap sem">Sem planilha</span>'
            : cap > 0 ? `<span class="selo-cap">Capacidade ${fmt(Math.round(cap))}</span>` : '<span class="selo-cap zero">Capacidade 0</span>');
          return `
          <div class="metas-turno ${e.turnos.includes(t) ? '' : 'desligado'}" data-turno="${t}">
            <h3><span>Turno ${t}</span> <span class="selos">${e.turnos.includes(t) ? selo : '<span class="selo-cap sem">Fora da escala</span>'}</span></h3>
            <label class="entrada-turno" title="Quando o turno pega a máquina (o anterior sai). A meta da primeira linha conta a partir daqui."><span>Início na máquina</span>
              <input type="time" class="in-inicio" value="${esc(e.inicio[t])}" aria-label="Início na máquina do turno ${t}"></label>
            <div class="meta-cab"><span title="Fim do período: a linha cobre do horário anterior até ela">Hora (até)</span><span title="Meta que o quadro vai usar no dia escolhido (taxa, planilha ou manual)">Quadro</span><span>Manual</span><span></span></div>
            ${e.horarios[t].map((l, i) => `
              <div class="meta-linha">
                <input type="time" class="in-hora" value="${esc(l.hora)}" aria-label="Horário">
                <span class="meta-plan">${dist[l.hora] ? fmt(dist[l.hora]) : '—'}</span>
                <input type="number" inputmode="numeric" min="0" class="in-meta" value="${esc(l.meta)}" placeholder="${Number(e.metaPadrao) > 0 ? esc(e.metaPadrao) : ''}" aria-label="Meta manual do horário">
                <button type="button" class="btn-x" data-turno="${t}" data-i="${i}" title="Remover horário" aria-label="Remover horário">×</button>
              </div>`).join('')}
            <button type="button" class="btn mini btn-add-hora" data-turno="${t}">+ Adicionar horário</button>
          </div>`;
        }).join('')}
      </div>
      <div class="painel-acoes">
        <button class="btn primario" id="m-salvar">Salvar alterações</button>
        <span class="msg" id="m-msg"></span>
        <span class="espaco"></span>
        <button class="btn mini" id="m-limpar" title="Limpa a coluna Manual de todas as horas">Limpar manuais</button>
        <button class="btn mini" id="m-restaurar">Horários padrão</button>
        <button class="btn mini perigo" id="m-excluir">Excluir</button>
      </div>`;

    // atualiza só a coluna Planilha, sem redesenhar (não tira o foco do campo tocado)
    $$('.in-meta, .in-hora, .in-inicio', painel).forEach((i) => i.addEventListener('change', () => {
      coletarPainel(painel);
      $$('.metas-turno', painel).forEach((bloco) => {
        const t = bloco.dataset.turno;
        const ls = e.horarios[t];
        const dist = metasPainel(maq, e, t);
        const soma = $('[data-soma]', bloco);
        if (soma) soma.textContent = `Capacidade ${fmt(somaMetas(dist))}`;
        $$('.meta-linha', bloco).forEach((linha, idx) => { $('.meta-plan', linha).textContent = dist[ls[idx].hora] ? fmt(dist[ls[idx].hora]) : '—'; });
      });
    }));
    $('#m-limpar', painel).addEventListener('click', () => { $$('.in-meta', painel).forEach((i) => { i.value = ''; }); });
    $('#m-restaurar', painel).addEventListener('click', () => {
      coletarPainel(painel);
      ['A', 'B', 'C'].forEach((t) => {
        const metas = Object.fromEntries(e.horarios[t].map((l) => [l.hora, l.meta]));
        e.horarios[t] = HORARIOS_PADRAO[t].map((hora) => ({ hora, meta: metas[hora] || '' }));
        e.inicio[t] = INICIO_PADRAO[t];
      });
      renderPainelMetas();
      $('#m-msg').textContent = 'Horários padrão carregados. Clique em Salvar para aplicar.';
    });
    $$('.btn-x', painel).forEach((b) => b.addEventListener('click', () => {
      coletarPainel(painel);
      e.horarios[b.dataset.turno].splice(Number(b.dataset.i), 1);
      renderPainelMetas();
    }));
    $$('.btn-add-hora', painel).forEach((b) => b.addEventListener('click', () => {
      coletarPainel(painel);
      const lista = e.horarios[b.dataset.turno];
      const ult = lista.length ? lista[lista.length - 1].hora : '00:00';
      const novo = String((Math.floor(minutos(ult || '00:00') / 60) + 1) % 24).padStart(2, '0') + ':00';
      lista.push({ hora: novo, meta: '' });
      renderPainelMetas();
      const ins = $$(`.metas-turno[data-turno="${b.dataset.turno}"] .in-hora`, $('#painel-metas'));
      ins[ins.length - 1].focus();
    }));

    $('#m-salvar', painel).addEventListener('click', () => {
      coletarPainel(painel);
      const msg = $('#m-msg', painel);
      const erro = (t) => { msg.textContent = t; msg.className = 'msg erro'; };
      const nome = e.nome.trim();
      if (!nome) return erro('A máquina está sem nome.');
      const horarios = {}, metas = {};
      for (const t of ['A', 'B', 'C']) {
        const linhasT = e.horarios[t].filter((l) => l.hora);
        const vistos = new Set();
        for (const l of linhasT) { if (vistos.has(l.hora)) return erro(`O turno ${t} tem o horário ${l.hora} repetido.`); vistos.add(l.hora); }
        if (e.turnos.includes(t) && !linhasT.length) return erro(`O turno ${t} está na escala e precisa de pelo menos um horário.`);
        if (!e.inicio[t]) return erro(`Informe o início na máquina do turno ${t}.`);
        if (linhasT.some((l) => l.hora === e.inicio[t])) return erro(`No turno ${t}, o início na máquina (${e.inicio[t]}) não pode ser também uma linha do quadro.`);
        horarios[t] = ordenarHorarios(linhasT.map((l) => l.hora), e.inicio[t]);
        linhasT.forEach((l) => { if (l.meta !== '') { metas[t] = metas[t] || {}; metas[t][l.hora] = Number(l.meta); } });
      }
      const lista = dados.maquinas;
      const m = lista.find((x) => x.id === maq.id);
      Object.assign(m, { nome, metaPadrao: Number(e.metaPadrao) || 0, ativa: e.ativa, turnos: e.turnos, inicio: { ...e.inicio }, horarios, metas });
      dados.maquinas = lista;
      edicaoMaq = null;
      renderMaquinas();
      toast('Máquina salva');
    });

    $('#m-excluir', painel).addEventListener('click', () => {
      const msg = $('#m-msg', painel);
      if (msg.dataset.confirmar !== '1') {
        msg.textContent = 'Clique de novo para confirmar. O histórico já enviado continua no banco.';
        msg.className = 'msg erro'; msg.dataset.confirmar = '1';
        return;
      }
      dados.maquinas = dados.maquinas.filter((x) => x.id !== maq.id);
      maquinaEditando = null; edicaoMaq = null;
      renderMaquinas();
      toast('Máquina excluída');
    });
  }

  /* ---------- Importar capacidade da semana ---------- */
  const lerNumero = (v) => {
    if (typeof v === 'number') return v;
    let s = String(v == null ? '' : v).trim().replace(/\s/g, '');
    if (!s) return NaN;
    if (s.includes(',')) s = s.replace(/\./g, '').replace(',', '.');
    return Number(s);
  };
  const lerData = (v) => {
    if (typeof v === 'number' && v > 20000) return new Date(Math.round((v - 25569) * 86400000)).toISOString().slice(0, 10);
    const m = String(v == null ? '' : v).trim().match(/^(\d{1,2})[\/\-.](\d{1,2})[\/\-.](\d{2,4})/);
    if (m) { const ano = m[3].length === 2 ? '20' + m[3] : m[3]; return `${ano}-${m[2].padStart(2, '0')}-${m[1].padStart(2, '0')}`; }
    const iso = String(v).match(/^(\d{4})-(\d{2})-(\d{2})/);
    return iso ? iso[0] : null;
  };

  async function lerPlanilhaCapacidade(arquivo) {
    if (typeof XLSX === 'undefined') throw new Error('Leitor de planilha não carregou (js/vendor/xlsx.full.min.js).');
    const buf = await arquivo.arrayBuffer();
    let wb;
    if (/\.(csv|txt)$/i.test(arquivo.name)) {
      let texto = new TextDecoder('utf-8').decode(buf);
      if (texto.includes('\uFFFD')) texto = new TextDecoder('windows-1252').decode(buf);
      wb = XLSX.read(texto, { type: 'string', raw: true });
    } else {
      wb = XLSX.read(buf, { type: 'array' });
    }
    const linhas = XLSX.utils.sheet_to_json(wb.Sheets[wb.SheetNames[0]], { header: 1, blankrows: false, defval: '', raw: true });
    if (!linhas.length) return { registros: [], erros: 0 };
    const cab = linhas[0].map((c) => semAcento(String(c)).trim());
    const achar = (teste) => cab.findIndex(teste);
    let col = {
      data: achar((c) => c === 'data'),
      turno: achar((c) => c === 'turno'),
      maq: achar((c) => c.startsWith('maquina')),
      cap: achar((c) => c.startsWith('capacidade')),
    };
    let inicio = 1;
    if (Object.values(col).some((i) => i < 0)) {
      if (lerData(linhas[0][0])) { col = { data: 0, turno: 1, maq: 2, cap: 6 }; inicio = 0; } // sem cabeçalho: ordem padrão da base
      else throw new Error('Não achei as colunas Data, Turno, Maquinas e Capacidade.');
    }
    const registros = []; let erros = 0;
    linhas.slice(inicio).forEach((l) => {
      const dia = lerData(l[col.data]);
      const turno = String(l[col.turno]).trim().toUpperCase();
      const maquina = String(l[col.maq]).trim();
      const cap = lerNumero(l[col.cap]);
      if (!dia || !['A', 'B', 'C'].includes(turno) || !maquina || Number.isNaN(cap)) { erros++; return; }
      registros.push({ dia, turno, maquina, cap });
    });
    return { registros, erros };
  }

  function renderResumoCapacidade() {
    const caps = dados.capacidades;
    const dias = [...new Set(Object.keys(caps).map((k) => k.split('|')[0]))].sort();
    $('#cap-atual').textContent = dias.length
      ? `Capacidade carregada de ${formatarDia(dias[0])} a ${formatarDia(dias[dias.length - 1])} (${Object.keys(caps).length} linhas).`
      : 'Nenhuma capacidade carregada ainda. Sem planilha, o quadro usa as metas manuais da máquina.';
  }

  $('#arquivo-capacidade').addEventListener('change', async (e) => {
    const arq = e.target.files[0];
    const res = $('#resultado-capacidade');
    if (!arq) { res.hidden = true; return; }
    res.hidden = false;
    res.innerHTML = '<p class="msg">Lendo planilha…</p>';
    try {
      const { registros, erros } = await lerPlanilhaCapacidade(arq);
      if (!registros.length) throw new Error('Nenhuma linha válida encontrada.');
      const dias = [...new Set(registros.map((r) => r.dia))].sort();
      const codigos = [...new Set(registros.map((r) => r.maquina))];
      const existentes = new Set(dados.maquinas.map((m) => codigoMaquina(m.nome)));
      const novas = codigos.filter((c) => !existentes.has(codigoMaquina(c)));
      const comCap = registros.filter((r) => r.cap > 0).length;
      res.innerHTML = `
        <p><strong>${esc(arq.name)}</strong>: ${registros.length} linhas de ${formatarDia(dias[0])} a ${formatarDia(dias[dias.length - 1])}.</p>
        <ul class="resumo-importacao">
          <li><b>${codigos.length}</b> máquinas na planilha</li>
          <li><b>${comCap}</b> turnos com capacidade programada; <b>${registros.length - comCap}</b> com capacidade 0 (ficam "Sem meta")</li>
          ${erros ? `<li><b>${erros}</b> linhas ignoradas por falta de data, turno, máquina ou capacidade</li>` : ''}
        </ul>
        ${novas.length ? `<label class="check-linha"><input type="checkbox" id="cap-criar" checked>
          Cadastrar as ${novas.length} máquinas que ainda não existem: ${novas.slice(0, 12).map(esc).join(', ')}${novas.length > 12 ? '…' : ''}</label>` : ''}
        <p class="ajuda">Os dias desta planilha substituem a capacidade que já existia para eles. Dias anteriores ficam guardados.</p>
        <div class="acoes">
          <button class="btn primario" id="cap-confirmar">Importar capacidade</button>
          <button class="btn" id="cap-cancelar">Cancelar</button>
        </div>`;
      $('#cap-cancelar').addEventListener('click', () => { e.target.value = ''; res.hidden = true; });
      $('#cap-confirmar').addEventListener('click', async (ev) => {
        if (REMOTO) {
          ev.currentTarget.disabled = true; ev.currentTarget.textContent = 'Enviando…';
          try { await nuvem.substituirCapacidades(dias, registros); }
          catch (err) { toast('Não consegui salvar a capacidade: ' + err.message, true); ev.currentTarget.disabled = false; ev.currentTarget.textContent = 'Importar capacidade'; return; }
        }
        const caps = dados.capacidades;
        const diasSet = new Set(dias);
        Object.keys(caps).forEach((k) => { if (diasSet.has(k.split('|')[0])) delete caps[k]; });
        registros.forEach((r) => { caps[chaveCapacidade(r.dia, r.turno, r.maquina)] = r.cap; });
        dados.capacidades = caps;
        let criadas = 0;
        const chk = $('#cap-criar');
        if (chk && chk.checked) {
          const lista = dados.maquinas;
          novas.forEach((nome) => {
            lista.push({ id: novoId('maq'), nome, metaPadrao: 0, turnos: ['A', 'B', 'C'], inicio: clonar(INICIO_PADRAO), horarios: clonar(HORARIOS_PADRAO), metas: {}, ativa: true });
            criadas++;
          });
          lista.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
          dados.maquinas = lista;
        }
        e.target.value = ''; res.hidden = true;
        renderMaquinas();
        toast(`Capacidade importada (${registros.length} linhas)` + (criadas ? `, ${criadas} máquinas cadastradas` : ''));
      });
    } catch (err) {
      res.innerHTML = `<p class="msg erro">Não consegui ler essa planilha. ${esc(err.message || '')}</p>`;
    }
  });

  $('#form-maquina').addEventListener('submit', (e) => {
    e.preventDefault();
    const nome = $('#nova-maquina').value.trim();
    const meta = $('#nova-meta').value;
    if (!nome || meta === '') return;
    const lista = dados.maquinas;
    if (lista.some((m) => semAcento(m.nome) === semAcento(nome))) { toast('Já existe uma máquina com esse nome', true); return; }
    const nova = { id: novoId('maq'), nome, metaPadrao: Number(meta), turnos: ['A', 'B', 'C'], inicio: clonar(INICIO_PADRAO), horarios: clonar(HORARIOS_PADRAO), metas: {}, ativa: true };
    lista.push(nova);
    dados.maquinas = lista;
    maquinaEditando = nova.id;
    e.target.reset();
    renderMaquinas();
    toast('Máquina cadastrada');
  });

  /* =======================================================================
     INSERIR MOTIVOS (manual ou por planilha)
     ======================================================================= */
  let motivoEditando = null;
  const limparNome = (s) => String(s == null ? '' : s).replace(/\s+/g, ' ').trim();

  function renderMotivos() {
    const lista = dados.motivos;
    const termo = semAcento($('#busca-motivo').value.trim());
    const filtrados = termo ? lista.filter((m) => semAcento(m.nome).includes(termo)) : lista;
    const ativos = lista.filter((m) => m.ativo).length;
    $('#qtd-motivos').textContent = `${lista.length} motivos cadastrados, ${ativos} ativos` + (termo ? ` · ${filtrados.length} encontrados` : '');
    $('#lista-motivos').innerHTML = filtrados.length ? filtrados.map((m) => m.id === motivoEditando ? `
      <li data-id="${m.id}">
        <input type="text" value="${esc(m.nome)}" class="inp-renomear">
        <button class="btn mini primario" data-acao="salvar">Salvar</button>
        <button class="btn mini" data-acao="cancelar">Cancelar</button>
      </li>` : `
      <li data-id="${m.id}" class="${m.ativo ? '' : 'inativo'}">
        <span class="nome">${esc(m.nome)}</span>
        <button class="btn mini" data-acao="renomear">Renomear</button>
        <button class="btn mini" data-acao="alternar">${m.ativo ? 'Desativar' : 'Ativar'}</button>
      </li>`).join('') : `<li>${lista.length ? 'Nenhum motivo encontrado.' : 'Nenhum motivo cadastrado.'}</li>`;
  }

  $('#lista-motivos').addEventListener('click', (ev) => {
    const b = ev.target.closest('button[data-acao]');
    if (!b) return;
    const li = b.closest('li');
    const ms = dados.motivos;
    const m = ms.find((x) => x.id === li.dataset.id);
    if (b.dataset.acao === 'renomear') motivoEditando = m.id;
    if (b.dataset.acao === 'cancelar') motivoEditando = null;
    if (b.dataset.acao === 'alternar') { m.ativo = !m.ativo; dados.motivos = ms; }
    if (b.dataset.acao === 'salvar') {
      const novo = limparNome($('.inp-renomear', li).value);
      if (novo && ms.some((x) => x.id !== m.id && semAcento(x.nome) === semAcento(novo))) { toast('Já existe um motivo com esse nome', true); return; }
      if (novo) { m.nome = novo; dados.motivos = ms; }
      motivoEditando = null;
    }
    renderMotivos();
    const inp = $('#lista-motivos .inp-renomear');
    if (inp) { inp.focus(); inp.addEventListener('keydown', (e2) => { if (e2.key === 'Enter') $('#lista-motivos [data-acao="salvar"]').click(); }); }
  });
  $('#busca-motivo').addEventListener('input', renderMotivos);

  $('#form-motivo').addEventListener('submit', (e) => {
    e.preventDefault();
    const nome = limparNome($('#novo-motivo').value);
    if (!nome) return;
    const ms = dados.motivos;
    if (ms.some((m) => semAcento(m.nome) === semAcento(nome))) { toast('Esse motivo já existe', true); return; }
    ms.push({ id: novoId('mot'), nome, ativo: true });
    dados.motivos = ms;
    e.target.reset();
    renderMotivos();
    toast('Motivo adicionado');
  });

  /* ---------- Importação por planilha ---------- */
  let importacao = null; // { novos: [nomes], existentes, repetidos, naPlanilha: Set }

  async function lerPlanilha(arquivo) {
    if (typeof XLSX === 'undefined') throw new Error('Leitor de planilha não carregou (js/vendor/xlsx.full.min.js).');
    const buf = await arquivo.arrayBuffer();
    let wb;
    if (/\.(csv|txt)$/i.test(arquivo.name)) {
      // CSV salvo pelo Excel em português costuma vir em Windows-1252 e separado por ";"
      let texto = new TextDecoder('utf-8').decode(buf);
      if (texto.includes('\uFFFD')) texto = new TextDecoder('windows-1252').decode(buf);
      wb = XLSX.read(texto, { type: 'string' });
    } else {
      wb = XLSX.read(buf, { type: 'array' });
    }
    const aba = wb.Sheets[wb.SheetNames[0]];
    const linhas = XLSX.utils.sheet_to_json(aba, { header: 1, blankrows: false, defval: '' });
    if (!linhas.length) return [];
    // coluna: a que tiver "motivo" no cabeçalho; se não houver, a primeira
    const cab = linhas[0].map((c) => semAcento(limparNome(c)));
    let col = cab.findIndex((c) => c.includes('motivo'));
    let inicio = 1;
    if (col < 0) {
      col = 0;
      inicio = /descri|nome|impacto/.test(cab[0] || '') ? 1 : 0;
    }
    return linhas.slice(inicio).map((l) => limparNome(l[col])).filter(Boolean);
  }

  $('#arquivo-motivos').addEventListener('change', async (e) => {
    const arq = e.target.files[0];
    const res = $('#resultado-importacao');
    importacao = null;
    if (!arq) { res.hidden = true; return; }
    res.hidden = false;
    res.innerHTML = '<p class="msg">Lendo planilha…</p>';
    try {
      const nomes = await lerPlanilha(arq);
      const existentes = new Set(dados.motivos.map((m) => semAcento(m.nome)));
      const vistos = new Set();
      const novos = []; let jaExistem = 0, repetidos = 0;
      nomes.forEach((n) => {
        const k = semAcento(n);
        if (vistos.has(k)) { repetidos++; return; }
        vistos.add(k);
        if (existentes.has(k)) jaExistem++; else novos.push(n);
      });
      importacao = { novos, naPlanilha: vistos };
      const foraDaPlanilha = dados.motivos.filter((m) => m.ativo && !vistos.has(semAcento(m.nome))).length;
      res.innerHTML = `
        <p><strong>${esc(arq.name)}</strong>: ${nomes.length} linhas com motivo.</p>
        <ul class="resumo-importacao">
          <li><b>${novos.length}</b> novos para cadastrar</li>
          <li><b>${jaExistem}</b> já cadastrados (ficam como estão)</li>
          ${repetidos ? `<li><b>${repetidos}</b> repetidos na própria planilha (entram uma vez só)</li>` : ''}
        </ul>
        ${novos.length ? `<p class="ajuda">Exemplos: ${novos.slice(0, 8).map(esc).join(', ')}${novos.length > 8 ? '…' : ''}</p>` : ''}
        ${foraDaPlanilha ? `<label class="check-linha"><input type="checkbox" id="imp-desativar">
          Desativar os ${foraDaPlanilha} motivos ativos que não estão nesta planilha</label>` : ''}
        <div class="acoes">
          <button class="btn primario" id="imp-confirmar" ${novos.length || foraDaPlanilha ? '' : 'disabled'}>Importar</button>
          <button class="btn" id="imp-cancelar">Cancelar</button>
        </div>`;
      $('#imp-cancelar').addEventListener('click', () => { importacao = null; e.target.value = ''; res.hidden = true; });
      $('#imp-confirmar').addEventListener('click', () => {
        const ms = dados.motivos;
        importacao.novos.forEach((nome) => ms.push({ id: novoId('mot'), nome, ativo: true }));
        let desativados = 0;
        const chk = $('#imp-desativar');
        if (chk && chk.checked) ms.forEach((m) => { if (m.ativo && !importacao.naPlanilha.has(semAcento(m.nome))) { m.ativo = false; desativados++; } });
        dados.motivos = ms;
        toast(`${importacao.novos.length} motivos importados` + (desativados ? `, ${desativados} desativados` : ''));
        importacao = null; e.target.value = ''; res.hidden = true;
        renderMotivos();
      });
    } catch (err) {
      res.innerHTML = `<p class="msg erro">Não consegui ler essa planilha. ${esc(err.message || '')}</p>`;
    }
  });

  $('#btn-modelo-motivos').addEventListener('click', () => {
    const ws = XLSX.utils.aoa_to_sheet([['Motivo'], ['Haste falhada'], ['Algodão ruptura'], ['Sem cartucho']]);
    ws['!cols'] = [{ wch: 40 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Motivos');
    XLSX.writeFile(wb, 'modelo-motivos.xlsx');
  });
  $('#btn-exportar-motivos').addEventListener('click', () => {
    const ws = XLSX.utils.aoa_to_sheet([['Motivo', 'Ativo'], ...dados.motivos.map((m) => [m.nome, m.ativo ? 'Sim' : 'Não'])]);
    ws['!cols'] = [{ wch: 40 }, { wch: 8 }];
    const wb = XLSX.utils.book_new(); XLSX.utils.book_append_sheet(wb, ws, 'Motivos');
    XLSX.writeFile(wb, 'motivos-cadastrados.xlsx');
  });

  /* =======================================================================
     BACKUP (só admin): baixa todas as tabelas numa planilha, uma aba por tabela,
     com os nomes de coluna do banco para dar para restaurar
     ======================================================================= */
  const TABELAS_BACKUP = [
    ['producao_hora', 'id'], ['producao_historico', 'id'], ['maquinas', 'id'],
    ['motivos', 'id'], ['capacidades', 'dia,turno,maquina'], ['operadores', 'nome'],
  ];
  $('#btn-backup').addEventListener('click', async (e) => {
    const btn = e.currentTarget, msg = $('#msg-backup');
    if (!REMOTO || !ehAdmin()) return;
    btn.disabled = true; msg.className = 'msg'; msg.textContent = 'Baixando os dados…';
    try {
      const wb = XLSX.utils.book_new();
      const contagem = {};
      for (const [tabela, ordem] of TABELAS_BACKUP) {
        const linhas = await nuvem.tudo(tabela, (q) => ordem.split(',').reduce((x, c) => x.order(c), q));
        // listas e objetos vão como JSON, para não perder nada na planilha
        const planas = linhas.map((l) => Object.fromEntries(Object.entries(l).map(([k, v]) => [k, v !== null && typeof v === 'object' ? JSON.stringify(v) : v])));
        XLSX.utils.book_append_sheet(wb, planas.length ? XLSX.utils.json_to_sheet(planas) : XLSX.utils.aoa_to_sheet([['(sem registros)']]), tabela);
        contagem[tabela] = linhas.length;
      }
      const agora = new Date(), hhmm = String(agora.getHours()).padStart(2, '0') + String(agora.getMinutes()).padStart(2, '0');
      XLSX.writeFile(wb, `backup-hora-a-hora-${hojeISO(agora)}-${hhmm}.xlsx`);
      msg.className = 'msg ok';
      msg.textContent = `Backup baixado: ${fmt(contagem.producao_hora)} lançamentos, ${fmt(contagem.producao_historico)} correções e ${fmt(contagem.maquinas)} máquinas.`;
    } catch (err) {
      msg.className = 'msg erro'; msg.textContent = 'Não consegui baixar o backup: ' + err.message;
    }
    btn.disabled = false;
  });

  // copia para o servidor os cadastros que ficaram no navegador durante os testes
  $('#btn-importar-local').addEventListener('click', () => {
    const locais = ler(CHAVES.maquinas, []).filter((m) => !/^Haste Maq [56]$/.test(m.nome));
    const lista = dados.maquinas;
    const porCodigo = new Map(lista.map((m) => [codigoMaquina(m.nome), m]));
    let novas = 0, taxas = 0;
    locais.forEach((m) => {
      const ex = porCodigo.get(codigoMaquina(m.nome));
      if (!ex) { lista.push(m); novas++; } else if (!taxaDe(ex) && taxaDe(m)) { ex.taxa = m.taxa; taxas++; }
    });
    dados.maquinas = lista;
    const ms = dados.motivos;
    const nomes = new Set(ms.map((x) => semAcento(x.nome)));
    let mots = 0;
    ler(CHAVES.motivos, []).forEach((x) => { if (!nomes.has(semAcento(x.nome))) { ms.push(x); mots++; } });
    dados.motivos = ms;
    localStorage.setItem('hh_copiado', '1');
    toast(`Copiado: ${novas} máquinas, ${taxas} taxas e ${mots} motivos`);
    renderMaquinas();
  });

  /* =======================================================================
     TAXAS (peças por minuto de cada máquina)
     ======================================================================= */
  let filtroTaxa = '';
  const lerTaxa = (v) => {
    const t = String(v || '').trim().replace(/\s/g, '');
    if (!t) return null;
    const n = Number(t.includes(',') ? t.replace(/\./g, '').replace(',', '.') : t);
    return Number.isFinite(n) && n >= 0 ? n : NaN;
  };

  // capacidade de cada turno pela taxa: soma de minutos × taxa das linhas
  const capsPelaTaxa = (m) => ['A', 'B', 'C'].map((t) => (taxaDe(m) ? fmt(metaPlanejada(m, t, null)) : '—'));

  function renderTaxas() {
    const todas = dados.maquinas.sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
    const termo = semAcento(filtroTaxa.trim()).replace(/\s+/g, '');
    const lista = termo ? todas.filter((m) => semAcento(m.nome).replace(/\s+/g, '').includes(termo)) : todas;
    const comTaxa = todas.filter((m) => taxaDe(m)).length;
    $('#qtd-taxas').textContent = `${todas.length} máquinas, ${comTaxa} com taxa` + (termo ? ` · ${lista.length} encontradas` : '');
    const nomesLinhas = [...new Set(['Algodão', 'Hastes', 'Intermediário', ...todas.map((m) => m.linha).filter(Boolean)])];
    $('#lista-linhas').innerHTML = nomesLinhas.map((l) => `<option value="${esc(l)}">`).join('');
    $('#tabela-taxas').innerHTML = lista.length ? lista.map((m) => `
      <tr data-id="${m.id}">
        <td class="taxa-maq">${esc(m.nome)}${m.ativa ? '' : ' <small>(inativa)</small>'}</td>
        <td><input type="text" class="in-linha" list="lista-linhas" value="${esc(m.linha || '')}" placeholder="${esc(linhaSugerida(m) || 'ex: Hastes')}" aria-label="Linha da ${esc(m.nome)}"></td>
        <td><input type="text" inputmode="decimal" class="in-taxa" value="${taxaDe(m) ? fmtTaxa(m.taxa) : ''}" placeholder="ex: 13,4" aria-label="Taxa da ${esc(m.nome)}"></td>
        <td class="taxa-hora">${taxaDe(m) ? fmt(Math.round(m.taxa * 60)) : '—'}</td>
        ${capsPelaTaxa(m).map((c) => `<td class="taxa-cap">${c}</td>`).join('')}
      </tr>`).join('') : `<tr><td colspan="7" class="vazio-taxa">${todas.length ? 'Nenhuma máquina com esse nome.' : 'Nenhuma máquina cadastrada. Cadastre em "Ajuste metas e máquinas".'}</td></tr>`;
  }

  $('#filtro-taxa').addEventListener('input', (e) => { filtroTaxa = e.target.value; renderTaxas(); });
  $('#tabela-taxas').addEventListener('change', (e) => {
    const inLinha = e.target.closest('.in-linha');
    if (inLinha) {
      const lista = dados.maquinas;
      const m = lista.find((x) => x.id === inLinha.closest('tr').dataset.id);
      const v = limparNome(inLinha.value);
      if ((m.linha || '') === v) return;
      if (v) m.linha = v; else delete m.linha;
      dados.maquinas = lista;
      inLinha.value = v;
      toast(v ? `${m.nome} na linha ${v}` : `Linha da ${m.nome} removida`);
      return;
    }
    const inp = e.target.closest('.in-taxa');
    if (!inp) return;
    const tr = inp.closest('tr');
    const v = lerTaxa(inp.value);
    if (Number.isNaN(v)) { toast('Taxa inválida. Use número, ex: 13,4', true); inp.focus(); return; }
    const lista = dados.maquinas;
    const m = lista.find((x) => x.id === tr.dataset.id);
    if (v === null || v === 0) delete m.taxa; else m.taxa = v;
    dados.maquinas = lista;
    $('.taxa-hora', tr).textContent = taxaDe(m) ? fmt(Math.round(m.taxa * 60)) : '—';
    capsPelaTaxa(m).forEach((c, i) => { $$('.taxa-cap', tr)[i].textContent = c; });
    inp.value = taxaDe(m) ? fmtTaxa(m.taxa) : '';
    const comTaxa = lista.filter((x) => taxaDe(x)).length;
    $('#qtd-taxas').textContent = $('#qtd-taxas').textContent.replace(/\d+ com taxa/, `${comTaxa} com taxa`);
    toast(taxaDe(m) ? `Taxa da ${m.nome} salva` : `Taxa da ${m.nome} removida`);
  });
  $('#tabela-taxas').addEventListener('keydown', (e) => {
    if (e.key !== 'Enter' || !e.target.matches('.in-taxa, .in-linha')) return;
    e.preventDefault();
    const ins = $$('#tabela-taxas .' + e.target.className.split(' ')[0]);
    const prox = ins[ins.indexOf(e.target) + 1];
    if (prox) prox.focus(); else e.target.blur();
  });

  /* =======================================================================
     PRODUÇÕES POR MÁQUINA: um card por máquina, agrupado por linha
     ======================================================================= */
  const ORDEM_LINHAS = ['Algodão', 'Hastes', 'Intermediário'];
  // linha padrão de cada máquina, na ordem em que os cards aparecem (ordem passada pela produção)
  const MAPA_LINHAS = {
    'Algodão': ['BOL50', 'BOL95', 'HID25', 'DIS300', 'DIS500', 'HID50', 'QDN', 'ABS', 'QUA1', 'QUA2'],
    'Hastes': ['HAS13', 'HAS8', 'HAS1', 'HAS4', 'HAS7', 'HAS12', 'HAS14', 'HAS16', 'HAS15', 'HAS9', 'HAS6', 'HAS2', 'HAS10', 'HAS3', 'HAS5'],
    'Intermediário': ['CAR5', 'CAR6', 'CAR8', 'CAR9', 'CAR7', 'JET'],
  };
  const POSICAO_MAQ = {};
  Object.values(MAPA_LINHAS).forEach((lista) => lista.forEach((c, i) => { POSICAO_MAQ[c] = i; }));
  // enquanto a linha não é cadastrada na aba Taxas e linhas, usa a linha padrão
  function linhaSugerida(m) {
    const c = codigoMaquina(m.nome);
    return Object.keys(MAPA_LINHAS).find((l) => MAPA_LINHAS[l].includes(c)) || '';
  }
  const linhaDe = (m) => m.linha || linhaSugerida(m) || 'Sem linha';

  const somarDias = (iso, n) => { const d = new Date(iso + 'T12:00:00'); d.setDate(d.getDate() + n); return hojeISO(d); };
  // semana de segunda a domingo
  const inicioSemana = (iso) => somarDias(iso, -((new Date(iso + 'T12:00:00').getDay() + 6) % 7));
  const pct = (real, meta) => (meta > 0 ? Math.round((real / meta) * 100) : null);
  const classeEfic = (p) => (p === null ? 'sem' : p >= 95 ? 'boa' : p >= 80 ? 'media' : 'baixa');
  const fmtPct = (p) => (p === null ? '—' : p + '%');

  const pDia = $('#p-dia'), pFiltro = $('#p-filtro');
  let regsSemana = [], semanaCarregada = '';

  let diaEscolhido = false; // sem escolha manual, a tela acompanha o dia de produção atual
  async function renderProducoes(forcar, silencioso) {
    if (!diaEscolhido || !pDia.value) pDia.value = turnoAgora().dia;
    const dia = pDia.value, seg = inicioSemana(dia), dom = somarDias(seg, 6);
    $('#p-semana').textContent = `Semana de ${formatarDia(seg)} a ${formatarDia(dom)} (segunda a domingo). Eficiência = produção ÷ meta total do turno, do dia ou da semana.`;
    if (forcar || semanaCarregada !== seg) {
      const caixa = $('#cards-producao');
      if (!silencioso) caixa.innerHTML = '<div class="card carregando">Carregando…</div>';
      try {
        regsSemana = REMOTO ? await nuvem.periodo(seg, dom) : Object.values(dados.banco).filter((r) => r.dia >= seg && r.dia <= dom);
        semanaCarregada = seg;
      } catch (e) { if (!silencioso) { caixa.innerHTML = ''; toast('Sem conexão com o servidor: ' + e.message, true); } return; }
    }
    desenharCards(dia, seg);
    if (tv.ativo) desenharTV();
  }

  function turnoComecou(dia, turno) {
    const ag = turnoAgora();
    return dia < ag.dia || (dia === ag.dia && ag.turno && ORDEM_T[turno] <= ORDEM_T[ag.turno]);
  }

  function resumoMaquina(m, dia, seg) {
    const regs = regsSemana.filter((r) => r.maquinaId === m.id);
    const metaReg = (r) => (r.meta === null || r.meta === undefined ? metaDe(m, r.turno, r.hora, r.dia) || 0 : Number(r.meta));
    const soma = (lista, f) => lista.reduce((a, r) => a + (Number(f(r)) || 0), 0);
    const doDia = regs.filter((r) => r.dia === dia);
    const turnos = ['A', 'B', 'C'].filter((t) => (m.turnos || []).includes(t) || doDia.some((r) => r.turno === t)).map((t) => {
      const rs = doDia.filter((r) => r.turno === t);
      return { t, prod: soma(rs, (r) => r.producao), meta: soma(rs, metaReg), horas: rs.length, total: horariosDe(m, t).length, plan: metaPlanejada(m, t, dia) };
    });
    const dias = Array.from({ length: 7 }, (_, i) => somarDias(seg, i));
    const semana = {
      prod: soma(regs, (r) => r.producao), meta: soma(regs, metaReg),
      // meta da semana só até o turno em andamento (inteiro); turnos que ainda não começaram ficam fora
      plan: dias.reduce((a, d) => a + (m.turnos || []).filter((t) => turnoComecou(d, t)).reduce((b, t) => b + metaPlanejada(m, t, d), 0), 0),
    };
    return { turnos, dia: { prod: soma(doDia, (r) => r.producao), meta: turnos.reduce((a, x) => a + x.plan, 0) }, semana, temDados: regs.length > 0 };
  }

  function htmlCard(m, r) {
    const lancouDia = r.turnos.some((x) => x.horas > 0);
    const pDiaEf = lancouDia ? pct(r.dia.prod, r.dia.meta) : null;
    const pSem = r.temDados ? pct(r.semana.prod, r.semana.plan) : null;
    const avanco = r.semana.plan > 0 ? Math.min(100, Math.round((r.semana.prod / r.semana.plan) * 100)) : 0;
    const linhasTurno = r.turnos.map((x) => {
      const p = x.horas ? pct(x.prod, x.plan) : null;
      return `<tr><td><span class="t-tag">${x.t}</span></td><td class="num">${x.horas ? fmt(x.prod) : '—'}</td>
        <td class="num suave">${x.plan > 0 ? fmt(x.plan) : '—'}</td><td class="num"><span class="ef ${classeEfic(p)}">${fmtPct(p)}</span></td>
        <td class="num suave">${x.horas}/${x.total}</td></tr>`;
    }).join('');
    return `<article class="card-maq ${r.temDados ? '' : 'vazio'}">
      <header><h3>${esc(m.nome)}</h3><span class="ef grande ${classeEfic(pDiaEf)}" title="Eficiência do dia">${fmtPct(pDiaEf)}</span></header>
      <table class="tab-turnos"><thead><tr><th></th><th>Prod.</th><th>Meta</th><th>Efic.</th><th>Horas</th></tr></thead>
        <tbody>${linhasTurno}</tbody>
        <tfoot><tr><td>Dia</td><td class="num">${fmt(r.dia.prod)}</td><td class="num suave">${fmt(r.dia.meta)}</td><td class="num"><span class="ef ${classeEfic(pDiaEf)}">${fmtPct(pDiaEf)}</span></td><td></td></tr></tfoot>
      </table>
      <div class="semana">
        <div class="semana-topo"><span>Entrega na semana</span><strong>${fmt(r.semana.prod)}</strong></div>
        <div class="barra" title="${avanco}% da meta planejada da semana"><i style="width:${avanco}%"></i></div>
        <div class="semana-info"><span>${r.semana.plan > 0 ? `meta até agora ${fmt(r.semana.plan)}` : 'Sem meta até agora'}</span><span class="ef ${classeEfic(pSem)}">${fmtPct(pSem)}</span></div>
      </div>
    </article>`;
  }

  function gruposDeLinha(termo) {
    const maqs = dados.maquinas.filter((m) => m.ativa !== false || regsSemana.some((r) => r.maquinaId === m.id))
      .filter((m) => !termo || semAcento(m.nome).replace(/\s+/g, '').includes(termo))
      .sort((a, b) => (POSICAO_MAQ[codigoMaquina(a.nome)] ?? 999) - (POSICAO_MAQ[codigoMaquina(b.nome)] ?? 999)
        || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
    const grupos = new Map();
    maqs.forEach((m) => { const l = linhaDe(m); if (!grupos.has(l)) grupos.set(l, []); grupos.get(l).push(m); });
    const ordem = (l) => (l === 'Sem linha' ? 999 : ORDEM_LINHAS.includes(l) ? ORDEM_LINHAS.indexOf(l) : 100);
    return [...grupos.keys()].sort((a, b) => ordem(a) - ordem(b) || a.localeCompare(b, 'pt-BR')).map((l) => ({ linha: l, maquinas: grupos.get(l) }));
  }
  const tituloLinha = (l) => (l === 'Sem linha' ? 'Sem linha definida' : 'Linhas ' + l);

  function desenharCards(dia, seg) {
    const termo = semAcento(pFiltro.value.trim()).replace(/\s+/g, '');
    const maqs = dados.maquinas.filter((m) => m.ativa !== false || regsSemana.some((r) => r.maquinaId === m.id))
      .filter((m) => !termo || semAcento(m.nome).replace(/\s+/g, '').includes(termo))
      .sort((a, b) => (POSICAO_MAQ[codigoMaquina(a.nome)] ?? 999) - (POSICAO_MAQ[codigoMaquina(b.nome)] ?? 999)
        || a.nome.localeCompare(b.nome, 'pt-BR', { numeric: true }));
    const grupos = new Map();
    maqs.forEach((m) => { const l = linhaDe(m); if (!grupos.has(l)) grupos.set(l, []); grupos.get(l).push(m); });
    const ordem = (l) => (l === 'Sem linha' ? 999 : ORDEM_LINHAS.includes(l) ? ORDEM_LINHAS.indexOf(l) : 100);
    const nomes = [...grupos.keys()].sort((a, b) => ordem(a) - ordem(b) || a.localeCompare(b, 'pt-BR'));
    $('#cards-producao').innerHTML = nomes.length ? nomes.map((l) => {
      const ms = grupos.get(l);
      const res = ms.map((m) => resumoMaquina(m, dia, seg));
      const tp = res.reduce((a, r) => a + r.dia.prod, 0), tm = res.reduce((a, r) => a + r.dia.meta, 0);
      return `<section class="grupo-linha"><div class="grupo-cab"><h2>${l === 'Sem linha' ? 'Sem linha definida' : 'Linhas ' + esc(l)}</h2>
        <span>${ms.length} ${ms.length === 1 ? 'máquina' : 'máquinas'} · dia ${fmt(tp)} de ${fmt(tm)} · <span class="ef ${classeEfic(pct(tp, tm))}">${fmtPct(pct(tp, tm))}</span></span></div>
        <div class="grade-cards">${ms.map((m, i) => htmlCard(m, res[i])).join('')}</div></section>`;
    }).join('') : `<div class="card vazio-taxa">${termo ? 'Nenhuma máquina com esse nome.' : 'Nenhuma máquina cadastrada.'}</div>`;
  }

  /* ---------- Modo TV: 8 cards por página, passando sozinho a cada 20 s ---------- */
  const TV_POR_PAGINA = 8, TV_SEGUNDOS = 20;
  const tv = { ativo: false, pagina: 0, pausado: false, timer: null, relogio: null, atualizar: null };

  function paginasTV() {
    const pags = [];
    gruposDeLinha('').forEach((g) => {
      const total = Math.ceil(g.maquinas.length / TV_POR_PAGINA);
      for (let i = 0; i < total; i++) pags.push({ linha: g.linha, todas: g.maquinas, maquinas: g.maquinas.slice(i * TV_POR_PAGINA, (i + 1) * TV_POR_PAGINA), parte: i + 1, partes: total });
    });
    return pags;
  }

  function desenharTV() {
    const pags = paginasTV();
    const dia = pDia.value, seg = inicioSemana(dia);
    if (!pags.length) { $('#tv-titulo').textContent = 'Nenhuma máquina cadastrada'; $('#tv-grade').innerHTML = ''; return; }
    tv.pagina = ((tv.pagina % pags.length) + pags.length) % pags.length;
    const p = pags[tv.pagina];
    const res = p.maquinas.map((m) => resumoMaquina(m, dia, seg));
    const resLinha = p.todas.map((m) => resumoMaquina(m, dia, seg));
    const tp = resLinha.reduce((a, r) => a + r.dia.prod, 0), tm = resLinha.reduce((a, r) => a + r.dia.meta, 0);
    $('#tv-titulo').textContent = tituloLinha(p.linha) + (p.partes > 1 ? ` (${p.parte}/${p.partes})` : '');
    $('#tv-resumo').innerHTML = `${formatarDia(dia)} · dia ${fmt(tp)} de ${fmt(tm)} <span class="ef ${classeEfic(pct(tp, tm))}">${fmtPct(pct(tp, tm))}</span>`;
    $('#tv-pag').innerHTML = pags.map((_, i) => `<i class="${i === tv.pagina ? 'ativa' : ''}"></i>`).join('');
    const grade = $('#tv-grade');
    grade.innerHTML = p.maquinas.map((m, i) => htmlCard(m, res[i])).join('');
    grade.classList.toggle('entrando', false); void grade.offsetWidth; grade.classList.toggle('entrando', true);
  }

  function reiniciarCicloTV() {
    clearTimeout(tv.timer);
    const barra = $('#tv-barra');
    barra.style.transition = 'none'; barra.style.width = '0';
    if (tv.pausado || !tv.ativo) return;
    void barra.offsetWidth;
    barra.style.transition = `width ${TV_SEGUNDOS}s linear`; barra.style.width = '100%';
    tv.timer = setTimeout(() => irPaginaTV(1), TV_SEGUNDOS * 1000);
  }

  function irPaginaTV(passo) {
    const total = paginasTV().length || 1;
    const antes = tv.pagina;
    tv.pagina = (tv.pagina + passo + total) % total;
    desenharTV();
    reiniciarCicloTV();
    // ao voltar para a primeira página, busca os números novos no servidor
    if (passo > 0 && tv.pagina < antes) renderProducoes(true, true);
  }

  function relogioTV() {
    $('#tv-relogio').textContent = new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' });
  }

  function ligarTV(telaCheia) {
    tv.ativo = true;
    document.body.classList.add('modo-tv');
    $$('.prod-normal').forEach((el) => { el.hidden = true; });
    $('#tv').hidden = false;
    if (telaCheia && document.documentElement.requestFullscreen && !document.fullscreenElement) {
      document.documentElement.requestFullscreen().catch(() => {});
    }
    relogioTV();
    clearInterval(tv.relogio); tv.relogio = setInterval(relogioTV, 10000);
    // números atualizados a cada minuto, sem recarregar a página
    clearInterval(tv.atualizar); tv.atualizar = setInterval(() => renderProducoes(true, true), 60000);
    desenharTV();
    reiniciarCicloTV();
  }

  function desligarTV() {
    if (!tv.ativo) return;
    tv.ativo = false;
    clearTimeout(tv.timer); clearInterval(tv.relogio); clearInterval(tv.atualizar);
    document.body.classList.toggle('modo-tv', false);
    $$('.prod-normal').forEach((el) => { el.hidden = false; });
    $('#tv').hidden = true;
    if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  }

  let querTV = true; // ao abrir pelo menu, a aba já entra no modo TV
  $('#btn-modo-tv').addEventListener('click', () => { querTV = true; ligarTV(true); });
  $('#tv-sair').addEventListener('click', () => { querTV = false; desligarTV(); });
  $('#tv-ant').addEventListener('click', () => irPaginaTV(-1));
  $('#tv-prox').addEventListener('click', () => irPaginaTV(1));
  $('#tv-pausa').addEventListener('click', (e) => {
    tv.pausado = !tv.pausado;
    e.currentTarget.textContent = tv.pausado ? '▶' : '❚❚';
    e.currentTarget.title = tv.pausado ? 'Continuar' : 'Pausar';
    reiniciarCicloTV();
  });
  let toqueX = null;
  $('#tv').addEventListener('touchstart', (e) => { toqueX = e.touches[0].clientX; }, { passive: true });
  $('#tv').addEventListener('touchend', (e) => {
    if (toqueX === null) return;
    const dx = e.changedTouches[0].clientX - toqueX; toqueX = null;
    if (Math.abs(dx) > 60) irPaginaTV(dx < 0 ? 1 : -1);
  });
  addEventListener('keydown', (e) => {
    if (!tv.ativo) return;
    if (e.key === 'ArrowRight') irPaginaTV(1);
    if (e.key === 'ArrowLeft') irPaginaTV(-1);
  });
  // clicar em "Produções por máquina" no menu abre já em tela cheia (o navegador só permite depois de um clique)
  $('.nav a[data-route="producoes"]').addEventListener('click', () => {
    querTV = true;
    if (document.documentElement.requestFullscreen && !document.fullscreenElement) document.documentElement.requestFullscreen().catch(() => {});
  });

  pDia.addEventListener('change', () => { diaEscolhido = !!pDia.value; renderProducoes(); });
  pFiltro.addEventListener('input', () => desenharCards(pDia.value, inicioSemana(pDia.value)));
  $('#btn-atualizar-prod').addEventListener('click', () => renderProducoes(true));

  /* ---------------- Login e início ---------------- */
  function mostrarLogin(aviso) {
    logado = false;
    $$('.view').forEach((v) => { v.hidden = true; });
    $('#view-login').hidden = false;
    $('#nav').hidden = true; $('#usuario').hidden = true;
    $('#login-msg').textContent = aviso || ''; $('#login-msg').className = 'msg' + (aviso ? ' erro' : '');
  }

  function aplicarPapel() {
    $$('.so-admin').forEach((el) => { el.hidden = !podeVer(el.dataset.route); });
    $('#nav').hidden = false;
    if (REMOTO) {
      $('#usuario').hidden = false;
      $('#usuario-nome').textContent = `${perfil.nome || ''} · ${ehAdmin() ? 'admin' : perfil.papel === 'painel' ? 'painel' : 'operador'}`;
    }
  }

  async function entrar() {
    $('#login-msg').textContent = 'Carregando dados…'; $('#login-msg').className = 'msg';
    try { await nuvem.carregar(); } catch (e) { mostrarLogin('Não consegui carregar os dados: ' + e.message); return; }
    if (!['admin', 'operador', 'painel'].includes(perfil.papel)) {
      await sb.auth.signOut();
      mostrarLogin('Esta conta ainda não tem acesso liberado. Fale com o administrador.');
      return;
    }
    logado = true; quadroIniciado = false; contextoAtual = '';
    aplicarPapel();
    navegar();
  }

  $('#form-login').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#form-login button');
    btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: $('#login-email').value.trim(), password: $('#login-senha').value });
    btn.disabled = false;
    if (error) { mostrarLogin(/invalid/i.test(error.message) ? 'E-mail ou senha incorretos.' : 'Não consegui entrar: ' + error.message); return; }
    $('#login-senha').value = '';
    await entrar();
  });
  // entrada operacional: conta fixa da produção no Supabase (perfil painel).
  // O site pede só a senha; quem confere é o servidor do Supabase.
  const EMAIL_PRODUCAO = CFG.emailProducao || 'producao@viveo.com.br';
  $('#form-operacional').addEventListener('submit', async (e) => {
    e.preventDefault();
    const btn = $('#form-operacional button');
    btn.disabled = true;
    const { error } = await sb.auth.signInWithPassword({ email: EMAIL_PRODUCAO, password: $('#senha-operacional').value });
    btn.disabled = false;
    $('#senha-operacional').value = '';
    if (error) { mostrarLogin(/invalid/i.test(error.message) ? 'Senha da produção incorreta.' : 'Não consegui entrar: ' + error.message); return; }
    await entrar();
  });
  $('#btn-sair').addEventListener('click', async () => { await sb.auth.signOut(); location.hash = '#quadro'; location.reload(); });

  async function iniciar() {
    window.addEventListener('hashchange', navegar);
    if (!REMOTO) { iniciarDados(); aplicarPapel(); navegar(); return; }
    if (!sb) { mostrarLogin('O leitor do Supabase não carregou (js/vendor/supabase.js).'); return; }
    // sessão encerrada no servidor (ex.: acesso antigo cortado): volta para o login sem perder rascunhos
    sb.auth.onAuthStateChange((evento) => { if (evento === 'SIGNED_OUT' && logado) mostrarLogin('Sessão encerrada. Entre de novo.'); });
    const { data } = await sb.auth.getSession();
    if (!data.session) { mostrarLogin(); return; }
    // a entrada sem senha (anônima) acabou: pede a senha da produção.
    // O que foi digitado e não enviado continua guardado no tablet.
    if (data.session.user && data.session.user.is_anonymous) {
      await sb.auth.signOut();
      mostrarLogin('A entrada operacional agora pede a senha da produção.');
      return;
    }
    await entrar();
  }
  iniciar();
})();
