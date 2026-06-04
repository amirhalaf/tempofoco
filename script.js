/* =============================================================================
   Gerador Inteligente de Cronograma de Estudos
   script.js — lógica completa em JavaScript puro (sem dependências externas)
   =============================================================================
   Organização:
     1. Constantes e tabelas de referência
     2. Estado global (S) e controle de IDs
     3. Persistência (localStorage)
     4. Utilitários de tempo e texto
     5. Inicialização
     6. Navegação do wizard (etapas)
     7. Gestão de tarefas
     8. Gestão da rotina semanal
     9. Perfil de energia
    10. Algoritmo de geração do cronograma
    11. Renderização do cronograma
    12. Controle de sessões (concluir / perder / reagendar)
    13. Análise de desempenho (feedback)
    14. Utilitários de UI (toast, modal, collapse)
   ============================================================================= */


// =============================================================================
// 1. CONSTANTES E TABELAS DE REFERÊNCIA
// =============================================================================

/** Chaves internas dos dias da semana (índice 0 = domingo, igual a Date.getDay()) */
const DAYS_KEY = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sab'];

/** Rótulos exibidos na interface */
const DAYS_LBL = ['Dom', 'Seg', 'Ter', 'Qua', 'Qui', 'Sex', 'Sáb'];

/** Nomes dos meses em português */
const MONTHS = [
  'Janeiro','Fevereiro','Março','Abril','Maio','Junho',
  'Julho','Agosto','Setembro','Outubro','Novembro','Dezembro'
];

/** Ícones por categoria de compromisso na rotina */
const CAT_ICONS = {
  trabalho:  '💼',
  faculdade: '🎓',
  academia:  '🏃',
  refeicao:  '🍽️',
  lazer:     '🎮',
  sono:      '😴',
  outro:     '📌',
};

/**
 * Configuração de cada etapa de estudo:
 *   icon    — emoji exibido nos badges
 *   label   — nome em português
 *   w       — peso padrão na distribuição de Pomodoros (soma = 1)
 *   diff    — dificuldade cognitiva típica da etapa
 */
const STAGE_CFG = {
  pesquisa: { icon: '🔍', label: 'Pesquisa', w: 0.20, diff: 'alta'  },
  leitura:  { icon: '📖', label: 'Leitura',  w: 0.35, diff: 'media' },
  escrita:  { icon: '✍️',  label: 'Escrita',  w: 0.30, diff: 'alta'  },
  revisao:  { icon: '🔄', label: 'Revisão',  w: 0.15, diff: 'baixa' },
};

/** Paleta de cores para diferenciar tarefas visualmente */
const TASK_COLORS = [
  '#6c63ff','#4facfe','#43e97b','#fa709a','#f093fb',
  '#a18cd1','#84fab0','#8fd3f4','#f6d365','#d4fc79',
  '#f5576c','#fee140','#30cfd0','#fbc2eb','#4776e6',
];

/**
 * Preferências de alocação de sessões por nível de energia do usuário.
 * O algoritmo prioriza etapas e dificuldades compatíveis com o momento.
 *
 * Alta energia   → pesquisa e escrita (exigem foco e criatividade)
 * Média energia  → leitura e exercícios práticos
 * Baixa energia  → revisão e fixação (tarefa mais passiva)
 */
const ENERGY_PREF = {
  alta:  { stages: ['pesquisa','escrita','leitura','revisao'],  diffs: ['alta','media','baixa'] },
  media: { stages: ['leitura','escrita','pesquisa','revisao'],  diffs: ['media','alta','baixa'] },
  baixa: { stages: ['revisao','leitura','pesquisa','escrita'],  diffs: ['baixa','media','alta'] },
};

/** Pesos de prioridade usados no cálculo de urgência */
const PRIO_WEIGHT = { alta: 3, media: 2, baixa: 1 };

/**
 * TIMER — estado global do timer Pomodoro.
 * Apenas um timer pode estar ativo por vez.
 */
const TIMER = {
  sessionId: null,  // ID da sessão em execução (null = nenhuma)
  remaining:  0,    // segundos restantes
  totalSecs:  0,    // duração total em segundos
  interval:   null, // handle do setInterval
};


// =============================================================================
// 2. ESTADO GLOBAL E CONTROLE DE IDs
// =============================================================================

/**
 * S — objeto de estado único da aplicação.
 * Tudo que precisa ser persistido ou compartilhado entre funções fica aqui.
 */
const S = {
  /** Lista de tarefas cadastradas pelo usuário */
  tasks: [],

  /** Compromissos da rotina semanal (bloqueiam horários no calendário) */
  routine: [],

  /**
   * Perfil de energia: faixas horárias com nível de foco do usuário.
   * Pré-populado com valores típicos; o usuário pode editar livremente.
   */
  energy: [
    { id: 'e1', start: '05:00', end: '08:00', level: 'media' },
    { id: 'e2', start: '08:00', end: '12:00', level: 'alta'  },
    { id: 'e3', start: '12:00', end: '14:00', level: 'baixa' },
    { id: 'e4', start: '14:00', end: '17:00', level: 'media' },
    { id: 'e5', start: '17:00', end: '20:00', level: 'alta'  },
    { id: 'e6', start: '20:00', end: '22:00', level: 'media' },
    { id: 'e7', start: '22:00', end: '24:00', level: 'baixa' },
  ],

  /** Configurações gerais */
  cfg: {
    start:       '',  // data de início dos estudos (YYYY-MM-DD)
    exam:        '',  // data da prova / prazo final (YYYY-MM-DD)
    sessionMins: 25,  // duração fixa de cada sessão de foco (minutos)
    breakMins:   5,   // pausa entre sessões (minutos)
  },

  /** Cronograma gerado: array de dias com suas sessões */
  schedule: [],

  /**
   * Registro de conclusões: mapa { sessionId → 'done' | 'missed' }
   * Ausência da chave significa "pendente".
   */
  completions: {},

  /** Notas e avaliações registradas pelo usuário */
  grades: [],

  /** Indica se um cronograma já foi gerado nesta sessão */
  schedGenerated: false,

  /** Etapa atual do wizard (1–4), usada para restaurar estado após reload */
  currentStep: 1,
};

/** Contador global de IDs únicos (incrementado a cada chamada de uid()) */
let _uid = 1;

/** Gera um ID único como string numérica */
const uid = () => String(_uid++);


// =============================================================================
// 3. PERSISTÊNCIA (localStorage)
// =============================================================================

/** Serializa todo o estado em localStorage */
function save() {
  try {
    localStorage.setItem('sched_v2', JSON.stringify(S));
  } catch (e) {
    // quota excedida ou modo privado — ignora silenciosamente
  }
}

/**
 * Carrega o estado salvo de localStorage e mescla em S.
 * Se não houver dados salvos, mantém os valores padrão de S.
 */
function load() {
  try {
    const raw = localStorage.getItem('sched_v2');
    if (!raw) return;
    const parsed = JSON.parse(raw);
    Object.assign(S, parsed);
    // Garante que o contador de IDs não colida com IDs restaurados
    _uid = Math.max(_uid, ...collectAllIds(S)) + 1;
  } catch (e) {
    // dado corrompido — usa estado padrão
  }
}

/**
 * Extrai todos os valores numéricos de IDs do estado restaurado
 * para evitar colisão com novos IDs gerados.
 */
function collectAllIds(state) {
  const nums = [0];
  const push = (id) => { const n = parseInt(id); if (!isNaN(n)) nums.push(n); };
  (state.tasks   || []).forEach(t => push(t.id));
  (state.routine || []).forEach(r => push(r.id));
  (state.energy  || []).forEach(e => push(e.id));
  (state.schedule|| []).forEach(d => (d.sessions || []).forEach(s => push(s.id)));
  (state.grades  || []).forEach(g => push(g.id));
  return nums;
}


// =============================================================================
// 4. UTILITÁRIOS DE TEMPO E TEXTO
// =============================================================================

/**
 * Converte "HH:MM" → número total de minutos desde 00:00.
 * Exemplo: "14:30" → 870
 */
const t2m = (t) => {
  const [h, m] = t.split(':').map(Number);
  return h * 60 + m;
};

/**
 * Converte minutos desde 00:00 → string "HH:MM".
 * Exemplo: 870 → "14:30"
 */
const m2t = (m) => {
  const h  = Math.floor(m / 60) % 24;
  const mn = m % 60;
  return `${String(h).padStart(2, '0')}:${String(mn).padStart(2, '0')}`;
};

/**
 * Soma `mins` minutos a um horário no formato "HH:MM".
 * Exemplo: addM("13:45", 30) → "14:15"
 */
const addM = (t, mins) => m2t(t2m(t) + mins);

/**
 * Formata uma duração em minutos para exibição legível.
 * Exemplos: 45 → "45min" | 90 → "1h 30min" | 120 → "2h"
 */
function fmtTime(mins) {
  if (mins < 60) return `${mins}min`;
  const h = Math.floor(mins / 60);
  const m = mins % 60;
  return m > 0 ? `${h}h ${m}min` : `${h}h`;
}

/**
 * Formata um objeto Date no formato YYYY-MM-DD necessário para <input type="date">.
 */
function fmtD(date) {
  return date.toISOString().slice(0, 10);
}

/**
 * Escapa caracteres especiais HTML para evitar XSS em innerHTML.
 * Deve ser usado sempre que inserir dados do usuário em HTML.
 */
function esc(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}


// =============================================================================
// 5. INICIALIZAÇÃO
// =============================================================================

/**
 * Ponto de entrada da aplicação.
 * Executado uma única vez quando o DOM está pronto.
 */
(function init() {
  load();

  // Define datas padrão se ainda não foram configuradas
  const today = new Date();
  const defaultExam = new Date(today);
  defaultExam.setDate(defaultExam.getDate() + 14);

  if (!S.cfg.start) S.cfg.start = fmtD(today);
  if (!S.cfg.exam)  S.cfg.exam  = fmtD(defaultExam);

  // Insere tarefa de exemplo se a lista estiver vazia
  if (S.tasks.length === 0) {
    addTask('Matemática', 'alta', 'alta', 4, 'pesquisa,leitura,escrita,revisao');
  }

  // Restaura a visualização correta
  if (S.schedGenerated && S.schedule.length > 0) {
    showSchedule();
  } else {
    showWizard(S.currentStep || 1);
  }
})();


// =============================================================================
// 6. NAVEGAÇÃO DO WIZARD (ETAPAS)
// =============================================================================

/**
 * Avança ou retrocede para a etapa `n` (1–4).
 * Antes de sair da etapa 1, valida se há tarefas; sincroniza os dados do DOM.
 */
function goStep(n) {
  // Validação ao sair da etapa de tarefas
  if (n === 2 && S.tasks.filter(t => t.name.trim()).length === 0) {
    showToast('Adicione pelo menos uma tarefa antes de continuar.', 'err');
    return;
  }

  // Sincroniza campos editáveis do DOM para o estado antes de navegar
  if (n > 1) syncTasksFromDOM();

  S.currentStep = n;

  // Exibe apenas o painel da etapa atual
  for (let i = 1; i <= 4; i++) {
    document.getElementById(`panel-${i}`).classList.toggle('hidden', i !== n);
  }

  updateStepIndicator(n);

  // Ações específicas ao entrar em certas etapas
  if (n === 3) {
    renderEnergyTimeline();
  }
  if (n === 4) {
    document.getElementById('cfg-start').value = S.cfg.start;
    document.getElementById('cfg-exam').value  = S.cfg.exam;
    document.getElementById('ses-dur').value   = S.cfg.sessionMins || 25;
    document.getElementById('ses-break').value = S.cfg.breakMins   || 5;
    updateSesDur();
  }

  save();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/** Exibe o wizard a partir da etapa `n` (oculta a tela de cronograma) */
function showWizard(n) {
  document.getElementById('wizard').classList.remove('hidden');
  document.getElementById('sched-view').style.display  = 'none';
  document.getElementById('grades-view').style.display = 'none';
  goStep(n || 1);
}

/**
 * Atualiza os marcadores visuais de progresso no topo da página.
 * Etapas anteriores ficam "done", a atual fica "active", as seguintes permanecem neutras.
 */
function updateStepIndicator(currentN) {
  for (let i = 1; i <= 5; i++) {
    const el   = document.getElementById(`stp${i}`);
    const snum = el.querySelector('.snum');

    if (i < currentN) {
      el.className    = 'step done';
      snum.textContent = '✓';
    } else if (i === currentN) {
      el.className    = 'step active';
      snum.textContent = String(i);
    } else {
      el.className    = 'step';
      snum.textContent = String(i);
    }
  }
}


// =============================================================================
// 7. GESTÃO DE TAREFAS (Etapa 1)
// =============================================================================

/**
 * Adiciona uma nova tarefa ao estado e re-renderiza a lista.
 *
 * @param {string} name       - Nome da tarefa (pode ser vazio para o usuário preencher)
 * @param {string} priority   - 'alta' | 'media' | 'baixa'
 * @param {string} difficulty - 'alta' | 'media' | 'baixa'
 * @param {number} hours      - Horas estimadas de estudo
 * @param {string} stages     - Etapas separadas por vírgula (ex: 'leitura,revisao')
 */
function addTask(
  name       = '',
  priority   = 'media',
  difficulty = 'media',
  hours      = 2,
  stages     = 'leitura,revisao'
) {
  const id       = uid();
  const color    = TASK_COLORS[S.tasks.length % TASK_COLORS.length];
  const stageArr = typeof stages === 'string' ? stages.split(',') : stages;

  S.tasks.push({
    id,
    name,
    priority,
    difficulty,
    hours,
    stages:    stageArr,
    color,
    deadline:  S.cfg.exam || '',
    taskStart: S.cfg.start || '', // data a partir da qual a tarefa pode ser agendada
  });

  renderTasks();
  save();
}

/** Remove a tarefa pelo ID e re-renderiza */
function removeTask(id) {
  S.tasks = S.tasks.filter(t => t.id !== id);
  renderTasks();
  save();
}

/**
 * Lê os valores atuais dos campos do DOM e os salva em S.tasks.
 * Chamado antes de qualquer navegação de etapa ou geração de cronograma.
 */
function syncTasksFromDOM() {
  document.querySelectorAll('.task-row').forEach(row => {
    const id = row.dataset.id;
    const task = S.tasks.find(t => t.id === id);
    if (!task) return;

    task.name       = row.querySelector('.task-name-in').value.trim();
    task.priority   = row.querySelector('.sel-priority').value;
    task.difficulty = row.querySelector('.sel-diff').value;
    task.hours      = parseFloat(row.querySelector('.inp-hours').value) || 1;
    task.deadline   = row.querySelector('.inp-deadline').value || S.cfg.exam;
    task.taskStart  = row.querySelector('.inp-taskstart').value || S.cfg.start;

    // Coleta as etapas marcadas como "on"
    task.stages = [];
    row.querySelectorAll('.stage-tag.on').forEach(tag => task.stages.push(tag.dataset.stage));

    // Garante pelo menos uma etapa
    if (task.stages.length === 0) task.stages = ['leitura', 'revisao'];
  });

  save();
}

/** Renderiza a lista completa de tarefas no DOM */
function renderTasks() {
  const list = document.getElementById('task-list');
  list.innerHTML = '';

  if (S.tasks.length === 0) {
    list.innerHTML = '<p style="color:var(--muted);font-size:.85rem;padding:6px 0">Nenhuma tarefa adicionada.</p>';
    return;
  }

  S.tasks.forEach(task => {
    const div = document.createElement('div');
    div.className   = 'task-row';
    div.dataset.id  = task.id;

    // Gera os botões de etapa (pesquisa / leitura / escrita / revisão)
    const stageTags = Object.keys(STAGE_CFG).map(stageKey => {
      const cfg = STAGE_CFG[stageKey];
      const isOn = task.stages.includes(stageKey);
      return `<span class="stage-tag ${isOn ? 'on' : 'off'}" data-stage="${stageKey}" onclick="toggleStage(this)">
                ${cfg.icon} ${cfg.label}
              </span>`;
    }).join('');

    div.innerHTML = `
      <button class="del-btn" onclick="removeTask('${task.id}')">✕</button>

      <div class="task-row-head">
        <div class="task-color-dot" style="background:${task.color}"></div>
        <input class="task-name-in" type="text"
               value="${esc(task.name)}"
               placeholder="Nome da tarefa"
               maxlength="60" />
      </div>

      <div class="task-row-body">
        <div class="field">
          <label class="lbl">Prioridade</label>
          <select class="sel-priority">
            <option value="alta"  ${task.priority === 'alta'  ? 'selected' : ''}>🔴 Alta</option>
            <option value="media" ${task.priority === 'media' ? 'selected' : ''}>🟡 Média</option>
            <option value="baixa" ${task.priority === 'baixa' ? 'selected' : ''}>🟢 Baixa</option>
          </select>
        </div>
        <div class="field">
          <label class="lbl">Dificuldade</label>
          <select class="sel-diff">
            <option value="alta"  ${task.difficulty === 'alta'  ? 'selected' : ''}>🔥 Alta</option>
            <option value="media" ${task.difficulty === 'media' ? 'selected' : ''}>⚡ Média</option>
            <option value="baixa" ${task.difficulty === 'baixa' ? 'selected' : ''}>✅ Baixa</option>
          </select>
        </div>
        <div class="field">
          <label class="lbl">Horas estimadas</label>
          <input type="number" class="inp-hours"
                 min="0.5" max="200" step="0.5"
                 value="${task.hours}" />
        </div>
        <div class="field">
          <label class="lbl">Início dos estudos</label>
          <input type="date" class="inp-taskstart"
                 value="${task.taskStart || S.cfg.start || ''}" />
        </div>
        <div class="field">
          <label class="lbl">Prazo específico</label>
          <input type="date" class="inp-deadline"
                 value="${task.deadline || S.cfg.exam || ''}" />
        </div>
      </div>

      <div style="margin-top:10px">
        <label class="lbl" style="margin-bottom:6px">Etapas de estudo</label>
        <div class="stage-checks">${stageTags}</div>
      </div>`;

    list.appendChild(div);
  });
}

/** Alterna uma etapa de estudo entre ativa (on) e inativa (off) */
function toggleStage(el) {
  el.classList.toggle('on');
  el.classList.toggle('off');
}


// =============================================================================
// 8. GESTÃO DA ROTINA SEMANAL (Etapa 2)
// =============================================================================

/** Abre o formulário de adição de compromisso com campos resetados */
function openRoutineForm() {
  const form = document.getElementById('routine-form');
  form.classList.add('open');
  form._editId = null;

  document.getElementById('rf-name').value  = '';
  document.getElementById('rf-start').value = '09:00';
  document.getElementById('rf-end').value   = '18:00';
  document.getElementById('rf-cat').value   = 'trabalho';

  document.querySelectorAll('.day-check-btn').forEach(btn => btn.classList.remove('sel'));
}

/** Fecha o formulário de compromisso sem salvar */
function cancelRoutineForm() {
  document.getElementById('routine-form').classList.remove('open');
}

/**
 * Alterna a seleção de um dia no formulário de rotina.
 * O botão "Todos" seleciona/deseleciona todos os dias de uma vez.
 */
function toggleRfDay(btn) {
  if (btn.dataset.d === 'todos') {
    const allSelected = btn.classList.contains('sel');
    document.querySelectorAll('.day-check-btn').forEach(b => {
      b.classList.toggle('sel', !allSelected);
    });
    return;
  }
  btn.classList.toggle('sel');
}

/** Valida e salva um compromisso de rotina no estado */
function saveRoutineBlock() {
  const name  = document.getElementById('rf-name').value.trim();
  const start = document.getElementById('rf-start').value;
  const end   = document.getElementById('rf-end').value;
  const cat   = document.getElementById('rf-cat').value;

  // Validações básicas
  if (!name || !start || !end) {
    showToast('Preencha todos os campos do compromisso.', 'err');
    return;
  }
  if (t2m(start) >= t2m(end)) {
    showToast('O horário de início deve ser antes do horário de fim.', 'err');
    return;
  }

  // Coleta dias marcados (exceto o botão "Todos")
  const days = [];
  document.querySelectorAll('.day-check-btn.sel').forEach(btn => {
    if (btn.dataset.d !== 'todos') days.push(btn.dataset.d);
  });

  // Se nenhum dia foi marcado, aplica a todos
  if (days.length === 0) DAYS_KEY.forEach(d => days.push(d));

  const form = document.getElementById('routine-form');

  if (form._editId) {
    // Modo edição: atualiza o bloco existente
    const block = S.routine.find(r => r.id === form._editId);
    if (block) Object.assign(block, { name, cat, start, end, days });
  } else {
    // Modo criação: adiciona novo bloco
    S.routine.push({ id: uid(), name, cat, start, end, days });
  }

  cancelRoutineForm();
  renderRoutine();
  save();
}

/** Remove um bloco de rotina pelo ID */
function removeRoutine(id) {
  S.routine = S.routine.filter(r => r.id !== id);
  renderRoutine();
  save();
}

/**
 * Abre o formulário de rotina pré-preenchido com os dados do bloco indicado.
 * O formulário opera em modo edição: ao salvar, atualiza o bloco existente.
 */
function editRoutineBlock(id) {
  const block = S.routine.find(r => r.id === id);
  if (!block) return;

  const form = document.getElementById('routine-form');
  form.classList.add('open');
  form._editId = id;

  document.getElementById('rf-name').value  = block.name;
  document.getElementById('rf-start').value = block.start;
  document.getElementById('rf-end').value   = block.end;
  document.getElementById('rf-cat').value   = block.cat;

  // Marca os dias correspondentes ao bloco
  document.querySelectorAll('.day-check-btn').forEach(btn => {
    if (btn.dataset.d === 'todos') {
      btn.classList.toggle('sel', DAYS_KEY.every(d => block.days.includes(d)));
    } else {
      btn.classList.toggle('sel', block.days.includes(btn.dataset.d));
    }
  });

  document.getElementById('routine-form').scrollIntoView({ behavior: 'smooth', block: 'nearest' });
}

/** Renderiza a lista de compromissos cadastrados */
function renderRoutine() {
  const list = document.getElementById('routine-list');
  list.innerHTML = '';

  if (S.routine.length === 0) {
    list.innerHTML = `<p style="color:var(--muted);font-size:.85rem;padding:6px 0">
      Nenhum compromisso cadastrado — todos os horários do dia estão disponíveis para estudos.
    </p>`;
    return;
  }

  S.routine.forEach(block => {
    const allDays  = DAYS_KEY.every(d => block.days.includes(d));
    const daysText = allDays
      ? 'Todos os dias'
      : block.days.map(d => DAYS_LBL[DAYS_KEY.indexOf(d)]).join(', ');

    const div = document.createElement('div');
    div.className = 'routine-row';
    div.innerHTML = `
      <div class="routine-icon">${CAT_ICONS[block.cat] || '📌'}</div>
      <div class="routine-info">
        <div class="routine-name">${esc(block.name)}</div>
        <div class="routine-meta">${block.start} – ${block.end} &nbsp;|&nbsp; ${daysText}</div>
      </div>
      <button class="btn btn-ghost btn-xs" onclick="editRoutineBlock('${block.id}')">✏️ Editar</button>
      <button class="btn btn-danger btn-xs" onclick="removeRoutine('${block.id}')">✕</button>`;

    list.appendChild(div);
  });
}


// =============================================================================
// 9. PERFIL DE ENERGIA (Etapa 3)
// =============================================================================

/** Adiciona uma nova faixa de energia com valores padrão */
function addEnergyRow() {
  S.energy.push({ id: uid(), start: '22:00', end: '24:00', level: 'baixa' });
  renderEnergyTimeline();
  save();
}

/** Remove uma faixa de energia (mínimo de 1 faixa obrigatória) */
function removeEnergyRow(id) {
  if (S.energy.length <= 1) {
    showToast('Mantenha pelo menos uma faixa de energia.', 'err');
    return;
  }
  S.energy = S.energy.filter(e => e.id !== id);
  renderEnergyTimeline();
  save();
}

/**
 * Lê os valores dos campos de energia do DOM e atualiza o estado.
 * Chamada sempre que o usuário edita qualquer campo de energia.
 */
function syncEnergy() {
  document.querySelectorAll('.energy-row').forEach(row => {
    const id    = row.dataset.id;
    const entry = S.energy.find(e => e.id === id);
    if (!entry) return;

    entry.start = row.querySelector('.inp-es').value || entry.start;
    entry.end   = row.querySelector('.inp-ee').value || entry.end;
    entry.level = row.querySelector('.sel-el').value;
  });
  save();
}

/**
 * Renderiza a timeline visual de energia (barra colorida) e a lista de faixas editáveis.
 * As duas partes são sempre renderizadas juntas para manter sincronismo.
 */
function renderEnergyTimeline() {
  renderEnergyRows();

  const timeline   = document.getElementById('energy-timeline');
  const TOTAL_MINS = 24 * 60;
  timeline.innerHTML = '';

  S.energy.forEach(entry => {
    const startMins = t2m(entry.start);
    // "24:00" não é válido para t2m diretamente; trata como 23:59+1
    const endMins   = entry.end === '24:00' ? 1440 : t2m(entry.end);
    const duration  = endMins - startMins;
    if (duration <= 0) return;

    const pct     = ((duration / TOTAL_MINS) * 100).toFixed(2);
    const segment = document.createElement('div');

    segment.className          = `energy-seg e-${entry.level}`;
    segment.style.width        = `${pct}%`;
    segment.style.flexShrink   = '0';
    segment.title              = `${entry.start}–${entry.end}: ${entry.level}`;

    // Exibe emoji apenas em segmentos largos o suficiente
    if (duration > 60) {
      const icons = { alta: '⚡', media: '💡', baixa: '😌' };
      segment.textContent = icons[entry.level] || '';
    }

    timeline.appendChild(segment);
  });
}

/** Renderiza as linhas editáveis do perfil de energia */
function renderEnergyRows() {
  const container = document.getElementById('energy-rows');
  container.innerHTML = '';

  S.energy.forEach(entry => {
    const div      = document.createElement('div');
    div.className  = 'energy-row';
    div.dataset.id = entry.id;

    div.innerHTML = `
      <input type="time" class="inp-es" value="${entry.start}"
             oninput="syncEnergy(); renderEnergyTimeline()" />
      <input type="time" class="inp-ee" value="${entry.end}"
             oninput="syncEnergy(); renderEnergyTimeline()" />
      <select class="sel-el" onchange="syncEnergy(); renderEnergyTimeline()">
        <option value="alta"  ${entry.level === 'alta'  ? 'selected' : ''}>⚡ Alta</option>
        <option value="media" ${entry.level === 'media' ? 'selected' : ''}>💡 Média</option>
        <option value="baixa" ${entry.level === 'baixa' ? 'selected' : ''}>😌 Baixa</option>
      </select>
      <button class="del-btn" style="position:static;width:32px;height:32px"
              onclick="removeEnergyRow('${entry.id}')">✕</button>`;

    container.appendChild(div);
  });
}


// =============================================================================
// 10. CONFIGURAÇÃO POMODORO (Etapa 4)
// =============================================================================

/** Lê os sliders e atualiza S.cfg + os labels ao lado dos controles */
function updateSesDur() {
  S.cfg.sessionMins = parseInt(document.getElementById('ses-dur').value)   || 25;
  S.cfg.breakMins   = parseInt(document.getElementById('ses-break').value) || 5;
  document.getElementById('ses-dur-lbl').textContent   = `${S.cfg.sessionMins}min`;
  document.getElementById('ses-break-lbl').textContent = `${S.cfg.breakMins}min`;
  save();
}


// =============================================================================
// 11. ALGORITMO DE GERAÇÃO DO CRONOGRAMA
// =============================================================================

/**
 * Ponto de entrada do processo de geração.
 * Valida os dados, pede confirmação se já existe um cronograma, depois chama doGenerate().
 */
function generate() {
  syncTasksFromDOM();

  S.cfg.start       = document.getElementById('cfg-start').value;
  S.cfg.exam        = document.getElementById('cfg-exam').value;
  S.cfg.sessionMins = parseInt(document.getElementById('ses-dur').value)   || 25;
  S.cfg.breakMins   = parseInt(document.getElementById('ses-break').value) || 5;

  // Validações
  if (!S.cfg.start || !S.cfg.exam) {
    showToast('Informe as datas de início e da prova.', 'err');
    return;
  }

  const startDate = new Date(S.cfg.start + 'T00:00:00');
  const examDate  = new Date(S.cfg.exam  + 'T00:00:00');

  if (examDate <= startDate) {
    showToast('A data da prova deve ser posterior à data de início.', 'err');
    return;
  }

  const validTasks = S.tasks.filter(t => t.name.trim() && t.hours > 0);
  if (validTasks.length === 0) {
    showToast('Adicione pelo menos uma tarefa com horas estimadas acima de 0.', 'err');
    return;
  }

  // Pede confirmação antes de substituir um cronograma existente
  if (S.schedGenerated) {
    document.getElementById('confirm-modal').classList.add('open');
    return;
  }

  doGenerate();
}

/** Fecha o modal de confirmação */
function closeModal() {
  document.getElementById('confirm-modal').classList.remove('open');
}

/**
 * Executa a geração do cronograma e exibe o resultado.
 *
 * Fluxo do algoritmo:
 *  1. Calcula a urgência de cada tarefa e ordena da mais urgente para a menos
 *  2. Expande cada tarefa em unidades de sessão respeitando a ordem das etapas
 *  3. Pré-calcula os slots livres de todos os dias do período
 *  4. Calcula quantas sessões devem ser alocadas por dia (distribuição uniforme)
 *  5. Aloca sessões dia a dia respeitando o limite diário e os slots livres
 *  6. O nível de energia no horário do slot define qual unidade tem prioridade
 */
function doGenerate() {
  closeModal();
  syncTasksFromDOM();

  // Re-lê datas (pode vir de restauração do localStorage)
  S.cfg.start = document.getElementById('cfg-start').value || S.cfg.start;
  S.cfg.exam  = document.getElementById('cfg-exam').value  || S.cfg.exam;

  const startDate    = new Date(S.cfg.start + 'T00:00:00');
  const examDate     = new Date(S.cfg.exam  + 'T00:00:00');
  const sessionMins  = S.cfg.sessionMins || 25;
  const breakMins    = S.cfg.breakMins   || 5;

  // Horário atual — usado para não agendar no passado quando o início é hoje
  const now          = new Date();
  const todayDateStr = `${now.getFullYear()}-${String(now.getMonth()+1).padStart(2,'0')}-${String(now.getDate()).padStart(2,'0')}`;
  const nowMinutes   = now.getHours() * 60 + now.getMinutes();

  // ── PASSO 1: Calcular urgência e ordenar tarefas ──────────────────────────
  const tasks = S.tasks.filter(t => t.name.trim() && t.hours > 0);
  const examTimestamp = examDate.getTime();

  tasks.forEach(task => {
    const deadlineTs = task.deadline
      ? new Date(task.deadline + 'T00:00:00').getTime()
      : examTimestamp;
    const daysLeft   = Math.max(1, Math.round((deadlineTs - Date.now()) / 86400000));
    const prioW      = PRIO_WEIGHT[task.priority]   || 2;
    const diffW      = PRIO_WEIGHT[task.difficulty] || 2;
    task._urgency    = (prioW * 3) + (diffW * 2) + (30 / daysLeft);
  });
  tasks.sort((a, b) => b._urgency - a._urgency);

  // ── PASSO 2: Expandir tarefas em unidades de sessão ───────────────────────
  const workQueue = [];
  tasks.forEach(task => {
    const totalSessions = Math.ceil((task.hours * 60) / sessionMins);
    const stageList     = task.stages.length > 0 ? task.stages : ['leitura', 'revisao'];

    const weights  = {};
    let weightSum  = 0;
    stageList.forEach(s => { weights[s] = STAGE_CFG[s] ? STAGE_CFG[s].w : 0.25; weightSum += weights[s]; });

    let remaining = totalSessions;
    stageList.forEach((stage, idx) => {
      const count = idx === stageList.length - 1
        ? remaining
        : Math.max(1, Math.round(totalSessions * (weights[stage] / weightSum)));
      remaining -= count;
      for (let j = 0; j < count; j++) {
        workQueue.push({
          taskId:    task.id,
          taskName:  task.name,
          taskStart: task.taskStart || '',
          stage,
          color:     task.color,
          difficulty:task.difficulty,
          priority:  task.priority,
          urgency:   task._urgency,
        });
      }
    });
  });

  // ── PASSO 3: Pré-calcular slots livres de todos os dias ───────────────────
  const lastStudyDay = new Date(examDate);
  lastStudyDay.setDate(lastStudyDay.getDate() - 1);

  const allDays = [];
  let cursor = new Date(startDate);

  while (cursor <= lastStudyDay) {
    const dayKey  = DAYS_KEY[cursor.getDay()];
    const dateStr = `${cursor.getFullYear()}-${String(cursor.getMonth()+1).padStart(2,'0')}-${String(cursor.getDate()).padStart(2,'0')}`;

    // Se for hoje, começa a partir do horário atual; caso contrário, de 06:00
    const slotStartTime = dateStr === todayDateStr
      ? m2t(Math.max(t2m('06:00'), nowMinutes))
      : '06:00';

    const freeSlots = calcFreeSlots(S.routine, dayKey, slotStartTime, '23:00');
    const freeMins  = freeSlots.reduce((sum, s) => sum + s.durMins, 0);

    allDays.push({ date: new Date(cursor), dateStr, dayKey, freeSlots, freeMins });
    cursor = new Date(cursor);
    cursor.setDate(cursor.getDate() + 1);
  }

  // ── PASSO 4: Calcular limite diário para distribuição uniforme ────────────
  const totalSessions   = workQueue.length;
  const daysWithTime    = allDays.filter(d => d.freeMins >= sessionMins).length;
  // Quantas sessões por dia em média, com pequena margem para equilibrar
  const targetPerDay    = daysWithTime > 0
    ? Math.ceil(totalSessions / daysWithTime)
    : totalSessions;

  // ── PASSO 5: Distribuir sessões pelos dias ────────────────────────────────
  const schedule = [];
  const queue    = [...workQueue];

  for (const day of allDays) {
    if (queue.length === 0) break;

    const sessions     = [];
    let sessionsToday  = 0;

    for (const slot of day.freeSlots) {
      if (queue.length === 0 || sessionsToday >= targetPerDay) break;

      let currentTime   = slot.start;
      let remainingMins = slot.durMins;

      while (remainingMins >= sessionMins && queue.length > 0 && sessionsToday < targetPerDay) {
        const energyLevel = getEnergyAt(currentTime);
        const unit        = pickBestUnit(queue, energyLevel, day.dateStr);
        if (!unit) break;

        const endTime = addM(currentTime, sessionMins);
        sessions.push({
          id:          uid(),
          taskId:      unit.taskId,
          taskName:    unit.taskName,
          stage:       unit.stage,
          color:       unit.color,
          difficulty:  unit.difficulty,
          priority:    unit.priority,
          startTime:   currentTime,
          endTime,
          breakAfter:  breakMins,
          energy:      energyLevel,
          sessionMins,
        });

        sessionsToday++;
        currentTime   = addM(currentTime, sessionMins + breakMins);
        remainingMins -= (sessionMins + breakMins);
      }
    }

    schedule.push({
      date:           day.date,
      sessions,
      totalStudyMins: sessions.length * sessionMins,
    });
  }

  // Salva e exibe
  S.schedule       = schedule;
  S.completions    = {};
  S.schedGenerated = true;
  save();

  showSchedule();
  showToast('Cronograma gerado com sucesso! 🎉', 'ok');
}

// ─── Funções auxiliares do algoritmo ─────────────────────────────────────────

/**
 * Calcula os slots de tempo livre em um dia, subtraindo os blocos de rotina.
 *
 * @param {Array}  routine  - Blocos de rotina do estado
 * @param {string} dayKey   - Chave do dia ('seg', 'ter', ...)
 * @param {string} dayStart - Horário mínimo de estudo (ex: '06:00')
 * @param {string} dayEnd   - Horário máximo de estudo (ex: '23:00')
 * @returns {Array} - [{start, end, durMins}] ordenados por horário
 */
function calcFreeSlots(routine, dayKey, dayStart, dayEnd) {
  // Filtra e converte blocos do dia para minutos
  const blocks = routine
    .filter(r => r.days.includes(dayKey))
    .map(r => ({ s: t2m(r.start), e: t2m(r.end) }))
    .sort((a, b) => a.s - b.s);

  // Mescla blocos sobrepostos para simplificar o cálculo
  const merged = [];
  blocks.forEach(block => {
    if (merged.length && block.s <= merged[merged.length - 1].e) {
      merged[merged.length - 1].e = Math.max(merged[merged.length - 1].e, block.e);
    } else {
      merged.push({ ...block });
    }
  });

  // Calcula os intervalos livres entre os blocos
  const free   = [];
  let   cursor = t2m(dayStart);
  const end    = t2m(dayEnd);

  merged.forEach(block => {
    if (block.s > cursor && block.s <= end) {
      const slotEnd = Math.min(block.s, end);
      free.push({ start: m2t(cursor), end: m2t(slotEnd), durMins: slotEnd - cursor });
    }
    cursor = Math.max(cursor, block.e);
  });

  // Slot final após o último bloco
  if (cursor < end) {
    free.push({ start: m2t(cursor), end: dayEnd, durMins: end - cursor });
  }

  return free.filter(f => f.durMins > 0);
}

/**
 * Retorna o nível de energia do usuário em um determinado horário.
 * Usa o perfil de energia do estado S; retorna 'media' como fallback.
 *
 * @param {string} timeStr - Horário no formato "HH:MM"
 * @returns {'alta'|'media'|'baixa'}
 */
function getEnergyAt(timeStr) {
  const mins = t2m(timeStr);

  for (const entry of S.energy) {
    const endMins = entry.end === '24:00' ? 1440 : t2m(entry.end);
    if (mins >= t2m(entry.start) && mins < endMins) {
      return entry.level;
    }
  }

  return 'media'; // padrão se nenhuma faixa cobrir o horário
}

/**
 * Escolhe a melhor unidade de trabalho da fila para o nível de energia atual.
 *
 * Estratégia:
 *  - Examina uma janela de até 4 unidades no topo da fila
 *  - Ignora tarefas cujo taskStart ainda não chegou (data do dia corrente)
 *  - Pontua por: etapa preferida, dificuldade compatível, urgência
 *  - Penalidade leve para unidades mais ao fundo da janela
 *
 * @param {Array}  queue          - Fila mutável de unidades de trabalho
 * @param {string} energyLevel    - 'alta' | 'media' | 'baixa'
 * @param {string} currentDateStr - Data do dia atual no formato YYYY-MM-DD
 * @returns {Object|null}
 */
function pickBestUnit(queue, energyLevel, currentDateStr) {
  if (queue.length === 0) return null;

  const pref       = ENERGY_PREF[energyLevel] || ENERGY_PREF.media;
  const windowSize = Math.min(4, queue.length);

  let bestIndex = -1;
  let bestScore = -Infinity;

  for (let i = 0; i < windowSize; i++) {
    const unit = queue[i];

    // Pula tarefas que ainda não começaram
    if (unit.taskStart && currentDateStr < unit.taskStart) continue;

    const stageIdx    = pref.stages.indexOf(unit.stage);
    const stageScore  = stageIdx >= 0 ? (pref.stages.length - stageIdx) * 4 : 0;
    const diffIdx     = pref.diffs.indexOf(unit.difficulty);
    const diffScore   = diffIdx >= 0 ? (pref.diffs.length - diffIdx) * 3 : 0;
    const urgScore    = unit.urgency * 0.5;
    const posPenalty  = i * 1.5;
    const totalScore  = stageScore + diffScore + urgScore - posPenalty;

    if (totalScore > bestScore) {
      bestScore = totalScore;
      bestIndex = i;
    }
  }

  if (bestIndex === -1) return null;
  return queue.splice(bestIndex, 1)[0];
}


// =============================================================================
// 12. RENDERIZAÇÃO DO CRONOGRAMA
// =============================================================================

/** Oculta o wizard e exibe a tela de cronograma */
function showSchedule() {
  document.getElementById('wizard').classList.add('hidden');
  document.getElementById('sched-view').style.display  = 'block';
  document.getElementById('grades-view').style.display = 'none';
  updateStepIndicator(5);
  renderScheduleUI();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/** Renderiza toda a tela de cronograma: stats, legenda, dias e feedback */
function renderScheduleUI() {
  const today  = new Date(); today.setHours(0, 0, 0, 0);
  const examD  = new Date(S.cfg.exam + 'T00:00:00');

  const totalSessions = S.schedule.reduce((sum, d) => sum + d.sessions.length, 0);
  const totalHours    = S.schedule.reduce((sum, d) => sum + d.totalStudyMins, 0) / 60;
  const daysLeft      = Math.max(0, Math.round((examD - today) / 86400000));
  const totalDone     = Object.values(S.completions).filter(v => v === 'done').length;
  const completePct   = totalSessions > 0 ? Math.round((totalDone / totalSessions) * 100) : 0;

  // ── Stats ──────────────────────────────────────────────────────────────────
  document.getElementById('stats-row').innerHTML = `
    <div class="stat-c"><div class="stat-v">${S.schedule.length}</div><div class="stat-l">Dias de Estudo</div></div>
    <div class="stat-c"><div class="stat-v">${Math.round(totalHours)}h</div><div class="stat-l">Total de Horas</div></div>
    <div class="stat-c"><div class="stat-v">${totalSessions}</div><div class="stat-l">Sessões de Estudo</div></div>
    <div class="stat-c"><div class="stat-v">${daysLeft}</div><div class="stat-l">Dias p/ Prova</div></div>
    <div class="stat-c"><div class="stat-v">${completePct}%</div><div class="stat-l">Concluído</div></div>`;

  // ── Legenda de cores por tarefa ────────────────────────────────────────────
  const seenTasks = new Set();
  let legendHtml  = '';

  S.schedule.forEach(day => {
    day.sessions.forEach(ses => {
      if (!seenTasks.has(ses.taskId)) {
        seenTasks.add(ses.taskId);
        legendHtml += `<div class="leg-item">
          <div class="leg-dot" style="background:${ses.color}"></div>
          <span>${esc(ses.taskName)}</span>
        </div>`;
      }
    });
  });
  document.getElementById('legend-row').innerHTML = legendHtml;

  // ── Banner de sessões perdidas ─────────────────────────────────────────────
  const missedCount = Object.values(S.completions).filter(v => v === 'missed').length;
  const banner      = document.getElementById('missed-banner');
  banner.classList.toggle('show', missedCount > 0);
  if (missedCount > 0) {
    document.getElementById('missed-text').textContent =
      `${missedCount} sessão(ões) marcada(s) como perdida(s).`;
  }

  // ── Cards de dias ──────────────────────────────────────────────────────────
  const dayList = document.getElementById('day-list');
  dayList.innerHTML = '';

  S.schedule.forEach((day, idx) => {
    const date        = day.date;
    const isToday     = date.getTime() === today.getTime();
    const isPast      = date < today;
    const allDone     = day.sessions.length > 0 &&
                        day.sessions.every(s => S.completions[s.id] === 'done');
    const hasMissed   = day.sessions.some(s => S.completions[s.id] === 'missed');
    const missedCount = day.sessions.filter(s => S.completions[s.id] === 'missed').length;

    const dateStr   = `${DAYS_LBL[date.getDay()]}, ${date.getDate()} de ${MONTHS[date.getMonth()]}`;
    const todayBadge = isToday
      ? ' <span style="color:var(--success);font-size:.72rem;font-weight:700">● Hoje</span>'
      : '';

    const badgeClass = allDone ? 'day-ok' : hasMissed ? 'day-warn' : 'day-badge';
    const badgeText  = allDone
      ? '✅ Concluído'
      : hasMissed
        ? `⚠️ ${missedCount} perdida(s)`
        : `🕐 ${fmtTime(day.totalStudyMins)}`;

    const sessionsHtml = day.sessions.map(buildSessionHTML).join('');

    const card = document.createElement('div');
    card.className = 'day-card' + (isToday ? ' today' : '');

    card.innerHTML = `
      <div class="day-head" onclick="toggleDay(this)">
        <div class="day-info">
          <div class="day-num">${idx + 1}</div>
          <div>
            <div class="day-title">${dateStr}${todayBadge}</div>
            <div class="day-sub">${day.sessions.length} sessão(ões) de estudo &nbsp;·&nbsp; ${fmtTime(day.totalStudyMins)}</div>
          </div>
        </div>
        <div class="day-meta">
          <span class="${badgeClass}">${badgeText}</span>
          <span class="day-toggle">▾</span>
        </div>
      </div>
      <div class="day-body">${sessionsHtml}</div>`;

    // Dias futuros (exceto o de hoje) começam recolhidos
    if (!isToday && !isPast && idx > 0) {
      card.classList.add('collapsed');
    }

    dayList.appendChild(card);
  });

  // ── Card especial: dia da prova ────────────────────────────────────────────
  const examCard = document.createElement('div');
  examCard.className = 'day-card exam-day';
  examCard.innerHTML = `
    <div class="day-head" style="cursor:default">
      <div class="day-info">
        <div class="day-num">🎯</div>
        <div>
          <div class="day-title">
            ${DAYS_LBL[examD.getDay()]}, ${examD.getDate()} de ${MONTHS[examD.getMonth()]}
          </div>
          <div class="day-sub">Dia da prova / prazo final</div>
        </div>
      </div>
      <span class="day-badge day-warn">📝 PROVA</span>
    </div>
    <div class="day-body">
      <div class="session" style="background:rgba(250,112,154,.07);border-color:rgba(250,112,154,.2)">
        <div style="font-size:1.3rem">🚀</div>
        <div style="flex:1">
          <div class="ses-name">Você está preparado!</div>
          <div style="font-size:.78rem;color:var(--muted);margin-top:3px">
            Descanse bem na noite anterior. Confie no seu planejamento.
          </div>
        </div>
      </div>
    </div>`;

  dayList.appendChild(examCard);
  renderFeedback();
}

/**
 * Gera o HTML de uma sessão Pomodoro individual.
 * Aplica estilos visuais de acordo com o estado de conclusão.
 *
 * @param {Object} session - Objeto de sessão do cronograma
 * @returns {string} - HTML da sessão
 */
function buildSessionHTML(session) {
  const state    = S.completions[session.id];
  const isDone   = state === 'done';
  const isMissed = state === 'missed';

  // Classe base de estado + flag de reposição (são independentes)
  let stateClass = isDone ? ' done-s' : isMissed ? ' missed-s' : '';
  if (session.rescheduled) stateClass += ' rescheduled-s';

  const stageInfo   = STAGE_CFG[session.stage] || { icon: '📖', label: session.stage };
  const energyClass = { alta: 'sb-e-alta', media: 'sb-e-media', baixa: 'sb-e-baixa' }[session.energy] || 'sb-e-media';
  const energyLabel = { alta: '⚡ Alta', media: '💡 Média', baixa: '😌 Baixa' }[session.energy] || '💡 Média';

  // Botão de conclusão: cicla pendente → feito → perdido → pendente
  const tickIcon  = isDone ? '✓ Feito' : isMissed ? '✕ Perdido' : '○ Concluir';
  const tickClass = isDone ? ' ticked' : isMissed ? ' missed' : '';
  const tickTitle = isDone ? 'Desmarcar' : isMissed ? 'Marcar como feito' : 'Marcar como concluído';

  // Badge "Reposição" e botão manual (retry) para sessões perdidas
  const reschedBadge  = session.rescheduled
    ? `<span class="ses-badge sb-resched">📋 Reposição</span>`
    : '';
  const rescheduleBtn = isMissed
    ? `<button class="resched-btn" onclick="rescheduleSession('${session.id}')">↩ Tentar novamente</button>`
    : '';

  const durMins = session.sessionMins || S.cfg.sessionMins || 25;

  // ── Estado do timer para esta sessão ──────────────────────────────────────
  const isThisTimer   = TIMER.sessionId === session.id;
  const otherRunning  = TIMER.sessionId !== null && !isThisTimer;

  // Badge do Pomodoro: mostra contagem regressiva se estiver rodando
  let durBadgeText  = `🍅 Pomodoro ${durMins}min`;
  let durBadgeExtra = '';
  if (isThisTimer) {
    const m = String(Math.floor(TIMER.remaining / 60)).padStart(2, '0');
    const s = String(TIMER.remaining % 60).padStart(2, '0');
    durBadgeText  = `🍅 ${m}:${s}`;
    durBadgeExtra = ' sb-dur-running';
  }

  // Botão Iniciar / Em andamento
  const timerBtnText  = isThisTimer ? '⏸ Em andamento' : '▶ Iniciar';
  const timerBtnClass = isThisTimer ? 'timer-btn timer-running'
                      : otherRunning ? 'timer-btn timer-dimmed' : 'timer-btn';
  const timerBtnClick = isThisTimer
    ? `stopPomodoro()`
    : `startPomodoro('${session.id}', ${durMins})`;

  return `
    <div class="session${stateClass}" id="ses-${session.id}">
      <div class="ses-color" style="background:${session.color}"></div>
      <div class="ses-info">
        <div class="ses-name">${esc(session.taskName)}</div>
        <div class="ses-dur-row">
          <span class="ses-badge sb-dur${durBadgeExtra}" id="tdur-${session.id}">${durBadgeText}</span>
          <span class="ses-badge sb-stage">${stageInfo.icon} ${stageInfo.label}</span>
          ${reschedBadge}
          <button class="${timerBtnClass}" id="tbtn-${session.id}" onclick="${timerBtnClick}">
            ${timerBtnText}
          </button>
        </div>
        <div class="ses-meta">
          <span class="ses-badge sb-time">🕐 ${session.startTime}–${session.endTime}</span>
          <span class="ses-badge ${energyClass}">${energyLabel}</span>
          ${rescheduleBtn}
        </div>
      </div>
      <div class="ses-actions">
        <button class="tick-btn${tickClass}" onclick="toggleSession('${session.id}')" title="${tickTitle}">
          ${tickIcon}
        </button>
      </div>
    </div>`;
}


// =============================================================================
// 13. TIMER POMODORO
// =============================================================================

/**
 * Inicia o timer para a sessão indicada.
 * Se outro timer estiver rodando, ele é cancelado primeiro.
 *
 * @param {string} sessionId - ID da sessão
 * @param {number} durMins   - Duração em minutos
 */
function startPomodoro(sessionId, durMins) {
  // Cancela o timer anterior sem marcar como concluído
  if (TIMER.interval) {
    clearInterval(TIMER.interval);
    TIMER.interval = null;
  }

  TIMER.sessionId = sessionId;
  TIMER.totalSecs = durMins * 60;
  TIMER.remaining = durMins * 60;

  updateTimerDisplay(); // aplica estado visual imediatamente

  TIMER.interval = setInterval(() => {
    TIMER.remaining--;

    if (TIMER.remaining <= 0) {
      // Tempo esgotado — conclui automaticamente
      clearInterval(TIMER.interval);
      TIMER.interval  = null;
      TIMER.sessionId = null;

      S.completions[sessionId] = 'done';
      save();
      renderScheduleUI();
      showToast('🎉 Pomodoro concluído! Bom trabalho.', 'ok');
    } else {
      updateTimerDisplay();
    }
  }, 1000);
}

/**
 * Cancela o timer em andamento (chamado pelo botão "Em andamento").
 * Não altera o estado de conclusão da sessão.
 */
function stopPomodoro() {
  if (TIMER.interval) {
    clearInterval(TIMER.interval);
    TIMER.interval = null;
  }

  const prevId    = TIMER.sessionId;
  TIMER.sessionId = null;
  TIMER.remaining = 0;

  // Restaura o badge e o botão da sessão que estava rodando
  if (prevId) {
    let durMins = S.cfg.sessionMins || 25;
    S.schedule.forEach(day =>
      day.sessions.forEach(s => { if (s.id === prevId) durMins = s.sessionMins || durMins; })
    );

    const badge = document.getElementById(`tdur-${prevId}`);
    const btn   = document.getElementById(`tbtn-${prevId}`);

    if (badge) {
      badge.textContent = `🍅 Pomodoro ${durMins}min`;
      badge.classList.remove('sb-dur-running');
    }
    if (btn) {
      btn.textContent = '▶ Iniciar';
      btn.classList.remove('timer-running');
      btn.setAttribute('onclick', `startPomodoro('${prevId}', ${durMins})`);
    }
  }
}

/**
 * Atualiza o badge e o botão da sessão com o tempo restante.
 * Chamado a cada segundo pelo setInterval — nunca faz re-render completo.
 */
function updateTimerDisplay() {
  if (!TIMER.sessionId) return;

  const badge = document.getElementById(`tdur-${TIMER.sessionId}`);
  const btn   = document.getElementById(`tbtn-${TIMER.sessionId}`);
  if (!badge || !btn) return;

  const m = String(Math.floor(TIMER.remaining / 60)).padStart(2, '0');
  const s = String(TIMER.remaining % 60).padStart(2, '0');

  badge.textContent = `🍅 ${m}:${s}`;
  badge.classList.add('sb-dur-running');

  btn.textContent = '⏸ Em andamento';
  btn.classList.add('timer-running');
  btn.setAttribute('onclick', 'stopPomodoro()');
}


// =============================================================================
// 14. CONTROLE DE SESSÕES (CONCLUIR / PERDER / REAGENDAR)
// =============================================================================

/**
 * Cicla o estado de uma sessão ao ser clicada:
 *   pendente → concluída → perdida → pendente → ...
 *
 * Ao marcar como "perdida", o sistema tenta reagendar automaticamente.
 * Se o timer estiver rodando para esta sessão, ele é cancelado primeiro.
 */
function toggleSession(id) {
  if (TIMER.sessionId === id) stopPomodoro();

  const current = S.completions[id];

  if (!current) {
    // pendente → concluída
    S.completions[id] = 'done';
    save();
    renderScheduleUI();
  } else if (current === 'done') {
    // concluída → perdida → reagenda automaticamente
    S.completions[id] = 'missed';
    // rescheduleSession vai salvar + re-renderizar + exibir toast
    rescheduleSession(id);
  } else {
    // perdida → pendente (desfaz)
    delete S.completions[id];
    save();
    renderScheduleUI();
  }
}

/**
 * Reagenda uma sessão perdida: encontra o próximo slot verdadeiramente livre
 * (sem rotina E sem outras sessões já agendadas) e cria uma cópia "Reposição".
 * Pode ser chamada automaticamente pelo toggleSession ou pelo botão manual.
 *
 * @param {string} id - ID da sessão original (ficará com estado 'missed')
 */
function rescheduleSession(id) {
  let session    = null;
  let fromDayIdx = -1;

  S.schedule.forEach((day, di) => {
    day.sessions.forEach(s => { if (s.id === id) { session = s; fromDayIdx = di; } });
  });

  if (!session) return;

  const sessionMins = S.cfg.sessionMins || 25;
  const breakMins   = S.cfg.breakMins   || 5;
  const today       = new Date(); today.setHours(0, 0, 0, 0);

  // Busca o primeiro slot livre a partir do mesmo dia da sessão perdida
  const slot = findFreeSlot(fromDayIdx, sessionMins, breakMins, today);

  if (!slot) {
    showToast('Sem horário disponível para reagendar antes da prova.', 'err');
    return;
  }

  const targetDay = S.schedule[slot.dayIdx];

  const newSession = {
    ...session,
    id:            uid(),
    startTime:     slot.startTime,
    endTime:       addM(slot.startTime, sessionMins),
    breakAfter:    breakMins,
    energy:        getEnergyAt(slot.startTime),
    rescheduled:   true,       // flag visual: "Reposição"
    reschedFromId: id,         // liga a reposição à sessão original
  };

  targetDay.sessions.push(newSession);
  // Mantém sessões do dia ordenadas por horário de início
  targetDay.sessions.sort((a, b) => t2m(a.startTime) - t2m(b.startTime));
  targetDay.totalStudyMins += sessionMins;

  S.completions[id] = 'missed';
  save();
  renderScheduleUI();
  showToast('📋 Reposição agendada automaticamente!', 'ok');
}

/**
 * Encontra o primeiro intervalo de tempo livre a partir do dia indicado.
 * Desconta tanto os blocos de rotina quanto as sessões já agendadas no dia.
 *
 * @param {number} fromDayIdx  - Índice do dia de início da busca em S.schedule
 * @param {number} sessionMins - Duração necessária (minutos)
 * @param {number} breakMins   - Pausa após sessão (minutos)
 * @param {Date}   today       - Data de hoje (para não reagendar no passado)
 * @returns {{ dayIdx, startTime }|null}
 */
function findFreeSlot(fromDayIdx, sessionMins, breakMins, today) {
  for (let di = fromDayIdx; di < S.schedule.length; di++) {
    const day     = S.schedule[di];
    const dateObj = new Date(day.date);
    if (dateObj < today) continue;

    const dayKey       = DAYS_KEY[dateObj.getDay()];
    const routineSlots = calcFreeSlots(S.routine, dayKey, '06:00', '23:00');

    // Intervalos ocupados por sessões do dia (horário de término + pausa)
    const occupied = day.sessions
      .map(s => ({ s: t2m(s.startTime), e: t2m(s.endTime) + (s.breakAfter || breakMins) }))
      .sort((a, b) => a.s - b.s);

    for (const slot of routineSlots) {
      let cursor    = t2m(slot.start);
      const slotEnd = t2m(slot.end);

      for (const occ of occupied) {
        if (occ.s > cursor) {
          // Gap entre cursor e o próximo bloco ocupado
          const gapEnd = Math.min(occ.s, slotEnd);
          if (gapEnd - cursor >= sessionMins) {
            return { dayIdx: di, startTime: m2t(cursor) };
          }
        }
        cursor = Math.max(cursor, occ.e);
        if (cursor >= slotEnd) break;
      }

      // Gap após o último bloco ocupado dentro do slot de rotina
      if (slotEnd - cursor >= sessionMins) {
        return { dayIdx: di, startTime: m2t(cursor) };
      }
    }
  }

  return null; // nenhum slot encontrado
}

/** Reagenda todas as sessões com estado 'missed' */
function rescheduleAll() {
  const missedIds = Object.entries(S.completions)
    .filter(([, v]) => v === 'missed')
    .map(([k]) => k);

  missedIds.forEach(id => rescheduleSession(id));
}

/** Volta ao wizard para editar as configurações (descarta o cronograma atual) */
function editSched() {
  S.schedGenerated = false;
  showWizard(1);
  renderTasks();
  renderRoutine();
}

/** Recolhe todos os cards de dia */
function collapseAll() {
  document.querySelectorAll('.day-card').forEach(card => card.classList.add('collapsed'));
}

/** Expande todos os cards de dia */
function expandAll() {
  document.querySelectorAll('.day-card').forEach(card => card.classList.remove('collapsed'));
}

/** Alterna a expansão/colapso de um card de dia ao clicar no header */
function toggleDay(header) {
  header.closest('.day-card').classList.toggle('collapsed');
}


// =============================================================================
// 14. ANÁLISE DE DESEMPENHO (FEEDBACK)
// =============================================================================

/**
 * Gera e renderiza a seção de análise de desempenho abaixo do cronograma.
 *
 * Métricas calculadas:
 *  - Progresso por tarefa (total vs concluídas)
 *  - Eficiência por nível de energia (onde o usuário tem maior taxa de conclusão)
 *  - Insights automáticos: horário mais produtivo, tarefas com baixo progresso, etc.
 */
function renderFeedback() {
  const fb = document.getElementById('fb-section');
  if (!S.schedule.length) { fb.innerHTML = ''; return; }

  // ── Progresso por tarefa ───────────────────────────────────────────────────
  const taskStats = {};
  S.tasks.forEach(t => {
    taskStats[t.id] = { name: t.name, color: t.color, total: 0, done: 0 };
  });

  S.schedule.forEach(day => {
    day.sessions.forEach(ses => {
      if (!taskStats[ses.taskId]) return;
      taskStats[ses.taskId].total++;
      if (S.completions[ses.id] === 'done') taskStats[ses.taskId].done++;
    });
  });

  // ── Eficiência por nível de energia ───────────────────────────────────────
  const energyStats = {
    alta:  { total: 0, done: 0 },
    media: { total: 0, done: 0 },
    baixa: { total: 0, done: 0 },
  };

  S.schedule.forEach(day => {
    day.sessions.forEach(ses => {
      const level = ses.energy || 'media';
      energyStats[level].total++;
      if (S.completions[ses.id] === 'done') energyStats[level].done++;
    });
  });

  // ── Insights automáticos ──────────────────────────────────────────────────
  const insights = [];

  // Identifica o nível de energia com maior taxa de conclusão
  const bestEnergy = Object.entries(energyStats)
    .filter(([, v]) => v.total > 0)
    .sort(([, a], [, b]) => (b.done / b.total) - (a.done / a.total))[0];

  if (bestEnergy) {
    const [level, stats] = bestEnergy;
    const pct = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
    const label = { alta: '⚡ Alta', media: '💡 Média', baixa: '😌 Baixa' }[level];
    if (pct > 0) {
      insights.push({ icon: '🏆', text: `Você é mais produtivo nos períodos de energia ${label} (${pct}% de conclusão).` });
    }
  }

  // Feedback geral de progresso
  const totalDone = Object.values(S.completions).filter(v => v === 'done').length;
  const totalSes  = S.schedule.reduce((s, d) => s + d.sessions.length, 0);

  if (totalSes > 0) {
    const pct = Math.round((totalDone / totalSes) * 100);
    if (pct >= 80)      insights.push({ icon: '🌟', text: `Excelente! ${pct}% das sessões concluídas. Continue assim!` });
    else if (pct >= 50) insights.push({ icon: '📈', text: `Bom progresso: ${pct}% concluídas. Você está no caminho certo.` });
    else if (pct > 0)   insights.push({ icon: '💪', text: `${pct}% concluídas. Mantenha a consistência diária para recuperar o ritmo.` });
    else                insights.push({ icon: '🚀', text: 'Cronograma pronto! Inicie sua primeira sessão Pomodoro.' });
  }

  // Identifica tarefas com baixo progresso
  const laggingTasks = Object.values(taskStats)
    .filter(t => t.total > 2 && t.total > 0 && (t.done / t.total) < 0.3);

  if (laggingTasks.length > 0) {
    insights.push({
      icon: '⚠️',
      text: `"${laggingTasks[0].name}" está com progresso baixo. Considere priorizar esta matéria.`,
    });
  }

  // ── Montagem do HTML ───────────────────────────────────────────────────────
  const taskRowsHtml = Object.values(taskStats)
    .filter(t => t.total > 0)
    .map(t => {
      const pct = Math.round((t.done / t.total) * 100);
      return `
        <div class="progress-row">
          <div style="display:flex;align-items:center;gap:6px;flex:1;min-width:0">
            <div class="leg-dot" style="background:${t.color};flex-shrink:0"></div>
            <span class="pr-label">${esc(t.name)}</span>
          </div>
          <div style="flex:1;margin:0 8px">
            <div class="progress-bar">
              <div class="progress-fill" style="width:${pct}%;background:linear-gradient(90deg,${t.color},${t.color}99)"></div>
            </div>
          </div>
          <span class="pr-pct">${pct}%</span>
        </div>`;
    }).join('');

  const energyRowsHtml = Object.entries(energyStats).map(([level, stats]) => {
    const pct   = stats.total > 0 ? Math.round((stats.done / stats.total) * 100) : 0;
    const label = { alta: '⚡ Alta', media: '💡 Média', baixa: '😌 Baixa' }[level];
    const color = { alta: 'var(--success)', media: 'var(--primary)', baixa: 'var(--warn)' }[level];
    return `
      <div class="progress-row">
        <span class="pr-label">${label}</span>
        <div style="flex:1;margin:0 8px">
          <div class="progress-bar">
            <div class="progress-fill" style="width:${pct}%;background:${color}"></div>
          </div>
        </div>
        <span class="pr-pct">${stats.total > 0 ? pct + '%' : '—'}</span>
      </div>`;
  }).join('');

  const insightsHtml = insights.map(i =>
    `<div class="insight-row">
       <span class="insight-icon">${i.icon}</span>
       <span>${i.text}</span>
     </div>`
  ).join('');

  fb.innerHTML = `
    <hr class="sep" style="margin-bottom:24px"/>
    <div class="ctitle" style="margin-bottom:16px"><span class="ic">📊</span> Análise de Desempenho</div>
    <div class="fb-grid">
      ${taskRowsHtml
        ? `<div class="fb-card">
             <div class="fb-title">📚 Progresso por Matéria</div>
             ${taskRowsHtml}
           </div>`
        : ''}
      ${energyRowsHtml
        ? `<div class="fb-card">
             <div class="fb-title">⚡ Eficiência por Energia</div>
             ${energyRowsHtml}
           </div>`
        : ''}
      ${insightsHtml
        ? `<div class="fb-card">
             <div class="fb-title">💡 Insights Inteligentes</div>
             ${insightsHtml}
           </div>`
        : ''}
    </div>`;
}


// =============================================================================
// 15. GERENCIAMENTO DE NOTAS
// =============================================================================

/** Mostra a tela de notas e oculta wizard/cronograma */
function showGrades() {
  document.getElementById('wizard').classList.add('hidden');
  document.getElementById('sched-view').style.display  = 'none';
  document.getElementById('grades-view').style.display = 'block';

  // Define a data padrão do formulário como hoje
  const dateEl = document.getElementById('grd-date');
  if (dateEl && !dateEl.value) dateEl.value = fmtD(new Date());

  renderGrades();
  window.scrollTo({ top: 0, behavior: 'smooth' });
}

/** Volta à tela anterior (cronograma ou wizard) */
function hideGrades() {
  document.getElementById('grades-view').style.display = 'none';
  if (S.schedGenerated && S.schedule.length > 0) {
    showSchedule();
  } else {
    showWizard(S.currentStep || 1);
  }
}

/** Adiciona uma nota ao estado S.grades */
function addGrade() {
  const subject  = document.getElementById('grd-subject').value.trim();
  const value    = parseFloat(document.getElementById('grd-value').value);
  const maxValue = parseFloat(document.getElementById('grd-max').value) || 10;
  const date     = document.getElementById('grd-date').value;

  if (!subject)                 { showToast('Informe a matéria.', 'err'); return; }
  if (isNaN(value) || value < 0){ showToast('Informe a nota obtida.', 'err'); return; }
  if (value > maxValue)         { showToast('A nota não pode ser maior que a nota máxima.', 'err'); return; }
  if (!date)                    { showToast('Informe a data.', 'err'); return; }

  S.grades.push({ id: uid(), subject, value, maxValue, date });
  S.grades.sort((a, b) => b.date.localeCompare(a.date)); // mais recentes primeiro

  // Limpa apenas os campos variáveis
  document.getElementById('grd-subject').value = '';
  document.getElementById('grd-value').value   = '';

  save();
  renderGrades();
  showToast('Nota registrada!', 'ok');
}

/** Remove uma nota pelo ID */
function removeGrade(id) {
  S.grades = S.grades.filter(g => g.id !== id);
  save();
  renderGrades();
}

/** Percentual de acerto de uma nota */
const gradePct = (g) => Math.round((g.value / g.maxValue) * 100);

/** Classe CSS e cor para um percentual */
function gradeLevel(pct) {
  if (pct >= 70) return { cls: 'gd-good', color: 'var(--success)' };
  if (pct >= 50) return { cls: 'gd-avg',  color: 'var(--yellow)'  };
  return              { cls: 'gd-low',  color: 'var(--warn)'    };
}

/** Define o filtro de matéria e re-renderiza */
function setGradeFilter(subject) {
  const sel = document.getElementById('grd-filter');
  if (sel) { sel.value = subject; renderGrades(); }
}

/** Renderiza toda a tela de notas (summary + histórico) */
function renderGrades() {
  // Monta a lista de matérias únicas (notas + tarefas do cronograma)
  const subjSet = new Set(S.grades.map(g => g.subject));
  S.tasks.forEach(t => { if (t.name.trim()) subjSet.add(t.name.trim()); });
  const subjects = [...subjSet];

  // Datalist para autocomplete
  const dl = document.getElementById('grd-subjects-list');
  if (dl) dl.innerHTML = subjects.map(s => `<option value="${esc(s)}">`).join('');

  // Atualiza opções do filtro
  const filterSel = document.getElementById('grd-filter');
  const activeFilter = filterSel ? filterSel.value : 'all';
  if (filterSel) {
    filterSel.innerHTML = `<option value="all">Todas as matérias</option>` +
      subjects.map(s => `<option value="${esc(s)}"${activeFilter === s ? ' selected' : ''}>${esc(s)}</option>`).join('');
  }

  // ── Cards de resumo por matéria ────────────────────────────────────────────
  const summaryEl = document.getElementById('grade-summary');
  if (summaryEl) {
    if (S.grades.length === 0) {
      summaryEl.innerHTML = '<p style="color:var(--muted);font-size:.85rem">Nenhuma nota registrada ainda.</p>';
    } else {
      // Agrupa notas por matéria
      const bySubject = {};
      S.grades.forEach(g => {
        if (!bySubject[g.subject]) bySubject[g.subject] = { total: 0, count: 0, lastDate: '', lastScore: '' };
        bySubject[g.subject].total += gradePct(g);
        bySubject[g.subject].count++;
        if (!bySubject[g.subject].lastDate || g.date > bySubject[g.subject].lastDate) {
          bySubject[g.subject].lastDate  = g.date;
          bySubject[g.subject].lastScore = `${g.value}/${g.maxValue}`;
        }
      });

      summaryEl.innerHTML = Object.entries(bySubject).map(([subj, d]) => {
        const avg  = Math.round(d.total / d.count);
        const lvl  = gradeLevel(avg);
        const fill = Math.min(avg, 100);
        return `<div class="grade-card ${lvl.cls}" onclick="setGradeFilter('${esc(subj)}')">
          <div class="gc-pct" style="color:${lvl.color}">${avg}%</div>
          <div class="gc-subject">${esc(subj)}</div>
          <div class="gc-info">${d.count} avaliação(ões)</div>
          <div class="gc-bar"><div class="gc-fill" style="width:${fill}%;background:${lvl.color}"></div></div>
          <div class="gc-last">Última: ${d.lastScore}</div>
        </div>`;
      }).join('');
    }
  }

  // ── Histórico filtrado ─────────────────────────────────────────────────────
  const histEl = document.getElementById('grade-history');
  if (!histEl) return;

  const filtered = activeFilter === 'all'
    ? S.grades
    : S.grades.filter(g => g.subject === activeFilter);

  if (filtered.length === 0) {
    histEl.innerHTML = `<p style="color:var(--muted);font-size:.85rem;padding:4px 0">
      Nenhuma nota${activeFilter !== 'all' ? ' para esta matéria' : ''} registrada.
    </p>`;
    return;
  }

  histEl.innerHTML = filtered.map(g => {
    const pct  = gradePct(g);
    const lvl  = gradeLevel(pct);
    const dateFormatted = g.date
      ? new Date(g.date + 'T00:00:00').toLocaleDateString('pt-BR', { day: '2-digit', month: '2-digit', year: 'numeric' })
      : '—';
    const fill = Math.min(pct, 100);
    return `
      <div class="grade-entry ${lvl.cls}">
        <div class="ge-strip" style="background:${lvl.color}"></div>
        <div class="ge-body">
          <div class="ge-top">
            <div class="ge-left">
              <div class="ge-subject">${esc(g.subject)}</div>
              <div class="ge-score">${g.value} de ${g.maxValue} pontos</div>
            </div>
            <div class="ge-right">
              <span class="ge-pct ${lvl.cls}-text">${pct}%</span>
              <span class="ge-date">${dateFormatted}</span>
              <button class="del-btn" style="position:static;width:24px;height:24px;font-size:.75rem"
                      onclick="removeGrade('${g.id}')">✕</button>
            </div>
          </div>
          <div class="ge-bar"><div class="ge-fill" style="width:${fill}%;background:${lvl.color}"></div></div>
        </div>
      </div>`;
  }).join('');
}


// =============================================================================
// 16. UTILITÁRIOS DE UI (TOAST, MODAL, COLLAPSE)
// =============================================================================

/**
 * Exibe uma notificação temporária no canto inferior direito.
 *
 * @param {string} message - Texto da notificação
 * @param {'ok'|'err'} type - Estilo visual ('ok' = verde, 'err' = vermelho)
 */
function showToast(message, type = 'ok') {
  const toast = document.getElementById('toast');
  toast.textContent = message;
  toast.className   = `toast toast-${type}`;
  toast.style.display = 'block';

  clearTimeout(toast._timer);
  toast._timer = setTimeout(() => {
    toast.style.display = 'none';
  }, 3500);
}


// =============================================================================
// INICIALIZAÇÃO DA INTERFACE
// (executado após o estado ter sido carregado no IIFE de init())
// =============================================================================
renderTasks();
renderRoutine();
