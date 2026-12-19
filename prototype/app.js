import { bindSplit, applyPalette, readStoredTheme, THEME_LABELS, THEME_ORDER } from './workbench.js';
import { INITIAL_CONNECTIONS, TEMPLATES, createInitialWorlds } from './data.js';

const VIEWS = [
  { id: 'graph', label: '图谱', fullLabel: '关系图谱', key: '1' },
  { id: 'rules', label: '规则', fullLabel: '规则依赖', key: '2' },
  { id: 'timeline', label: '时间轴', fullLabel: '因果时间轴', key: '3' },
  { id: 'wiki', label: '百科', fullLabel: '百科与视角', key: '4' },
  { id: 'compare', label: '对照', fullLabel: '分支对照', key: '5' }
];

const FIELD_LABELS = {
  timeCredit: '可交易寿命',
  status: '身份',
  registry: '登记处',
  amount: '转移数额',
  operator: '结算算子',
  from: '付款方',
  to: '收款方',
  alive: '在世',
  present: '存于世',
  power: '神力',
  divine: '神性',
  regeneration: '自愈',
  trigger: '触发条件',
  target: '目标',
  note: '备注',
  solvency: '偿付校验',
  totalInWorld: '世界守恒池',
  ruleCheck: '守恒校验',
  remembersCount: '记忆者计数',
  source: '来源'
};

const CORE_CANVAS_KEYS = new Set(['timeCredit', 'amount', 'power', 'alive', 'present', 'note']);

const desktopPreview = document.getElementById('app').hasAttribute('data-platform');

const state = {
  theme: readStoredTheme(),
  worlds: createInitialWorlds(),
  activeWorldId: 'time-market',
  activeView: 'graph',
  selectedNodeId: 'lin',
  drawerOpen: false,
  timelineCollapsed: true,
  showQuickPrompts: false,
  showArchivedTurns: false,
  composerMode: 'author',
  graphZoom: 1,
  connectMode: false,
  connectSourceId: null,
  rulesDisplayMode: 'diagram', // diagram | author
  expandedCommittedProposals: {},
  activeSandboxByWorld: {
    'time-market': 'pay-12',
    'last-memory': 'lm-complete',
    'divine-sword': 'iron'
  },
  // AI Connections & Settings
  offlineMode: desktopPreview,
  quotaPaused: false,
  connections: structuredClone(INITIAL_CONNECTIONS),
  authorConnectionId: 'conn-agy',
  plannerConnectionId: 'conn-chatgpt',
  budgetActors: 4,
  budgetSteps: 10,
  budgetCallsPerPlan: 2
};

// DOM References
const el = {
  worldName: document.getElementById('active-world-name'),
  msSubtitle: document.getElementById('ms-world-subtitle'),
  msCursorMeta: document.getElementById('ms-cursor-meta'),
  perspectiveSwitcher: document.getElementById('perspective-switcher'),
  perspectiveBannerSlot: document.getElementById('perspective-banner-slot'),
  viewTabs: document.getElementById('view-tabs'),
  cursorPill: document.getElementById('cursor-pill'),
  providerDot: document.getElementById('provider-dot'),
  providerLabel: document.getElementById('provider-label'),
  composerBilling: document.getElementById('composer-billing'),
  manuscriptFeed: document.getElementById('manuscript-feed'),
  quickPrompts: document.getElementById('quick-prompts'),
  composerForm: document.getElementById('composer-form'),
  composerInput: document.getElementById('composer-input'),
  composerModes: document.getElementById('composer-modes'),
  btnTogglePrompts: document.getElementById('btn-toggle-prompts'),
  btnSend: document.getElementById('btn-send'),
  observatoryStage: document.getElementById('observatory-stage'),
  provenanceDrawer: document.getElementById('provenance-drawer'),
  bottomTimeline: document.getElementById('bottom-timeline'),
  btnToggleDrawer: document.getElementById('btn-toggle-drawer'),
  btnThemeCycle: document.getElementById('btn-theme-cycle'),
  btnWorlds: document.getElementById('btn-worlds'),
  btnSettings: document.getElementById('btn-settings'),
  btnNewEntityQuick: document.getElementById('btn-new-entity-quick'),
  dialogWorlds: document.getElementById('dialog-worlds'),
  dialogWorldsBody: document.getElementById('dialog-worlds-body'),
  dialogSettings: document.getElementById('dialog-settings'),
  dialogSettingsBody: document.getElementById('dialog-settings-body'),
  toastStack: document.getElementById('toast-stack'),
  splitResizer: document.getElementById('split-resizer')
};

const THEME_ICONS = {
  light: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="3.1" stroke="currentColor" stroke-width="1.35"/><path d="M8 1.5V3M8 13V14.5M1.5 8H3M13 8H14.5M3.4 3.4L4.45 4.45M11.55 11.55L12.6 12.6M12.6 3.4L11.55 4.45M4.45 11.55L3.4 12.6" stroke="currentColor" stroke-width="1.3" stroke-linecap="round"/></svg>`,
  dark: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><path d="M13.2 9.6A5.6 5.6 0 0 1 6.4 2.8a5.6 5.6 0 1 0 6.8 6.8Z" stroke="currentColor" stroke-width="1.35" stroke-linejoin="round"/></svg>`,
  split: `<svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true"><circle cx="8" cy="8" r="5.6" stroke="currentColor" stroke-width="1.35"/><path d="M8 2.4A5.6 5.6 0 0 1 8 13.6Z" fill="currentColor"/></svg>`
};

function applyTheme(theme) {
  const valid = applyPalette(theme);
  state.theme = valid;
  if (el.btnThemeCycle) {
    el.btnThemeCycle.innerHTML = THEME_ICONS[valid];
    el.btnThemeCycle.title = `切换界面主题（当前：${THEME_LABELS[valid]}）`;
    el.btnThemeCycle.setAttribute('aria-label', `切换界面主题，当前${THEME_LABELS[valid]}`);
  }
  document.querySelectorAll('[data-theme-choice]').forEach(btn => {
    const active = btn.dataset.themeChoice === valid;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-pressed', String(active));
  });
}

function currentWorld() {
  return state.worlds[state.activeWorldId];
}

function getActiveConnection(forTask = 'author') {
  const id = forTask === 'planner' ? state.plannerConnectionId : state.authorConnectionId;
  return state.connections.find(c => c.id === id) || state.connections[0];
}

function showToast(message, tone = 'canon') {
  const item = document.createElement('div');
  item.className = 'toast-item';
  item.innerHTML = `<span class="status-dot ${tone}"></span><span>${escapeHtml(message)}</span>`;
  el.toastStack.appendChild(item);
  setTimeout(() => {
    item.style.opacity = '0';
    item.style.transition = 'opacity 180ms ease';
    setTimeout(() => item.remove(), 200);
  }, 3200);
}

function escapeHtml(str) {
  return String(str ?? '')
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;');
}

/* ================= TOPBAR & GLOBAL SHELL ================= */

function renderDemoProvider() {
  const conn = getActiveConnection(state.composerMode === 'simulate' ? 'planner' : 'author');
  if (state.offlineMode) {
    el.providerDot.className = 'status-dot muted';
    el.providerLabel.textContent = '离线';
    if (el.composerBilling) el.composerBilling.innerHTML = `<span class="status-dot muted"></span><span>本地离线</span>`;
  } else if (state.quotaPaused) {
    el.providerDot.className = 'status-dot danger';
    el.providerLabel.textContent = '已暂停';
    if (el.composerBilling) el.composerBilling.innerHTML = `<span class="status-dot danger"></span><span>额度到限 · 已暂停</span>`;
  } else {
    el.providerDot.className = `status-dot ${conn.kind === 'antigravity' ? 'canon' : 'trial'}`;
    el.providerLabel.textContent = conn.kind === 'antigravity'
      ? 'agy'
      : conn.kind === 'chatgpt-plan' ? 'ChatGPT' : 'OpenAI';
    if (el.composerBilling) {
      el.composerBilling.innerHTML = `<span class="status-dot ${conn.kind === 'antigravity' ? 'canon' : 'trial'}"></span><span>${escapeHtml(el.providerLabel.textContent)}</span>`;
    }
  }
}

function renderTopbar() {
  const w = currentWorld();
  el.worldName.textContent = w.name;
  if (el.msSubtitle) el.msSubtitle.textContent = w.subtitle;

  const branchObj = w.branches.find(b => b.id === w.activeBranch) || w.branches[0];
  if (el.msCursorMeta) {
    el.msCursorMeta.textContent = `当前分支 ${branchObj.headRev} · 第 ${w.activeTick} ${w.tickUnit} · 模型 ${w.modelVersion}`;
  }

  // Perspective Switcher
  el.perspectiveSwitcher.innerHTML = w.perspectives.map(p => {
    const active = w.perspective === p.id;
    const isChar = p.id !== 'author';
    const shortLabel = p.id === 'author' ? '客观' : p.label.replace(/（.*?）/, '');
    return `<button type="button" class="perspective-btn ${active ? 'active' : ''} ${isChar ? 'is-character' : ''}" data-perspective="${p.id}" aria-pressed="${active}" title="切换至${escapeHtml(p.label)}视角">${escapeHtml(shortLabel)}</button>`;
  }).join('');

  // View Tabs (clean labels, shortcut in tooltip)
  el.viewTabs.innerHTML = VIEWS.map(v => {
    const selected = state.activeView === v.id;
    return `<button type="button" class="view-tab" role="tab" aria-selected="${selected}" tabindex="${selected ? '0' : '-1'}" data-view="${v.id}" title="${v.fullLabel}（快捷键 ${v.key}）">
      <span>${v.label}</span>
    </button>`;
  }).join('');

  // Cursor Pill
  const isTrial = branchObj.mode === 'trial';
  el.cursorPill.className = `cursor-pill mono ${isTrial ? 'is-trial' : 'is-canon'}`;
  const maxTick = Math.max(...w.branches.map(b => b.tick), 1);
  el.cursorPill.innerHTML = `
    <span class="status-dot ${isTrial ? 'trial' : 'muted'}"></span>
    <span>${isTrial ? '试演' : '正史'} ${escapeHtml(branchObj.headRev)} · 第 ${w.activeTick} ${w.tickUnit}</span>
    <button type="button" class="tick-step-btn" data-step="-1" ${w.activeTick <= 0 ? 'disabled' : ''} aria-label="上一世界时刻">‹</button>
    <button type="button" class="tick-step-btn" data-step="1" ${w.activeTick >= maxTick ? 'disabled' : ''} aria-label="下一世界时刻">›</button>
  `;

  if (!desktopPreview) renderDemoProvider();

  // Perspective Restricted Banner
  if (w.perspective !== 'author') {
    const pObj = w.perspectives.find(p => p.id === w.perspective);
    el.perspectiveBannerSlot.innerHTML = `
      <div class="perspective-banner" role="status">
        <div class="flex-row">
          <span class="status-dot belief"></span>
          <span><strong>受限视角投影 · ${escapeHtml(pObj?.label || '')}</strong>：已隐藏无权查看的客观事实与派生计数，仅展示该角色可见信息与自身信念。</span>
        </div>
        <button type="button" class="btn-ob btn-ob-ghost" style="padding: 3px 9px;" id="btn-return-author">返回作者客观视角</button>
      </div>
    `;
    document.getElementById('btn-return-author')?.addEventListener('click', () => {
      w.perspective = 'author';
      renderAll();
    });
  } else {
    el.perspectiveBannerSlot.innerHTML = '';
  }

  // Drawer toggle visual state
  syncDrawerChrome();
}

function syncDrawerChrome() {
  el.provenanceDrawer.classList.toggle('collapsed', !state.drawerOpen);
  el.btnToggleDrawer.classList.toggle('active', state.drawerOpen);
  el.btnToggleDrawer.setAttribute('aria-pressed', String(state.drawerOpen));
  requestAnimationFrame(fitGraph);
}

/* ================= LEFT PANE: CHRONICLE MANUSCRIPT ================= */

function renderManuscript() {
  const w = currentWorld();
  const branchObj = w.branches.find(b => b.id === w.activeBranch) || w.branches[0];
  const isTrial = branchObj.mode === 'trial';

  // Quick prompts: hidden by default unless toggled or empty world
  const showPrompts = w.turns.length === 0 || state.showQuickPrompts;
  el.quickPrompts.classList.toggle('hidden', !showPrompts);
  el.quickPrompts.innerHTML = w.quickPrompts.map((text, idx) =>
    `<button type="button" class="quick-prompt-chip" data-quick-prompt="${idx}">${escapeHtml(text)}</button>`
  ).join('');
  if (el.btnTogglePrompts) {
    el.btnTogglePrompts.setAttribute('aria-expanded', String(showPrompts));
    el.btnTogglePrompts.textContent = showPrompts ? '· 收起示例 ▴' : '· 示例 ▾';
  }

  if (w.turns.length === 0) {
    el.manuscriptFeed.innerHTML = `
      <div class="manuscript-folio">
        <span class="mono">第 0 ${w.tickUnit} · 空白手稿</span>
        <span>审批先于落库</span>
      </div>
      <div class="turn-block">
        <h1 class="chronicle-title">开始书写你的新世界</h1>
        <p class="turn-narrative">直接用自然语言描述角色、关系、资源或世界规律。所有提取的变更都会先以虚线校样呈现，经你勾定落墨后才会写入正史。</p>
        <div class="source-quote">
          <div class="source-quote-ref"><span>书写示例</span></div>
          <p class="source-quote-text">「林是钟表行会的成员。他有 40 日可交易寿命，行会有 10 日，却相信林还有 100 日。试演一下明天林向行会支付 12 日的结果。」</p>
        </div>
      </div>
    `;
    return;
  }

  // Fold earlier committed turns under the folio header unless expanded
  const archivedTurns = w.turns.slice(0, -1).filter(t => t.proposal?.status === 'committed');
  const visibleTurns = state.showArchivedTurns
    ? w.turns
    : w.turns.filter(t => !archivedTurns.includes(t));

  const folioHtml = `
    <div class="manuscript-folio">
      <span class="mono">第 ${w.activeTick} ${w.tickUnit} · ${isTrial ? '试演支线' : '正史 ' + escapeHtml(branchObj.headRev)}</span>
      ${archivedTurns.length > 0 ? `
        <button type="button" class="folio-archive-toggle" id="btn-toggle-archive">
          ${state.showArchivedTurns ? '收起已归档手稿 ▴' : `已归档 ${archivedTurns.length} 篇 ▾`}
        </button>
      ` : `<span>审批先于落库</span>`}
    </div>
  `;

  el.manuscriptFeed.innerHTML = folioHtml + visibleTurns.map(turn => {
    const p = turn.proposal;
    const statusBadge = !p ? '' : (
      p.status === 'committed' ? `<span class="badge badge-ms-canon">已落墨</span>` :
      p.status === 'rejected' ? `<span class="badge badge-ms-neutral">已舍弃</span>` :
      p.status === 'stale' ? `<span class="badge badge-ms-danger">基线已过期</span>` :
      `<span class="badge badge-ms-trial">待定稿</span>`
    );

    const isCollapsedCommitted = p && p.status === 'committed' && !state.expandedCommittedProposals[p.id];

    const proposalHtml = !p ? '' : isCollapsedCommitted ? `
      <button type="button" class="proposal-committed-summary" data-toggle-committed="${p.id}">
        <span class="flex-row">
          <span class="badge badge-ms-canon">已落墨</span>
          <span>${escapeHtml(p.title)}（${p.edits.length} 项）</span>
        </span>
        <span class="mono" style="font-size:11px;">展开 ▾</span>
      </button>
    ` : `
      <div class="proposal-sheet status-${p.status}" data-proposal-id="${p.id}">
        <div class="proposal-header">
          <div class="flex-row">
            <span class="status-dot ${p.status === 'pending' ? 'trial' : p.status === 'stale' ? 'danger' : 'muted'}"></span>
            <div class="proposal-title">${escapeHtml(p.title)}</div>
          </div>
          <div class="flex-row">
            ${statusBadge}
            ${p.status === 'committed' ? `<button type="button" class="btn-ms btn-ms-ghost" style="padding:2px 7px;font-size:11px;" data-toggle-committed="${p.id}">收起</button>` : ''}
          </div>
        </div>
        <div class="proposal-rows">
          ${p.edits.map(ed => `
            <label class="proposal-row">
              <input type="checkbox" data-prop="${p.id}" data-edit="${ed.id}" ${ed.checked ? 'checked' : ''} ${p.status !== 'pending' ? 'disabled' : ''} />
              <div class="proposal-row-main">
                <div class="proposal-row-label">
                  <span>${escapeHtml(ed.label)}</span>
                  ${ed.basis === 'inferred' ? `<span class="badge badge-ms-inferred">推测</span>` : ''}
                </div>
                <div class="proposal-row-evidence">${escapeHtml(ed.evidence)}</div>
              </div>
              <div class="proposal-row-delta">${escapeHtml(ed.delta)}</div>
            </label>
          `).join('')}
        </div>
        ${turn.quote ? `
          <details class="evidence-fold">
            <summary>
              <span>查看原文依据</span>
              <span class="mono" style="font-size:11px;">${escapeHtml(turn.quoteRef || '溯源')} ▾</span>
            </summary>
            <p class="evidence-fold-body">${escapeHtml(turn.quote)}</p>
          </details>
        ` : ''}
        ${p.diagnostic ? `
          <div class="proposal-diagnostic">
            <strong class="mono">${escapeHtml(p.diagnostic.code)}</strong>
            <span>${escapeHtml(p.diagnostic.message)}</span>
          </div>
        ` : ''}
        ${p.status === 'pending' ? `
          <div class="proposal-actions">
            <button type="button" class="btn-ms btn-ms-primary" data-action="commit" data-prop="${p.id}">确认落墨至正史</button>
            <button type="button" class="btn-ms btn-ms-amber" data-action="simulate" data-prop="${p.id}">保留试演</button>
            <button type="button" class="btn-ms btn-ms-ghost" data-action="reject" data-prop="${p.id}">舍弃</button>
          </div>
        ` : p.status === 'stale' ? `
          <div class="proposal-actions">
            <button type="button" class="btn-ms btn-ms-primary" data-action="repreview" data-prop="${p.id}">按最新正史重算</button>
            <button type="button" class="btn-ms btn-ms-ghost" data-action="reject" data-prop="${p.id}">舍弃旧稿</button>
          </div>
        ` : ''}
      </div>
    `;

    return `
      <article class="turn-block">
        <h2 class="chronicle-title">${escapeHtml(turn.title.replace(/^回合\s*\d+\s*·\s*/, ''))}</h2>
        <p class="turn-narrative">${escapeHtml(turn.narrative)}</p>
        ${!p && turn.quote ? `
          <div class="source-quote">
            <div class="source-quote-ref"><span>${escapeHtml(turn.quoteRef || '原文依据')}</span></div>
            <p class="source-quote-text">${escapeHtml(turn.quote)}</p>
          </div>
        ` : ''}
        ${proposalHtml}
      </article>
    `;
  }).join('');

  document.getElementById('btn-toggle-archive')?.addEventListener('click', () => {
    state.showArchivedTurns = !state.showArchivedTurns;
    renderManuscript();
  });
}

/* ================= RIGHT PANE: FIVE OBSERVATORY VIEWS ================= */

function isFieldVisible(node, world) {
  if (world.perspective === 'author') return true;
  if (!node.privateTo) return true;
  return node.privateTo.includes(world.perspective);
}

function getDisplayFacts(node, world) {
  const isTrial = world.activeBranch !== 'canon' && world.activeTick >= 1;
  return isTrial && Object.keys(node.trialFacts || {}).length > 0 ? node.trialFacts : node.canonFacts;
}

function renderObservatory() {
  const w = currentWorld();

  if (w.nodes.length === 0 && state.activeView === 'graph') {
    el.observatoryStage.innerHTML = `
      <div class="empty-observatory">
        <svg width="46" height="46" viewBox="0 0 48 48" fill="none" aria-hidden="true" style="opacity:0.65;">
          <circle cx="24" cy="24" r="19" stroke="currentColor" stroke-width="1.2" stroke-dasharray="3 4"/>
          <circle cx="24" cy="24" r="11" stroke="currentColor" stroke-width="1.2"/>
          <circle cx="24" cy="24" r="3" fill="var(--canon-dark)"/>
        </svg>
        <div>
          <h2 class="subview-title" style="margin-bottom:6px;">世界尚未落下第一个锚点</h2>
          <p class="subview-desc">空模型可直接通过自然语言对话渐进扩展，或从官方模板载入完整的 WDL 0.2 规律体系。</p>
        </div>
        <div class="empty-paths">
          <button type="button" class="empty-path-btn" id="empty-open-templates">
            <span class="badge badge-ob-canon" style="width:fit-content;">推荐路径</span>
            <strong style="font-size:13px;">载入官方模板</strong>
            <span class="text-muted-ob">时间集市、最后的记忆、弑神之剑</span>
          </button>
          <button type="button" class="empty-path-btn" id="empty-focus-chat">
            <span class="badge badge-ob-trial" style="width:fit-content;">对话建档</span>
            <strong style="font-size:13px;">自然语言创建实体</strong>
            <span class="text-muted-ob">在左侧描述角色与规则，预览后提交</span>
          </button>
          <button type="button" class="empty-path-btn" id="empty-manual-node">
            <span class="badge badge-ob-neutral" style="width:fit-content;">离线本地</span>
            <strong style="font-size:13px;">手工创建首个实体</strong>
            <span class="text-muted-ob">断网可用，直接写入正史 r1</span>
          </button>
        </div>
      </div>
    `;
    document.getElementById('empty-open-templates')?.addEventListener('click', openWorldsDialog);
    document.getElementById('empty-focus-chat')?.addEventListener('click', () => el.composerInput.focus());
    document.getElementById('empty-manual-node')?.addEventListener('click', createManualEntity);
    return;
  }

  switch (state.activeView) {
    case 'graph':
      renderGraphView(w);
      break;
    case 'rules':
      renderRulesView(w);
      break;
    case 'timeline':
      renderTimelineView(w);
      break;
    case 'wiki':
      renderWikiView(w);
      break;
    case 'compare':
      renderCompareView(w);
      break;
  }
}

/* View 1: Relationship Graph */
// Keep the example graph visible when the drawer or split changes size.
function fitGraph() {
  const stage = document.getElementById('graph-stage');
  if (!stage) return;
  const viewport = stage.parentElement;
  if (!viewport || viewport.clientWidth === 0) return;
  const nodes = [...stage.querySelectorAll('.graph-node')];
  const width = Math.max(610, ...nodes.map(n => n.offsetLeft + n.offsetWidth + 24));
  const height = Math.max(480, ...nodes.map(n => n.offsetTop + n.offsetHeight + 24));
  const scale = Math.min(1, viewport.clientWidth / width, (viewport.clientHeight - 74) / height) * state.graphZoom;
  const x = (viewport.clientWidth - width * scale) / 2;
  const y = Math.max(24, (viewport.clientHeight - height * scale) / 2 - 16);
  stage.style.transform = `translate(${x}px, ${y}px) scale(${scale})`;
}

function renderGraphView(w) {
  const isTrialView = w.activeBranch !== 'canon' && w.activeTick >= 1;
  const visibleNodes = w.nodes.filter(n => !n.onlyInBranch || (isTrialView && n.onlyInBranch === w.activeBranch));
  const visibleEdges = w.edges.filter(e => !e.onlyInBranch || (isTrialView && e.onlyInBranch === w.activeBranch));

  el.observatoryStage.innerHTML = `
    <div class="graph-viewport" id="graph-viewport">
      <!-- Subtle Astrolabe Background -->
      <svg class="astrolabe-bg" viewBox="0 0 900 560" preserveAspectRatio="xMidYMid slice" aria-hidden="true">
        <g stroke="var(--ob-astrolabe-stroke)" fill="none" stroke-width="0.9">
          <circle cx="430" cy="250" r="130"/>
          <circle cx="430" cy="250" r="225" stroke-dasharray="4 6"/>
          <circle cx="430" cy="250" r="320" stroke-opacity="0.5"/>
          <line x1="40" y1="250" x2="840" y2="250" stroke-opacity="0.55"/>
          <line x1="430" y1="15" x2="430" y2="520" stroke-opacity="0.55"/>
          <line x1="210" y1="30" x2="650" y2="470" stroke-opacity="0.35"/>
        </g>
      </svg>

      <div class="graph-stage" id="graph-stage" style="transform: scale(${state.graphZoom});">
        <svg class="graph-edges-svg" id="graph-edges-svg">
          <defs>
            <marker id="arrow-canon" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--ob-edge-canon)"/>
            </marker>
            <marker id="arrow-trial" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
              <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--trial-dark)"/>
            </marker>
          </defs>
          ${renderEdgesSvg(visibleNodes, visibleEdges)}
        </svg>

        ${visibleNodes.map(n => renderGraphNodeHtml(n, w, isTrialView)).join('')}
      </div>

      <div class="graph-toolbar">
        <button type="button" class="btn-ob btn-ob-ghost" style="padding:3px 7px;" id="btn-zoom-out" aria-label="缩小图谱">−</button>
        <span class="mono" style="font-size:11.5px;padding:0 4px;color:var(--ob-text-secondary);">${Math.round(state.graphZoom * 100)}%</span>
        <button type="button" class="btn-ob btn-ob-ghost" style="padding:3px 7px;" id="btn-zoom-in" aria-label="放大图谱">+</button>
        <button type="button" class="btn-ob btn-ob-ghost" style="padding:3px 8px;" id="btn-zoom-reset">居中</button>
        <span class="toolbar-sep" aria-hidden="true"></span>
        <button type="button" class="btn-ob btn-ob-ghost" style="padding:3px 9px;" id="btn-canvas-add-entity">+ 实体</button>
        <button type="button" class="btn-ob ${state.connectMode ? 'btn-ob-amber' : 'btn-ob-ghost'}" style="padding:3px 9px;" id="btn-connect-mode">
          ${state.connectMode ? (state.connectSourceId ? '点选目标…' : '点选起点…') : '+ 连线'}
        </button>
        <span class="toolbar-sep" aria-hidden="true"></span>
        <div class="legend-wrap">
          <button type="button" class="btn-ob btn-ob-ghost" style="padding:3px 7px;" aria-label="查看图谱图例">?</button>
          <div class="legend-popover" role="tooltip">
            <span class="legend-item"><span class="status-dot muted"></span>实线 · 正史客观</span>
            <span class="legend-item"><span class="status-dot trial"></span>虚线 · 试演 / 待定稿</span>
            <span class="legend-item"><span class="status-dot belief"></span>便签 · 角色信念</span>
          </div>
        </div>
      </div>
      ${!state.drawerOpen ? `<div class="canvas-hint">点击节点查看属性与溯源</div>` : ''}
    </div>
  `;

  fitGraph();
  bindGraphInteractions(w);
}

function renderEdgesSvg(nodes, edges) {
  const byId = Object.fromEntries(nodes.map(n => [n.id, n]));
  return edges.map(edge => {
    const a = byId[edge.from];
    const b = byId[edge.to];
    if (!a || !b) return '';

    const aW = 196;
    const aH = a.kind === 'event' ? 90 : 80;
    const bW = 196;
    const bH = b.kind === 'event' ? 90 : 80;

    const ax = a.x + aW / 2;
    const ay = a.y + aH / 2;
    const bx = b.x + bW / 2;
    const by = b.y + bH / 2;

    const dx = bx - ax;
    const dy = by - ay;
    const isHorizontal = Math.abs(dx) > Math.abs(dy) * 1.45;

    let startX, startY, endX, endY, ctrlX, ctrlY, labelX, labelY;
    if (isHorizontal) {
      startX = dx > 0 ? a.x + aW : a.x;
      startY = ay - 6;
      endX = dx > 0 ? b.x - 4 : b.x + bW + 4;
      endY = by - 6;
      ctrlX = (startX + endX) / 2;
      ctrlY = startY - 14;
      labelX = ctrlX;
      labelY = startY - 12;
    } else {
      startX = ax;
      startY = dy > 0 ? a.y + aH + 2 : a.y - 2;
      endX = bx;
      endY = dy > 0 ? b.y - 5 : b.y + bH + 5;
      ctrlX = (startX + endX) / 2;
      ctrlY = (startY + endY) / 2;
      labelX = ctrlX;
      labelY = ctrlY;
    }

    const stroke = edge.style === 'trial' ? 'var(--trial-dark)' : 'var(--ob-edge-canon)';
    const dash = edge.isDraft || edge.style === 'trial' ? 'stroke-dasharray="4 3"' : '';
    const drawClass = edge.isDraft ? 'class="edge-path-draw"' : '';
    const marker = edge.style === 'trial' ? 'url(#arrow-trial)' : 'url(#arrow-canon)';
    const labelW = Math.max(66, edge.label.length * 10 + 18);

    return `
      <g>
        <path ${drawClass} d="M ${startX} ${startY} Q ${ctrlX} ${ctrlY} ${endX} ${endY}" fill="none" stroke="${stroke}" stroke-width="${edge.style === 'trial' ? 1.55 : 1.3}" ${dash} marker-end="${marker}"/>
        <rect x="${labelX - labelW / 2}" y="${labelY - 11}" width="${labelW}" height="22" rx="4" fill="var(--ob-surface)" stroke="${edge.style === 'trial' ? 'var(--trial-dark-border)' : 'var(--ob-border)'}" stroke-width="1"/>
        <text x="${labelX}" y="${labelY + 4}" text-anchor="middle" fill="${edge.style === 'trial' ? 'var(--trial-dark)' : 'var(--ob-text-secondary)'}" font-size="11.5" font-family="var(--font-sans)">${escapeHtml(edge.label)}</text>
      </g>
    `;
  }).join('');
}

function renderGraphNodeHtml(n, w, isTrialView) {
  const selected = state.selectedNodeId === n.id;
  const facts = getDisplayFacts(n, w);
  const canSeeObjective = isFieldVisible(n, w);
  const isFaded = isTrialView && n.fadedInTrial;
  const connectMark = state.connectSourceId === n.id ? 'border-color: var(--trial-dark);' : '';

  // Distill canvas node metrics: show core & changed facts only (full fields in drawer on click)
  const allEntries = Object.entries(facts);
  const coreEntries = allEntries.filter(([k]) =>
    CORE_CANVAS_KEYS.has(k) || (isTrialView && n.changedKeys?.includes(k))
  );
  const displayEntries = (coreEntries.length > 0 ? coreEntries : allEntries).slice(0, 2);

  const metricsHtml = displayEntries.map(([k, val]) => {
    const canonVal = n.canonFacts?.[k];
    const changed = isTrialView && n.changedKeys?.includes(k) && canonVal && canonVal !== val;
    const cleanVal = String(val).replace(/\s*(true|false)$/i, '').replace(/（派生）/, '');
    const cleanCanon = canonVal ? String(canonVal).replace(/\s*(true|false)$/i, '').replace(/（派生）/, '') : '';

    let displayVal = escapeHtml(cleanVal);
    let valClass = 'node-metric-val';

    if (!canSeeObjective && (k === 'timeCredit' || k === 'present' || k === 'power')) {
      displayVal = '未知（受限）';
      valClass += ' masked';
    } else if (changed) {
      displayVal = `${escapeHtml(cleanCanon)} → ${escapeHtml(cleanVal)}`;
      valClass += ' changed';
    }

    return `
      <div class="node-metric-row">
        <span class="node-metric-key">${escapeHtml(FIELD_LABELS[k] || k)}</span>
        <span class="${valClass}">${displayVal}</span>
      </div>
    `;
  }).join('');

  // Show belief chip if any belief exists and is relevant to current perspective
  const visibleBeliefs = (n.beliefs || []).filter(b =>
    w.perspective === 'author' || b.holderId === w.perspective
  );
  const beliefChip = visibleBeliefs.length > 0 ? `
    <button type="button" class="node-belief-chip" data-select-node="${n.id}" title="点击查看角色信念与客观真相差异">
      <span class="status-dot belief"></span>
      <span>${escapeHtml(visibleBeliefs[0].holderName)}以为：${escapeHtml(visibleBeliefs[0].value)}</span>
    </button>
  ` : '';

  const shortType = n.isDraft ? '待定稿' : n.kind === 'event' ? '试演事件' : n.type.split(' · ')[0];
  const shortName = n.name.replace(/\s*·\s*e\d+$/, '');

  return `
    <div
      class="graph-node ${selected ? 'selected' : ''} ${n.kind === 'event' ? 'is-event' : ''} ${n.isDraft ? 'is-draft' : ''} ${isFaded ? 'is-faded' : ''}"
      data-node-id="${n.id}"
      style="left:${n.x}px; top:${n.y}px; ${connectMark}"
      tabindex="0"
      role="button"
      aria-label="实体节点 ${escapeHtml(n.name)}"
    >
      <div class="node-top">
        <span class="node-name">${escapeHtml(shortName)}</span>
        <span class="node-type" style="margin:0;">${escapeHtml(shortType)}</span>
      </div>
      <div class="node-metrics">${metricsHtml}</div>
      ${beliefChip}
    </div>
  `;
}

function bindGraphInteractions(w) {
  document.getElementById('btn-zoom-in')?.addEventListener('click', () => {
    state.graphZoom = Math.min(1.4, Number((state.graphZoom + 0.1).toFixed(2)));
    renderObservatory();
  });
  document.getElementById('btn-zoom-out')?.addEventListener('click', () => {
    state.graphZoom = Math.max(0.7, Number((state.graphZoom - 0.1).toFixed(2)));
    renderObservatory();
  });
  document.getElementById('btn-zoom-reset')?.addEventListener('click', () => {
    state.graphZoom = 1;
    renderObservatory();
  });
  document.getElementById('btn-canvas-add-entity')?.addEventListener('click', createManualEntity);
  document.getElementById('btn-connect-mode')?.addEventListener('click', () => {
    state.connectMode = !state.connectMode;
    state.connectSourceId = null;
    renderObservatory();
  });
  document.getElementById('graph-viewport')?.addEventListener('click', (e) => {
    if (e.target.closest('.graph-node') || e.target.closest('.graph-toolbar')) return;
    if (state.drawerOpen) {
      state.drawerOpen = false;
      syncDrawerChrome();
    }
  });

  // Draggable & clickable nodes
  const nodeEls = el.observatoryStage.querySelectorAll('.graph-node');
  nodeEls.forEach(nodeEl => {
    const id = nodeEl.dataset.nodeId;
    const node = w.nodes.find(n => n.id === id);
    if (!node) return;

    nodeEl.addEventListener('keydown', (e) => {
      if (e.key !== 'Enter' && e.key !== ' ') return;
      e.preventDefault();
      state.selectedNodeId = id;
      state.drawerOpen = true;
      renderTopbar();
      renderProvenanceDrawer();
      nodeEls.forEach(item => item.classList.toggle('selected', item === nodeEl));
    });
    nodeEl.addEventListener('pointerdown', (e) => {
      if (e.button !== 0) return;
      if (e.target.closest('.node-belief-chip')) {
        e.stopPropagation();
        state.selectedNodeId = id;
        state.drawerOpen = true;
        syncDrawerChrome();
        renderProvenanceDrawer();
        nodeEls.forEach(item => item.classList.toggle('selected', item === nodeEl));
        return;
      }

      // Connect mode creates relation proposal
      if (state.connectMode) {
        e.stopPropagation();
        if (!state.connectSourceId) {
          state.connectSourceId = id;
          showToast(`已选起点「${node.name}」，请点击目标实体生成关系提案`, 'trial');
          renderObservatory();
        } else if (state.connectSourceId !== id) {
          proposeRelationBetween(state.connectSourceId, id);
          state.connectMode = false;
          state.connectSourceId = null;
          renderAll();
        }
        return;
      }

      const stage = document.getElementById('graph-stage');
      const scale = stage.getBoundingClientRect().width / stage.offsetWidth;
      const startX = e.clientX;
      const startY = e.clientY;
      const origX = node.x;
      const origY = node.y;
      let moved = false;

      nodeEl.setPointerCapture(e.pointerId);
      nodeEl.classList.add('dragging');

      const onMove = (ev) => {
        const dx = (ev.clientX - startX) / scale;
        const dy = (ev.clientY - startY) / scale;
        if (Math.hypot(dx, dy) > 3) moved = true;
        node.x = Math.max(16, Math.round(origX + dx));
        node.y = Math.max(48, Math.round(origY + dy));
        nodeEl.style.left = `${node.x}px`;
        nodeEl.style.top = `${node.y}px`;
        const svg = document.getElementById('graph-edges-svg');
        if (svg) {
          const isTrialView = w.activeBranch !== 'canon' && w.activeTick >= 1;
          const vNodes = w.nodes.filter(n => !n.onlyInBranch || (isTrialView && n.onlyInBranch === w.activeBranch));
          const vEdges = w.edges.filter(ed => !ed.onlyInBranch || (isTrialView && ed.onlyInBranch === w.activeBranch));
          const defs = svg.querySelector('defs')?.outerHTML || '';
          svg.innerHTML = defs + renderEdgesSvg(vNodes, vEdges);
        }
      };

      const onUp = () => {
        nodeEl.classList.remove('dragging');
        nodeEl.removeEventListener('pointermove', onMove);
        nodeEl.removeEventListener('pointerup', onUp);
        state.selectedNodeId = id;
        state.drawerOpen = true;
        renderTopbar();
        renderProvenanceDrawer();
        if (!moved) {
          el.observatoryStage.querySelectorAll('.graph-node').forEach(elN =>
            elN.classList.toggle('selected', elN.dataset.nodeId === id)
          );
        }
      };

      nodeEl.addEventListener('pointermove', onMove);
      nodeEl.addEventListener('pointerup', onUp);
    });
  });
}

/* View 2: WDL Rule Dependency Graph & Interactive Counterexample Sandbox */
function renderRulesView(w) {
  const r = w.rules;
  const activeOptId = state.activeSandboxByWorld[w.id] || r.sandboxOptions?.[0]?.id;
  const activeOpt = r.sandboxOptions?.find(o => o.id === activeOptId) || r.sandboxOptions?.[0];

  const toneColors = {
    canon: { stroke: 'var(--canon-dark)' },
    trial: { stroke: 'var(--trial-dark)' },
    belief: { stroke: 'var(--belief-dark)' },
    danger: { stroke: 'var(--danger-dark)' }
  };

  const flowMap = Object.fromEntries((r.flowNodes || []).map(fn => [fn.id, fn]));

  const diagramSvg = r.flowNodes?.length ? `
    <svg viewBox="0 0 820 285" style="width:100%;height:auto;display:block;background:var(--ob-bg);border-radius:var(--r-md);border:1px solid var(--ob-border);" aria-label="WDL 规则依赖图">
      <defs>
        <marker id="wdl-arrow" viewBox="0 0 10 10" refX="8" refY="5" markerWidth="6" markerHeight="6" orient="auto-start-reverse">
          <path d="M 0 1.5 L 9 5 L 0 8.5 z" fill="var(--ob-edge-canon)"/>
        </marker>
      </defs>
      ${(r.flowEdges || []).map(fe => {
        const a = flowMap[fe.from];
        const b = flowMap[fe.to];
        if (!a || !b) return '';
        const x1 = a.x + 216;
        const y1 = a.y + 34;
        const x2 = b.x;
        const y2 = b.y + 34;
        const mx = (x1 + x2) / 2;
        const my = (y1 + y2) / 2;
        return `
          <g>
            <path d="M ${x1} ${y1} C ${mx} ${y1}, ${mx} ${y2}, ${x2 - 4} ${y2}" fill="none" stroke="var(--ob-edge-canon)" stroke-width="1.5" marker-end="url(#wdl-arrow)"/>
            <rect x="${mx - 38}" y="${my - 11}" width="76" height="22" rx="4" fill="var(--ob-surface)" stroke="var(--ob-border)"/>
            <text x="${mx}" y="${my + 4}" text-anchor="middle" fill="var(--ob-text-secondary)" font-size="11.5" font-family="var(--font-sans)">${escapeHtml(fe.label)}</text>
          </g>
        `;
      }).join('')}
      ${r.flowNodes.map(fn => {
        const c = toneColors[fn.tone] || toneColors.canon;
        return `
          <g transform="translate(${fn.x}, ${fn.y})">
            <rect width="216" height="68" rx="8" fill="var(--ob-surface)" stroke="${c.stroke}" stroke-width="1.35"/>
            <circle cx="15" cy="23" r="3.5" fill="${c.stroke}"/>
            <text x="26" y="27" fill="var(--ob-text-primary)" font-size="12.5" font-weight="600" font-family="var(--font-sans)">${escapeHtml(fn.title)}</text>
            <text x="14" y="49" fill="var(--ob-text-secondary)" font-size="11.5" font-family="var(--font-mono)">${escapeHtml(fn.sub)}</text>
          </g>
        `;
      }).join('')}
    </svg>
  ` : `<div class="ob-panel text-muted-ob">当前空白世界尚未编译 WDL 规则。</div>`;

  const statusBadgeClass = activeOpt?.status === 'ok'
    ? 'badge-ob-canon'
    : activeOpt?.status === 'unknown' ? 'badge-ob-trial' : 'badge-ob-danger';

  el.observatoryStage.innerHTML = `
    <div class="subview-scroll">
      <div class="subview-head">
        <div>
          <h2 class="subview-title">WDL 0.2 规则依赖与编译结果</h2>
          <p class="subview-desc">${escapeHtml(r.authorSummary)}</p>
        </div>
        <div class="view-tabs" role="group" aria-label="规则展示方式">
          <button type="button" class="view-tab" aria-selected="${state.rulesDisplayMode === 'diagram'}" data-rules-mode="diagram">依赖图视图</button>
          <button type="button" class="view-tab" aria-selected="${state.rulesDisplayMode === 'author'}" data-rules-mode="author">作者可读解释</button>
        </div>
      </div>

      ${state.rulesDisplayMode === 'diagram' ? diagramSvg : `
        <div class="ob-panel" style="display:flex;flex-direction:column;gap:12px;">
          <div class="flex-between">
            <strong>自然语言还原与可执行边界</strong>
            <span class="badge badge-ob-canon mono">wdlVersion 0.2 · 已编译</span>
          </div>
          <p style="margin:0;color:var(--ob-text-secondary);line-height:1.65;">${escapeHtml(r.authorSummary)}</p>
          <div class="kv-row"><span class="kv-key">模型版本绑定</span><span class="kv-val">${escapeHtml(w.modelVersion)}（升级不回溯改变旧分支）</span></div>
          <div class="kv-row"><span class="kv-key">无优先级的平行规则语义</span><span class="kv-val">互斥效果直接报 E_CONFLICT，不靠顺序掩盖</span></div>
        </div>
      `}

      ${r.sandboxOptions?.length ? `
        <div class="ob-panel" style="display:flex;flex-direction:column;gap:14px;">
          <div class="flex-between">
            <strong>${escapeHtml(r.sandboxTitle)}</strong>
            <span class="badge badge-ob-neutral">规则示例 · 0 模型调用</span>
          </div>
          <div class="sandbox-controls">
            ${r.sandboxOptions.map(opt => `
              <button type="button" class="sandbox-option ${opt.id === activeOpt?.id ? 'active' : ''}" data-sandbox-opt="${opt.id}">
                ${escapeHtml(opt.label)}
              </button>
            `).join('')}
          </div>
          ${activeOpt ? `
            <div style="padding:12px 14px;border-radius:var(--r-md);background:var(--ob-bg);border:1px solid var(--ob-border);display:flex;flex-direction:column;gap:8px;">
              <div class="flex-between">
                <span class="badge ${statusBadgeClass} mono">${escapeHtml(activeOpt.code)}</span>
                <span class="text-muted-ob mono">单次内存预览 · 不改动分支</span>
              </div>
              <p style="margin:0;font-size:12.5px;line-height:1.6;color:var(--ob-text-primary);">${escapeHtml(activeOpt.detail)}</p>
            </div>
          ` : ''}
        </div>
      ` : ''}
    </div>
  `;

  el.observatoryStage.querySelectorAll('[data-rules-mode]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.rulesDisplayMode = btn.dataset.rulesMode;
      renderObservatory();
    });
  });
  el.observatoryStage.querySelectorAll('[data-sandbox-opt]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.activeSandboxByWorld[w.id] = btn.dataset.sandboxOpt;
      renderObservatory();
    });
  });
}

/* View 3: Causal Timeline */
function renderTimelineView(w) {
  el.observatoryStage.innerHTML = `
    <div class="subview-scroll">
      <div class="subview-head">
        <div>
          <h2 class="subview-title">因果时间轴（Causal Timeline）</h2>
          <p class="subview-desc">显式区分「作者档案修订（不触发事件）」「根行动事件」与「规则触发后续事件」，严格按直接原因 ID（cause_id）追溯，不从时间相邻猜测因果。</p>
        </div>
        <span class="badge badge-ob-neutral mono">双时间轴：修订版本 rev × 世界时刻 tick</span>
      </div>

      <div class="causal-list">
        ${w.timelineEvents.length === 0 ? `<div class="ob-panel text-muted-ob">尚无已提交的事件或修订记录。</div>` : w.timelineEvents.map(ev => `
          <div class="causal-card ${ev.kind === 'triggered' ? 'is-triggered' : ''}">
            <div>
              <div class="mono" style="font-size:12px;font-weight:600;color:var(--ob-text-primary);">${escapeHtml(ev.tick)}</div>
              <div class="mono" style="font-size:11px;color:var(--ob-text-muted);">${escapeHtml(ev.rev)}</div>
            </div>
            <div style="display:flex;flex-direction:column;gap:5px;">
              <div class="flex-row" style="flex-wrap:wrap;">
                <strong style="font-size:13.5px;">${escapeHtml(ev.title)}</strong>
                <span class="badge ${ev.kind === 'revision' ? 'badge-ob-canon' : ev.kind === 'triggered' ? 'badge-ob-danger' : 'badge-ob-trial'}">
                  ${ev.kind === 'revision' ? '作者修订 · 不触发规则' : ev.kind === 'triggered' ? '规则触发后续事件' : '世界内根行动'}
                </span>
              </div>
              <div class="text-muted-ob">${escapeHtml(ev.summary)}</div>
              <div class="mono" style="font-size:11.5px;color:var(--ob-text-secondary);padding-top:4px;">变化：${escapeHtml(ev.diff)}</div>
            </div>
            <div class="mono" style="font-size:11px;color:var(--ob-text-muted);text-align:right;max-width:170px;">
              ${escapeHtml(ev.cause)}
            </div>
          </div>
        `).join('')}
      </div>
    </div>
  `;
}

/* View 4: Wiki & Epistemic Perspective Matrix */
function renderWikiView(w) {
  const isTrialView = w.activeBranch !== 'canon' && w.activeTick >= 1;
  const entityNodes = w.nodes.filter(n => n.kind === 'entity');

  el.observatoryStage.innerHTML = `
    <div class="subview-scroll">
      <div class="subview-head">
        <div>
          <h2 class="subview-title">百科档案与认知视角矩阵</h2>
          <p class="subview-desc">客观真相与角色信念分表存储。当前在顶部切换视角时，下方表格将实时执行可见性裁剪，杜绝跨视角信息泄露。</p>
        </div>
        <span class="badge ${w.perspective === 'author' ? 'badge-ob-canon' : 'badge-ob-belief'}">
          当前投影：${escapeHtml(w.perspectives.find(p => p.id === w.perspective)?.label || '作者客观')}
        </span>
      </div>

      <div class="ob-panel" style="padding:0;overflow:hidden;">
        <table class="ob-table">
          <thead>
            <tr>
              <th>实体</th>
              <th>类型</th>
              <th>客观基础事实（${isTrialView ? '试演' : '正史'}）</th>
              <th>角色信念与偏差</th>
              <th>派生有效值</th>
            </tr>
          </thead>
          <tbody>
            ${entityNodes.length === 0 ? `<tr><td colspan="5" class="text-muted-ob">暂无已建档实体</td></tr>` : entityNodes.map(n => {
              const visible = isFieldVisible(n, w);
              const facts = getDisplayFacts(n, w);
              const factsStr = visible
                ? Object.entries(facts).map(([k, v]) => `${k}: ${v}`).join(' · ')
                : '未知（当前角色视角不可见）';
              const beliefs = (n.beliefs || []).filter(b => w.perspective === 'author' || b.holderId === w.perspective);
              const beliefCell = beliefs.length > 0
                ? beliefs.map(b => `<span class="badge badge-ob-belief mono">${escapeHtml(b.holderName)}以为: ${escapeHtml(b.value)}</span>`).join(' ')
                : `<span class="text-muted-ob">无分歧信念</span>`;
              const derivedStr = visible
                ? Object.values(n.derived || {}).join(' · ')
                : '受视角裁剪（返回未知）';

              return `
                <tr data-wiki-select="${n.id}" style="cursor:pointer;">
                  <td class="col-nowrap"><button type="button" class="wiki-entity-btn" data-wiki-select="${n.id}">${escapeHtml(n.name)}</button></td>
                  <td class="text-muted-ob col-nowrap">${escapeHtml(n.type)}</td>
                  <td class="mono" style="color:${visible ? 'var(--ob-text-primary)' : 'var(--belief-dark)'};">${escapeHtml(factsStr)}</td>
                  <td>${beliefCell}</td>
                  <td class="text-muted-ob">${escapeHtml(derivedStr)}</td>
                </tr>
              `;
            }).join('')}
          </tbody>
        </table>
      </div>

      <div class="ob-panel" style="padding:0;overflow:hidden;">
        <div style="padding:12px 14px;border-bottom:1px solid var(--ob-border);font-weight:600;font-size:12.5px;">谓词基数与完整性承诺（Coverage）</div>
        <table class="ob-table">
          <thead>
            <tr><th>谓词</th><th>基数</th><th>完整性声明</th><th>推演说明</th></tr>
          </thead>
          <tbody>
            ${w.wikiCoverage.map(c => `
              <tr>
                <td class="mono col-nowrap">${escapeHtml(c.predicate)}</td>
                <td class="col-nowrap">${escapeHtml(c.cardinality)}</td>
                <td class="col-nowrap"><span class="badge badge-ob-neutral">${escapeHtml(c.coverage)}</span></td>
                <td class="text-muted-ob">${escapeHtml(c.note)}</td>
              </tr>
            `).join('')}
          </tbody>
        </table>
      </div>
    </div>
  `;

  el.observatoryStage.querySelectorAll('[data-wiki-select]').forEach(row => {
    row.addEventListener('click', () => {
      state.selectedNodeId = row.dataset.wikiSelect;
      state.drawerOpen = true;
      renderTopbar();
      renderProvenanceDrawer();
    });
  });
}

/* View 5: Branch Compare & Adoption */
function renderCompareView(w) {
  const canonBranch = w.branches.find(b => b.mode === 'canon');
  const trialBranch = w.branches.find(b => b.mode === 'trial');
  const entityNodes = w.nodes.filter(n => n.kind === 'entity');

  el.observatoryStage.innerHTML = `
    <div class="subview-scroll">
      <div class="subview-head">
        <div>
          <h2 class="subview-title">分支对照与正史采纳（Compare & Adopt）</h2>
          <p class="subview-desc">采纳不会直接拷贝试演余额，而是回溯所选根行动与依赖，按最新正史基线重新结算并生成待审批提案。</p>
        </div>
        <span class="badge badge-ob-neutral mono">共同祖先：${escapeHtml(w.compare.ancestor)}</span>
      </div>

      <div class="compare-grid">
        <div class="ob-panel">
          <div class="flex-between" style="margin-bottom:12px;">
            <span class="flex-row"><span class="status-dot canon"></span><strong>${escapeHtml(canonBranch?.name || '正史')}</strong></span>
            <span class="badge badge-ob-canon mono">${escapeHtml(canonBranch?.headRev || 'r0')} · 第 ${canonBranch?.tick ?? 0} ${w.tickUnit}</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${entityNodes.map(n => `
              <div class="kv-row">
                <span class="kv-key">${escapeHtml(n.name)}</span>
                <span class="kv-val">${escapeHtml(Object.values(n.canonFacts || {}).join(' · '))}</span>
              </div>
            `).join('')}
          </div>
        </div>

        <div class="ob-panel" style="border-color: var(--trial-dark-border);">
          <div class="flex-between" style="margin-bottom:12px;">
            <span class="flex-row"><span class="status-dot trial"></span><strong>${escapeHtml(trialBranch?.name || '尚无试演分支')}</strong></span>
            <span class="badge badge-ob-trial mono">${escapeHtml(trialBranch?.headRev || '—')} · 第 ${trialBranch?.tick ?? 0} ${w.tickUnit}</span>
          </div>
          <div style="display:flex;flex-direction:column;gap:8px;">
            ${entityNodes.map(n => `
              <div class="kv-row">
                <span class="kv-key">${escapeHtml(n.name)}</span>
                <span class="kv-val" style="color:${n.changedKeys?.length ? 'var(--trial-dark)' : 'var(--ob-text-primary)'};">
                  ${escapeHtml(Object.values(n.trialFacts || n.canonFacts || {}).join(' · '))}
                </span>
              </div>
            `).join('')}
          </div>
        </div>
      </div>

      <div class="ob-panel" style="display:flex;flex-direction:column;gap:12px;">
        <div class="flex-between">
          <strong>选取要采纳回正史的根行动（含自动重算后果）</strong>
          <button type="button" class="btn-ob btn-ob-amber" id="btn-adopt-generate" ${w.compare.rootActions.length === 0 ? 'disabled' : ''}>
            生成正史采纳提案 →
          </button>
        </div>
        ${w.compare.rootActions.length === 0 ? `<div class="text-muted-ob">当前无可采纳的试演根行动。</div>` : w.compare.rootActions.map(ra => `
          <label style="display:flex;gap:10px;align-items:flex-start;padding:10px 12px;border-radius:var(--r-md);background:var(--ob-bg);border:1px solid var(--ob-border);cursor:pointer;">
            <input type="checkbox" ${ra.checked ? 'checked' : ''} data-adopt-action="${ra.id}" style="margin-top:3px;accent-color:var(--trial-dark);" />
            <div style="display:flex;flex-direction:column;gap:4px;">
              <div class="mono" style="font-size:12.5px;color:var(--ob-text-primary);">${escapeHtml(ra.label)} <span class="badge badge-ob-trial">${escapeHtml(ra.tick)}</span></div>
              <div class="text-muted-ob">按当前正史重算后果：${escapeHtml(ra.consequences)}</div>
            </div>
          </label>
        `).join('')}
      </div>
    </div>
  `;

  document.getElementById('btn-adopt-generate')?.addEventListener('click', () => generateAdoptionProposal(w));
}

/* ================= RIGHT-EDGE PROVENANCE DRAWER ================= */

function renderProvenanceDrawer() {
  const w = currentWorld();
  const node = w.nodes.find(n => n.id === state.selectedNodeId) || w.nodes[0];

  if (!node) {
    el.provenanceDrawer.innerHTML = `
      <div class="drawer-header"><span class="drawer-title">事实溯源与属性检查</span></div>
      <div class="drawer-body text-muted-ob">选中图谱中的任意实体、关系或事件后，此处展示客观事实、角色信念差异与完整证据链。</div>
    `;
    return;
  }

  const visible = isFieldVisible(node, w);
  const facts = getDisplayFacts(node, w);
  const beliefs = (node.beliefs || []).filter(b => w.perspective === 'author' || b.holderId === w.perspective);

  el.provenanceDrawer.innerHTML = `
    <div class="drawer-header">
      <div>
        <div class="drawer-title">${escapeHtml(node.name)}</div>
        <div class="text-muted-ob" style="font-size:11px;">${escapeHtml(node.type)} · ID: <span class="mono">${escapeHtml(node.id)}</span></div>
      </div>
      <button type="button" class="icon-btn-dark" id="btn-close-drawer" aria-label="收起抽屉">✕</button>
    </div>

    <div class="drawer-body">
      <div class="drawer-section">
        <div class="drawer-section-title">
          <span>客观基础事实</span>
          <span class="status-dot ${visible ? 'muted' : 'belief'}"></span>
        </div>
        ${visible ? Object.entries(facts).map(([k, v]) => `
          <div class="kv-row">
            <span class="kv-key">${escapeHtml(FIELD_LABELS[k] || k)}</span>
            <span class="kv-val">${escapeHtml(v)}</span>
          </div>
        `).join('') : `<div class="badge badge-ob-belief">当前角色视角无权查看该客观事实（返回未知）</div>`}
      </div>

      ${node.derived && Object.keys(node.derived).length ? `
        <div class="drawer-section">
          <div class="drawer-section-title"><span>派生与引擎状态</span></div>
          ${visible ? Object.entries(node.derived).map(([k, v]) => `
            <div class="kv-row">
              <span class="kv-key">${escapeHtml(FIELD_LABELS[k] || k)}</span>
              <span class="kv-val" style="font-family:var(--font-sans);color:var(--ob-text-secondary);">${escapeHtml(v)}</span>
            </div>
          `).join('') : `<div class="text-muted-ob">基于受限视角，派生值不可推断。</div>`}
        </div>
      ` : ''}

      ${beliefs.length > 0 ? `
        <div class="drawer-section">
          <div class="drawer-section-title">
            <span>角色信念（独立认知层）</span>
            <span class="status-dot belief"></span>
          </div>
          ${beliefs.map(b => `
            <div style="padding:9px 10px;border-radius:var(--r-sm);background:var(--ob-bg);border:1px dashed var(--belief-dark-border);display:flex;flex-direction:column;gap:4px;">
              <div class="flex-between">
                <strong style="font-size:12px;color:var(--belief-dark);">${escapeHtml(b.holderName)}以为</strong>
                <span class="mono" style="font-size:12px;color:var(--ob-text-primary);">${escapeHtml(b.value)}</span>
              </div>
              ${w.perspective === 'author' ? `<div style="font-size:11px;color:var(--ob-text-primary);font-weight:500;">${escapeHtml(b.discrepancy)}</div>` : ''}
              <div style="font-size:11px;color:var(--ob-text-secondary);line-height:1.45;">${escapeHtml(b.reason)}</div>
            </div>
          `).join('')}
        </div>
      ` : ''}

      <div class="drawer-section">
        <div class="drawer-section-title"><span>因果与原文溯源链</span></div>
        ${visible ? `
          <div class="trace-list">
            ${(node.provenance || []).map(tr => `
              <div class="trace-item">
                <span class="trace-id">${escapeHtml(tr.id)}</span>
                <span class="trace-desc">${escapeHtml(tr.desc)}</span>
              </div>
            `).join('')}
          </div>
        ` : `<div class="badge badge-ob-belief" style="white-space:normal;line-height:1.45;">受限视角裁剪：涉及私有客观数值的因果与原文溯源已隐藏，切回「作者客观」可查看完整证据链。</div>`}
      </div>
    </div>
  `;

  document.getElementById('btn-close-drawer')?.addEventListener('click', () => {
    state.drawerOpen = false;
    syncDrawerChrome();
  });
}

/* ================= BOTTOM DUAL-TRACK TIMELINE RIBBON ================= */

function renderBottomTimeline() {
  const w = currentWorld();
  const canon = w.branches.find(b => b.mode === 'canon');
  const trial = w.branches.find(b => b.mode === 'trial');

  el.bottomTimeline.classList.toggle('collapsed', state.timelineCollapsed);

  const canonActive = w.activeBranch === 'canon';
  const trialActive = trial && w.activeBranch === trial.id;

  if (state.timelineCollapsed) {
    el.bottomTimeline.innerHTML = `
      <div class="timeline-ruler">
        <div class="ruler-track">
          <button type="button" class="ruler-node-btn ${canonActive ? 'active' : ''}" data-jump-branch="canon" data-jump-tick="${canon?.tick ?? 0}">
            <span class="status-dot muted"></span>
            <span>正史 ${escapeHtml(canon?.headRev || 'r0')} · 第 ${canon?.tick ?? 0} ${w.tickUnit}</span>
          </button>
          ${trial ? `
            <span class="ruler-line" aria-hidden="true"></span>
            <button type="button" class="ruler-node-btn ${trialActive ? 'active' : ''}" data-jump-branch="${trial.id}" data-jump-tick="${trial.tick}">
              <span class="status-dot trial"></span>
              <span>试演 ${escapeHtml(trial.headRev)} · 第 ${trial.tick} ${w.tickUnit}</span>
            </button>
          ` : ''}
        </div>
        <div class="flex-row">
          ${trial ? `<button type="button" class="btn-ob btn-ob-ghost" style="padding:3px 9px;" id="btn-ribbon-adopt">采纳至正史</button>` : ''}
          <button type="button" class="btn-ob btn-ob-ghost" style="padding:3px 8px;border-color:transparent;" id="btn-toggle-timeline">展开轨道 ▴</button>
        </div>
      </div>
    `;
    document.getElementById('btn-toggle-timeline')?.addEventListener('click', () => {
      state.timelineCollapsed = false;
      renderBottomTimeline();
    });
    document.getElementById('btn-ribbon-adopt')?.addEventListener('click', () => {
      state.activeView = 'compare';
      renderAll();
      showToast('已切换至分支对照视图，可勾选根行动生成正史采纳提案', 'trial');
    });
    el.bottomTimeline.querySelectorAll('[data-jump-branch]').forEach(g => {
      g.addEventListener('click', () => {
        w.activeBranch = g.dataset.jumpBranch;
        w.activeTick = Number(g.dataset.jumpTick);
        renderAll();
        showToast(`游标已切换至 ${w.activeBranch === 'canon' ? '正史' : '试演'} · 第 ${w.activeTick} ${w.tickUnit}`, w.activeBranch === 'canon' ? 'canon' : 'trial');
      });
    });
    return;
  }

  el.bottomTimeline.innerHTML = `
    <div class="timeline-ribbon-top">
      <div class="timeline-ribbon-title">
        <span>双轨因果时间轴</span>
        <span class="text-muted-ob" style="font-weight:400;">点击轨道节点可即时切换只读历史游标</span>
      </div>
      <div class="flex-row">
        ${trial ? `<button type="button" class="btn-ob btn-ob-ghost" style="padding:4px 10px;" id="btn-ribbon-adopt">采纳至正史</button>` : ''}
        <button type="button" class="icon-btn-dark" id="btn-toggle-timeline" title="收起时间轴" aria-label="收起时间轴">▾</button>
      </div>
    </div>

    <div class="timeline-tracks-wrap">
      <div class="track-labels">
        <span class="track-label-canon">正史 ${escapeHtml(canon?.headRev || 'r0')}</span>
        <span class="track-label-trial">${trial ? `试演 ${escapeHtml(trial.headRev)}` : '无试演分支'}</span>
      </div>

      <div class="track-svg-wrap">
        <svg viewBox="0 0 1000 62" preserveAspectRatio="none" style="width:100%;height:62px;display:block;" aria-hidden="true">
          <line x1="16" y1="18" x2="984" y2="18" stroke="var(--ob-border-strong)" stroke-width="1.8" vector-effect="non-scaling-stroke"/>
          ${trial ? `
            <path d="M 180 18 C 235 18, 255 46, 325 46 L 984 46" fill="none" stroke="var(--trial-dark)" stroke-width="1.8" stroke-opacity="0.72" vector-effect="non-scaling-stroke"/>
          ` : ''}
        </svg>

        <button type="button" class="track-node-btn ${canonActive ? 'active-canon' : ''}" style="left:18%; top:18px; color:var(--ob-text-primary);" data-jump-branch="canon" data-jump-tick="${canon?.tick ?? 0}">
          <span class="track-node-dot" style="border-color:var(--ob-text-secondary);"></span>
          <span>第 ${canon?.tick ?? 0} ${w.tickUnit} · 正史基线</span>
        </button>

        ${trial ? `
          <button type="button" class="track-node-btn ${trialActive ? 'active-trial' : ''}" style="left:54%; top:46px; color:${trialActive ? 'var(--ob-text-primary)' : 'var(--trial-dark)'};" data-jump-branch="${trial.id}" data-jump-tick="${trial.tick}">
            <span class="track-node-dot" style="border-color:var(--trial-dark);"></span>
            <span>第 ${trial.tick} ${w.tickUnit} · 试演事件已结算</span>
          </button>
        ` : ''}
      </div>
    </div>
  `;

  document.getElementById('btn-toggle-timeline')?.addEventListener('click', () => {
    state.timelineCollapsed = true;
    renderBottomTimeline();
  });
  document.getElementById('btn-ribbon-adopt')?.addEventListener('click', () => {
    state.activeView = 'compare';
    renderAll();
    showToast('已切换至分支对照视图，可勾选根行动生成正史采纳提案', 'trial');
  });
  el.bottomTimeline.querySelectorAll('[data-jump-branch]').forEach(g => {
    g.addEventListener('click', () => {
      w.activeBranch = g.dataset.jumpBranch;
      w.activeTick = Number(g.dataset.jumpTick);
      renderAll();
      showToast(`游标已切换至 ${w.activeBranch === 'canon' ? '正史' : '试演'} · 第 ${w.activeTick} ${w.tickUnit}`, w.activeBranch === 'canon' ? 'canon' : 'trial');
    });
  });
}

/* ================= ACTIONS: PROPOSALS, COMPOSER, ADOPTION ================= */

function handleProposalAction(propId, action) {
  const w = currentWorld();
  const turn = w.turns.find(t => t.proposal?.id === propId);
  if (!turn || !turn.proposal) return;
  const p = turn.proposal;

  if (action === 'reject') {
    p.status = 'rejected';
    // Remove any draft preview nodes/edges tied to this proposal
    w.nodes = w.nodes.filter(n => n.draftProposalId !== propId);
    w.edges = w.edges.filter(e => e.draftProposalId !== propId);
    showToast(`已拒绝提案 ${propId}，分支头与图谱保持不变`, 'muted');
    renderAll();
    return;
  }

  if (action === 'repreview') {
    p.status = 'pending';
    p.diagnostic = null;
    showToast(`已按最新正史基线重新计算差异，请复核后确认`, 'trial');
    renderAll();
    return;
  }

  if (action === 'simulate') {
    const trial = w.branches.find(b => b.mode === 'trial');
    if (trial) {
      w.activeBranch = trial.id;
      w.activeTick = trial.tick;
      showToast(`已切至试演分支 ${trial.headRev} 查看推演效果（正史未修改）`, 'trial');
    } else {
      w.branches.push({ id: 'trial-r1', name: '试演 Trial', headRev: 'r1', forkRev: 'r0', tick: 1, mode: 'trial' });
      w.activeBranch = 'trial-r1';
      w.activeTick = 1;
      showToast('已从正史分叉新建试演分支 trial-r1', 'trial');
    }
    renderAll();
    return;
  }

  if (action === 'commit') {
    const checkedEdits = p.edits.filter(e => e.checked);
    if (checkedEdits.length === 0) {
      showToast('请至少勾选一条变更再提交', 'danger');
      return;
    }

    p.status = 'committed';
    const canon = w.branches.find(b => b.mode === 'canon');
    const nextRevNum = Number((canon.headRev || 'r0').replace('r', '')) + 1;
    canon.headRev = `r${nextRevNum}`;

    // Solidify draft nodes/edges
    w.nodes.forEach(n => {
      if (n.draftProposalId === propId) {
        n.isDraft = false;
        delete n.draftProposalId;
      }
    });
    w.edges.forEach(ed => {
      if (ed.draftProposalId === propId) {
        ed.isDraft = false;
        ed.style = 'canon';
        delete ed.draftProposalId;
      }
    });

    // Apply concrete effects for flagship scenarios
    if (w.id === 'time-market' && propId === 'prop-02') {
      canon.tick = 1;
      w.activeBranch = 'canon';
      w.activeTick = 1;
      const lin = w.nodes.find(n => n.id === 'lin');
      const guild = w.nodes.find(n => n.id === 'guild');
      if (lin) lin.canonFacts.timeCredit = '28 日';
      if (guild) guild.canonFacts.timeCredit = '22 日';
      if (checkedEdits.some(e => e.id === 'ed7') && lin) {
        lin.canonFacts.status = '自由民 · 按期履约';
        lin.trialFacts.status = '自由民 · 按期履约';
      }
      w.timelineEvents.push({
        id: `commit-${canon.headRev}`,
        tick: `第 ${canon.tick} 日`,
        rev: canon.headRev,
        branch: '正史 Canon',
        kind: 'action',
        title: `正史提交 ${canon.headRev} · 采纳支付事件`,
        summary: `作者审批通过 ${checkedEdits.length} 条变更，正史推进至 ${canon.headRev}。`,
        cause: `审批提案 ${propId}`,
        diff: 'lin.timeCredit: 40日 → 28日 · guild.timeCredit: 10日 → 22日'
      });
    } else if (p.onCommitEffect === 'reveal-balance') {
      const lin = w.nodes.find(n => n.id === 'lin');
      if (lin && lin.beliefs?.length) {
        lin.beliefs[0].value = '28 日（已同步）';
        lin.beliefs[0].discrepancy = '信念与客观余额一致（偏差 0 日）';
        lin.beliefs[0].reason = '通过告知事件更新行会认知层';
      }
    }

    // Mark any OTHER pending proposals as stale baseline!
    w.turns.forEach(t => {
      if (t.proposal && t.proposal.id !== propId && t.proposal.status === 'pending') {
        t.proposal.status = 'stale';
        t.proposal.diagnostic = {
          code: 'E_STALE_BASELINE · 基线已推进',
          message: `正史已更新至 ${canon.headRev}，旧审批不可自动沿用，请重新预览后再确认。`
        };
      }
    });

    showToast(`原子提交成功：正史已推进至 ${canon.headRev}`, 'canon');
    renderAll();
  }
}

function submitAuthorPrompt(rawText) {
  const text = rawText.trim();
  if (!text) return;

  if (state.quotaPaused) {
    showToast('当前 AI 连接额度已到限并暂停，请先在设置中手动更换连接或使用手工建档', 'danger');
    return;
  }

  const w = currentWorld();
  const turnNum = w.turns.length + 1;
  const propId = `prop-0${turnNum + 1}`;

  // Pattern 1: Counterfactual overdraft check
  if (text.includes('30') && text.includes('支付')) {
    w.turns.push({
      id: `turn-0${turnNum}`,
      title: `回合 ${turnNum} · 反事实内存试算（不写分支）`,
      meta: `内存预览 · 客观余额校验`,
      narrative: text,
      quoteRef: '引擎诊断 · 客观事实裁决',
      quote: '当前林的客观可交易寿命为 28 日，请求支付 30 日低于下限 0 日。系统拒绝执行，且不会向行会泄露真实余额。',
      proposal: {
        id: propId,
        title: `试算结果 ${propId} · 行动被世界规则拒绝`,
        status: 'rejected',
        targetBranch: '单次反事实预览（未创建版本）',
        edits: [
          { id: `${propId}-e1`, label: '尝试行动：payTime(林 → 钟表行会, 30 日)', delta: '28日 - 30日 < 0', basis: 'stated', checked: false, evidence: '客观余额不足，扣款回滚' }
        ],
        diagnostic: {
          code: 'E_VALUE · 客观余额不足（下限 0 日）',
          message: '即使钟表行会相信林有 100 日，结算仅读取客观层。角色视角仅获知「支付未能成立」。'
        }
      }
    });
    showToast('反事实预览完成：触发 E_VALUE（余额不足），未修改任何分支', 'danger');
  }
  // Pattern 2: Reveal balance to update Guild belief
  else if (text.includes('公开') || text.includes('透露')) {
    w.turns.push({
      id: `turn-0${turnNum}`,
      title: `回合 ${turnNum} · 告知事件与信念更新提案`,
      meta: `待审提案 · 认知层变更`,
      narrative: text,
      quoteRef: `消息 u${turnNum} · 原文溯源`,
      quote: `「${text}」`,
      proposal: {
        id: propId,
        title: `待审提案 ${propId} · 更新钟表行会信念`,
        status: 'pending',
        targetBranch: '正史认知层',
        onCommitEffect: 'reveal-balance',
        edits: [
          { id: `${propId}-e1`, label: '记录告知事件：林向钟表行会出示账簿', delta: 'informed', basis: 'stated', checked: true, evidence: `原文：${text}` },
          { id: `${propId}-e2`, label: '钟表行会信念：林 · 可交易寿命', delta: '100 日 → 28 日', basis: 'stated', checked: true, evidence: '通过显式告知事件消除 72 日认知偏差' }
        ]
      }
    });
    showToast('已生成信念更新提案，请审阅后确认提交', 'trial');
  }
  // Pattern 3: Add new entity with live amber dashed preview on graph!
  else {
    const newId = `ent-${crypto.randomUUID()}`;
    const entityTitle = text.includes('时间当铺') ? '雾港时间当铺' : (text.slice(0, 10).replace(/[，。！？：]/g, '') || '新实体');
    const initialCredit = text.includes('60') ? '60 日' : '待补充';

    w.nodes.push({
      id: newId,
      name: entityTitle,
      type: text.includes('行会') || text.includes('当铺') ? '行会 · guild' : '实体 · entity',
      kind: 'entity',
      isDraft: true,
      draftProposalId: propId,
      x: 110 + (w.nodes.length * 46) % 340,
      y: 280,
      canonFacts: { timeCredit: initialCredit },
      trialFacts: { timeCredit: initialCredit },
      changedKeys: [],
      derived: { status: '待审提案虚线叠加（未写入分支）' },
      privateTo: ['author'],
      beliefs: [],
      provenance: [{ id: `turn-0${turnNum} → ${propId}`, desc: `待审提案预览：来自原文「${text}」` }]
    });

    w.turns.push({
      id: `turn-0${turnNum}`,
      title: `回合 ${turnNum} · 新设定草案与图谱预览`,
      meta: `待审提案 · ${state.offlineMode ? '本地手工' : getActiveConnection().label}`,
      narrative: `已从你的描述中提取候选实体「${entityTitle}」，并在右侧观测台以琥珀虚线预览叠加。确认提交前不会修改分支头。`,
      quoteRef: `消息 u${turnNum} · 原文溯源`,
      quote: `「${text}」`,
      proposal: {
        id: propId,
        title: `待审提案 ${propId} · 创建实体「${entityTitle}」`,
        status: 'pending',
        targetBranch: `正史 ${w.branches[0].headRev}`,
        edits: [
          { id: `${propId}-e1`, label: `创建实体：${entityTitle}`, delta: initialCredit, basis: 'stated', checked: true, evidence: `原文：${text}` },
          { id: `${propId}-e2`, label: `推断：将该实体纳入当前视图焦点`, delta: 'view.focus', basis: 'inferred', checked: false, evidence: 'Agent 推测，取消勾选可不执行' }
        ]
      }
    });

    state.selectedNodeId = newId;
    state.activeView = 'graph';
    showToast(`已在图谱叠加待审预览节点「${entityTitle}」，待你审批`, 'trial');
  }

  el.composerInput.value = '';
  el.btnSend?.classList.remove('ready');
  renderAll();
  el.manuscriptFeed.scrollTop = el.manuscriptFeed.scrollHeight;
}

function proposeRelationBetween(fromId, toId) {
  const w = currentWorld();
  const a = w.nodes.find(n => n.id === fromId);
  const b = w.nodes.find(n => n.id === toId);
  if (!a || !b) return;

  const propId = `prop-rel-${Date.now().toString().slice(-3)}`;
  w.edges.push({
    id: `edge-${propId}`,
    from: fromId,
    to: toId,
    label: '待审关系 · linkedTo',
    style: 'trial',
    isDraft: true,
    draftProposalId: propId
  });
  w.turns.push({
    id: `turn-0${w.turns.length + 1}`,
    title: `画布拖线 · 提议有向关系`,
    meta: '画布直接操作 · 待审提案',
    narrative: `你在关系图谱中连接了「${a.name}」→「${b.name}」。拖线不会直接改写正史，已生成待审提案供确认。`,
    quoteRef: '画布交互 · 拖线生成提案',
    quote: `${a.name} (${a.id}) → ${b.name} (${b.id})`,
    proposal: {
      id: propId,
      title: `待审提案 ${propId} · 新增有向关系`,
      status: 'pending',
      targetBranch: `正史 ${w.branches[0].headRev}`,
      edits: [
        { id: `${propId}-1`, label: `断言关系：${a.name} → ${b.name}`, delta: 'linkedTo', basis: 'stated', checked: true, evidence: '来自画布直接拖线' }
      ]
    }
  });
  showToast(`已生成关系提案：${a.name} → ${b.name}`, 'trial');
}

function createManualEntity() {
  const w = currentWorld();
  const count = w.nodes.filter(n => n.kind === 'entity').length + 1;
  const id = `manual-${count}`;
  const name = `手工实体 #${count}`;
  w.nodes.push({
    id,
    name,
    type: '人物 · person',
    kind: 'entity',
    x: 160 + (count * 38) % 300,
    y: 160 + (count * 30) % 180,
    canonFacts: { note: '本地离线手工建档' },
    trialFacts: { note: '本地离线手工建档' },
    changedKeys: [],
    derived: { source: '不依赖联网模型' },
    privateTo: ['author'],
    beliefs: [],
    provenance: [{ id: 'manual · local', desc: '作者手工建档 · 当前窗口演示数据' }]
  });
  state.selectedNodeId = id;
  state.activeView = 'graph';
  renderAll();
  showToast(`已离线创建「${name}」`, 'canon');
}

function generateAdoptionProposal(w) {
  const selected = w.compare.rootActions.filter(a => a.checked);
  if (selected.length === 0) {
    showToast('请先勾选至少一项根行动', 'danger');
    return;
  }
  const propId = `prop-adopt-${Date.now().toString().slice(-3)}`;
  w.turns.push({
    id: `turn-0${w.turns.length + 1}`,
    title: `正史采纳提案 · 重新结算预览`,
    meta: `来自试演分支 · 待审采纳`,
    narrative: `已按当前正史基线 ${w.branches[0].headRev} 重新校验并结算所选根行动。确认后将形成单父正史新版本，并保留原试演分支历史。`,
    quoteRef: 'runs.adopt · 正史重算预览',
    quote: selected.map(s => `${s.label} → ${s.consequences}`).join('；'),
    proposal: {
      id: propId,
      title: `采纳提案 ${propId} · 合并至正史`,
      status: 'pending',
      targetBranch: `正史 ${w.branches[0].headRev}`,
      edits: selected.map(s => ({
        id: `${propId}-${s.id}`,
        label: `采纳根行动：${s.label}`,
        delta: s.tick,
        basis: 'stated',
        checked: true,
        evidence: s.consequences
      }))
    }
  });
  renderAll();
  el.manuscriptFeed.scrollTop = el.manuscriptFeed.scrollHeight;
  showToast('已生成正史采纳提案，请在左侧手稿区确认提交', 'trial');
}

/* ================= DIALOGS: WORLDS & AI SETTINGS ================= */

function openWorldsDialog() {
  if (desktopPreview) {
    el.dialogWorldsBody.querySelectorAll('[data-switch-world]').forEach(btn =>
      btn.classList.toggle('active', state.activeWorldId === btn.dataset.switchWorld));
    el.dialogWorlds.showModal();
    return;
  }
  const activeW = currentWorld();
  el.dialogWorldsBody.innerHTML = `
    <div>
      <div class="drawer-section-title" style="margin-bottom:10px;">切换已有世界 / 官方模板（WDL 0.2）</div>
      <div class="dialog-grid">
        ${TEMPLATES.map(tpl => `
          <button type="button" class="template-item ${state.activeWorldId === tpl.key ? 'active' : ''}" data-switch-world="${tpl.key}">
            <div class="flex-between">
              <strong style="font-size:13.5px;">${escapeHtml(tpl.name)}</strong>
              <span class="badge badge-ob-neutral mono">WDL ${tpl.wdlVersion}</span>
            </div>
            <div class="text-muted-ob" style="font-size:11.5px;line-height:1.5;">${escapeHtml(tpl.summary)}</div>
            <div class="mono" style="font-size:11px;color:var(--canon-dark);margin-top:4px;">单位：${tpl.tickUnit} · ${tpl.actions.join(' / ')}</div>
          </button>
        `).join('')}
      </div>
    </div>

    <div class="ob-panel" style="display:flex;flex-direction:column;gap:10px;">
      <div class="flex-between">
        <div>
          <strong style="font-size:13px;">单世界归档换机（.singularity）</strong>
          <div class="text-muted-ob">当前世界「${escapeHtml(activeW.name)}」· 一致性快照导出，跨 macOS / Windows 无损往返</div>
        </div>
        <div class="flex-row">
          <button type="button" class="btn-ob btn-ob-ghost" id="btn-sim-import">导入归档…</button>
          <button type="button" class="btn-ob btn-ob-canon" id="btn-sim-export">导出 .singularity</button>
        </div>
      </div>
      <div class="mono" style="font-size:11.5px;color:var(--ob-text-secondary);padding:9px 11px;border-radius:var(--r-sm);background:var(--ob-bg);border:1px solid var(--ob-border);">
        包含范围：世界模型 (${activeW.modelVersion}) · 全部已提交版本与分支头 · 原文来源与画布坐标。<br/>
        安全隔离：绝不携带 API Key、ChatGPT 登录态、agy 路径或账号凭据。
      </div>
    </div>
  `;

  document.getElementById('btn-sim-export')?.addEventListener('click', () => {
    showToast(`已导出 ${activeW.id}-${activeW.branches[0].headRev}.singularity（校验哈希通过，不含任何密钥）`, 'canon');
  });
  document.getElementById('btn-sim-import')?.addEventListener('click', () => {
    showToast('导入校验通过：创建独立本地副本，未覆盖现有世界', 'canon');
  });

  el.dialogWorlds.showModal();
}

function openSettingsDialog() {
  const maxRequests = state.budgetActors * state.budgetSteps * state.budgetCallsPerPlan;
  const authorConn = getActiveConnection('author');
  const plannerConn = getActiveConnection('planner');

  el.dialogSettingsBody.innerHTML = `
    <div class="ob-panel flex-between">
      <div>
        <strong style="font-size:13px;">界面外观主题</strong>
        <div class="text-muted-ob">支持白昼统一浅色、夜间统一深色与经典日夜双面一键切换</div>
      </div>
      <div class="theme-switcher" role="group" aria-label="界面主题切换">
        <button type="button" class="theme-opt-btn ${state.theme === 'light' ? 'active' : ''}" data-theme-choice="light" aria-pressed="${state.theme === 'light'}">浅色 · 冷灰制图</button>
        <button type="button" class="theme-opt-btn ${state.theme === 'dark' ? 'active' : ''}" data-theme-choice="dark" aria-pressed="${state.theme === 'dark'}">深色 · 午夜星图</button>
        <button type="button" class="theme-opt-btn ${state.theme === 'split' ? 'active' : ''}" data-theme-choice="split" aria-pressed="${state.theme === 'split'}">双面 · 经典对比</button>
      </div>
    </div>

    <div class="ob-panel flex-between">
      <div>
        <strong style="font-size:13px;">离线本地模式（Local-First）</strong>
        <div class="text-muted-ob">开启后禁用一切联网模型调用；手工建档、图谱、已知行动结算与归档保持 100% 可用</div>
      </div>
      <label class="flex-row" style="cursor:pointer;">
        <input type="checkbox" id="chk-offline" ${state.offlineMode ? 'checked' : ''} style="accent-color:var(--canon-dark);width:16px;height:16px;" />
        <span class="mono" style="font-size:12px;">${state.offlineMode ? '已离线' : '按需联网'}</span>
      </label>
    </div>

    <div>
      <div class="drawer-section-title" style="margin-bottom:10px;">P0 已配置连接（凭据隔离存储于系统凭据库 / 官方 CLI）</div>
      <div style="display:flex;flex-direction:column;gap:10px;">
        ${state.connections.map(c => `
          <div class="conn-row ${state.authorConnectionId === c.id ? 'selected' : ''}">
            <div style="display:flex;flex-direction:column;gap:4px;">
              <div class="flex-row" style="flex-wrap:wrap;">
                <strong style="font-size:13px;">${escapeHtml(c.label)}</strong>
                <span class="badge badge-ob-canon">${c.kind === 'antigravity' ? '已核实个人订阅' : c.kind === 'chatgpt-plan' ? '已授权套餐' : '凭据就绪'}</span>
                ${!c.supportsPlanner ? `<span class="badge badge-ob-neutral">仅完整创作委托</span>` : `<span class="badge badge-ob-trial">支持创作 + 角色规划</span>`}
              </div>
              <div class="text-muted-ob" style="font-size:11.5px;">计费来源：${escapeHtml(c.billingSource)}</div>
              <div class="mono" style="font-size:11px;color:var(--ob-text-muted);">${escapeHtml(c.usageSummary)}</div>
            </div>
            <div class="flex-row">
              ${c.kind === 'antigravity' ? `
                <select class="ob-select mono" data-agy-transport aria-label="Antigravity 传输协议">
                  <option value="acp" ${c.transport === 'acp' ? 'selected' : ''}>ACP (推荐)</option>
                  <option value="headless" ${c.transport === 'headless' ? 'selected' : ''}>Headless 单次</option>
                </select>
              ` : ''}
              <button type="button" class="btn-ob ${state.authorConnectionId === c.id ? 'btn-ob-canon' : 'btn-ob-ghost'}" data-bind-author="${c.id}">
                ${state.authorConnectionId === c.id ? '创作默认' : '设为创作'}
              </button>
              <button type="button" class="btn-ob ${state.plannerConnectionId === c.id ? 'btn-ob-amber' : 'btn-ob-ghost'}" data-bind-planner="${c.id}" ${!c.supportsPlanner ? 'disabled title="' + escapeHtml(c.plannerBlockedReason) + '"' : ''}>
                ${state.plannerConnectionId === c.id ? '推演默认' : '设为推演'}
              </button>
            </div>
          </div>
        `).join('')}
      </div>
    </div>

    <div class="ob-panel" style="display:flex;flex-direction:column;gap:12px;">
      <div class="flex-between">
        <div>
          <strong style="font-size:13px;">自主推演预算上界与到限保护</strong>
          <div class="text-muted-ob">创作连接：${escapeHtml(authorConn.label)} · 角色规划连接：${escapeHtml(plannerConn.label)}</div>
        </div>
        <span class="badge badge-ob-danger mono">onLimit: pause（严禁静默切换付费源）</span>
      </div>

      <div class="form-grid">
        <label class="field-label">
          <span>参与规划角色数</span>
          <input type="number" min="1" max="50" class="ob-input mono" id="inp-actors" value="${state.budgetActors}" />
        </label>
        <label class="field-label">
          <span>连续推演步数</span>
          <input type="number" min="1" max="100" class="ob-input mono" id="inp-steps" value="${state.budgetSteps}" />
        </label>
        <label class="field-label">
          <span>单次规划最大请求（含重试）</span>
          <input type="number" min="1" max="5" class="ob-input mono" id="inp-calls" value="${state.budgetCallsPerPlan}" />
        </label>
      </div>

      <div class="flex-between" style="padding:10px 12px;border-radius:var(--r-sm);background:var(--ob-bg);border:1px solid var(--ob-border);">
        <span class="text-muted-ob">本次运行预留请求上界（不代表保证可用的套餐次数）</span>
        <strong class="mono" style="font-size:14px;color:var(--trial-dark);" id="budget-upper-bound">≤ ${maxRequests} 次请求</strong>
      </div>

      <div class="flex-between">
        <span class="text-muted-ob">状态演练：预览 AI 额度到限后的安全暂停界面</span>
        <button type="button" class="btn-ob ${state.quotaPaused ? 'btn-ob-canon' : 'btn-ob-ghost'}" id="btn-toggle-quota">
          ${state.quotaPaused ? '恢复正常连接状态' : '模拟额度到限暂停态'}
        </button>
      </div>
    </div>
  `;

  el.dialogSettingsBody.querySelectorAll('[data-theme-choice]').forEach(btn => {
    btn.addEventListener('click', () => {
      applyTheme(btn.dataset.themeChoice);
      showToast(`已切换至「${THEME_LABELS[state.theme]}」`, 'canon');
    });
  });

  document.getElementById('chk-offline')?.addEventListener('change', (e) => {
    state.offlineMode = e.target.checked;
    openSettingsDialog();
    renderTopbar();
  });

  el.dialogSettingsBody.querySelectorAll('[data-bind-author]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.authorConnectionId = btn.dataset.bindAuthor;
      openSettingsDialog();
      renderTopbar();
    });
  });

  el.dialogSettingsBody.querySelectorAll('[data-bind-planner]').forEach(btn => {
    btn.addEventListener('click', () => {
      state.plannerConnectionId = btn.dataset.bindPlanner;
      openSettingsDialog();
      renderTopbar();
    });
  });

  el.dialogSettingsBody.querySelector('[data-agy-transport]')?.addEventListener('change', (e) => {
    const agy = state.connections.find(c => c.kind === 'antigravity');
    if (agy) agy.transport = e.target.value;
    renderTopbar();
  });

  const updateBudget = () => {
    state.budgetActors = Math.max(1, Number(document.getElementById('inp-actors').value) || 1);
    state.budgetSteps = Math.max(1, Number(document.getElementById('inp-steps').value) || 1);
    state.budgetCallsPerPlan = Math.max(1, Number(document.getElementById('inp-calls').value) || 1);
    const total = state.budgetActors * state.budgetSteps * state.budgetCallsPerPlan;
    const target = document.getElementById('budget-upper-bound');
    if (target) target.textContent = `≤ ${total} 次请求`;
  };
  ['inp-actors', 'inp-steps', 'inp-calls'].forEach(id =>
    document.getElementById(id)?.addEventListener('input', updateBudget)
  );

  document.getElementById('btn-toggle-quota')?.addEventListener('click', () => {
    state.quotaPaused = !state.quotaPaused;
    openSettingsDialog();
    renderTopbar();
    showToast(state.quotaPaused ? '已模拟额度到限：任务暂停在最后完整提交，未切换计费源' : '已恢复正常连接状态', state.quotaPaused ? 'danger' : 'canon');
  });

  if (!el.dialogSettings.open) el.dialogSettings.showModal();
}

/* ================= GLOBAL EVENT WIRING ================= */

function bindGlobalEvents() {
  // Perspective switch
  el.perspectiveSwitcher.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-perspective]');
    if (!btn) return;
    currentWorld().perspective = btn.dataset.perspective;
    renderAll();
  });

  // View tabs (click + WAI-ARIA roving tabindex ArrowLeft/ArrowRight)
  el.viewTabs.addEventListener('click', (e) => {
    const tab = e.target.closest('[data-view]');
    if (!tab) return;
    state.activeView = tab.dataset.view;
    renderAll();
  });
  el.viewTabs.addEventListener('keydown', (e) => {
    if (!['ArrowLeft', 'ArrowRight', 'Home', 'End'].includes(e.key)) return;
    const tabs = [...el.viewTabs.querySelectorAll('[role="tab"]')];
    const idx = tabs.findIndex(t => t.dataset.view === state.activeView);
    if (idx < 0) return;
    e.preventDefault();
    const nextIdx = e.key === 'Home' ? 0
      : e.key === 'End' ? tabs.length - 1
      : (idx + (e.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length;
    state.activeView = tabs[nextIdx].dataset.view;
    renderAll();
    el.viewTabs.querySelector(`[data-view="${state.activeView}"]`)?.focus();
  });

  // Tick steppers in cursor pill
  el.cursorPill.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-step]');
    if (!btn || btn.disabled) return;
    const w = currentWorld();
    const delta = Number(btn.dataset.step);
    const nextTick = Math.max(0, w.activeTick + delta);
    w.activeTick = nextTick;
    if (nextTick === 0) {
      w.activeBranch = 'canon';
    } else if (w.branches.some(b => b.mode === 'trial')) {
      w.activeBranch = w.branches.find(b => b.mode === 'trial').id;
    }
    renderAll();
  });

  // Manuscript proposal checkboxes & buttons
  el.manuscriptFeed.addEventListener('change', (e) => {
    const chk = e.target.closest('input[type="checkbox"][data-prop]');
    if (!chk) return;
    const turn = currentWorld().turns.find(t => t.proposal?.id === chk.dataset.prop);
    const edit = turn?.proposal?.edits.find(ed => ed.id === chk.dataset.edit);
    if (edit) edit.checked = chk.checked;
  });

  el.manuscriptFeed.addEventListener('click', (e) => {
    const toggleBtn = e.target.closest('[data-toggle-committed]');
    if (toggleBtn) {
      const pid = toggleBtn.dataset.toggleCommitted;
      state.expandedCommittedProposals[pid] = !state.expandedCommittedProposals[pid];
      renderManuscript();
      return;
    }
    const btn = e.target.closest('[data-action][data-prop]');
    if (!btn) return;
    handleProposalAction(btn.dataset.prop, btn.dataset.action);
  });

  // Quick prompts toggle & chips
  el.btnTogglePrompts?.addEventListener('click', () => {
    state.showQuickPrompts = !state.showQuickPrompts;
    renderManuscript();
  });
  el.quickPrompts.addEventListener('click', (e) => {
    const chip = e.target.closest('[data-quick-prompt]');
    if (!chip) return;
    const prompt = currentWorld().quickPrompts[Number(chip.dataset.quickPrompt)];
    if (prompt) {
      state.showQuickPrompts = false;
      submitAuthorPrompt(prompt);
    }
  });

  // Composer form, send readiness & mode buttons
  el.composerInput.addEventListener('input', () => {
    el.btnSend?.classList.toggle('ready', el.composerInput.value.trim().length > 0);
  });
  el.composerModes?.addEventListener('click', (e) => {
    const btn = e.target.closest('[data-mode]');
    if (!btn) return;
    state.composerMode = btn.dataset.mode;
    el.composerModes.querySelectorAll('.composer-mode-btn').forEach(b =>
      b.classList.toggle('active', b.dataset.mode === state.composerMode)
    );
    renderTopbar();
  });

  function submitComposer(e) {
    e.preventDefault();
    if (desktopPreview && el.composerForm.hasAttribute('data-compose-local')) {
      openWorldsDialog();
      return;
    }
    submitAuthorPrompt(el.composerInput.value);
  }
  el.composerForm.addEventListener('submit', submitComposer);

  el.composerInput.addEventListener('keydown', (e) => {
    if (!e.isComposing && (e.metaKey || e.ctrlKey) && e.key === 'Enter') {
      submitComposer(e);
    }
  });

  // React owns the desktop toolbar and settings, including theme state.
  if (!desktopPreview) el.btnThemeCycle?.addEventListener('click', () => {
    const next = THEME_ORDER[(THEME_ORDER.indexOf(state.theme) + 1) % THEME_ORDER.length];
    applyTheme(next);
    showToast(`已切换至「${THEME_LABELS[next]}」`, 'canon');
  });
  el.btnToggleDrawer.addEventListener('click', () => {
    state.drawerOpen = !state.drawerOpen;
    syncDrawerChrome();
  });
  el.dialogWorldsBody.addEventListener('click', (event) => {
    const btn = event.target.closest('[data-switch-world]');
    if (!btn) return;
    state.activeWorldId = btn.dataset.switchWorld;
    state.connectMode = false;
    state.connectSourceId = null;
    state.graphZoom = 1;
    const nw = currentWorld();
    state.selectedNodeId = nw.nodes[0]?.id || null;
    el.dialogWorlds.close();
    renderAll();
    showToast(`已切换至世界「${nw.name}」`, 'canon');
  });
  el.btnWorlds.addEventListener('click', openWorldsDialog);
  if (!desktopPreview) el.btnSettings.addEventListener('click', openSettingsDialog);
  el.btnNewEntityQuick?.addEventListener('click', createManualEntity);

  // Native <dialog> light-dismiss on backdrop click & close buttons
  const dialogs = desktopPreview ? [el.dialogWorlds] : [el.dialogWorlds, el.dialogSettings];
  dialogs.forEach(dlg => {
    dlg.addEventListener('click', (e) => {
      if (e.target === dlg || e.target.closest('[data-close-dialog]')) {
        dlg.close();
      }
    });
  });

  // Keyboard shortcuts 1-5 for views & Escape to close drawer
  window.addEventListener('keydown', (e) => {
    if (document.querySelector('dialog[open]') || e.metaKey || e.ctrlKey || e.altKey) return;
    if (e.key === 'Escape' && state.drawerOpen) {
      state.drawerOpen = false;
      syncDrawerChrome();
      return;
    }
    const tag = document.activeElement?.tagName;
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
    const v = VIEWS.find(item => item.key === e.key);
    if (v) {
      state.activeView = v.id;
      renderAll();
    }
  }, {signal: previewEvents.signal});

  if (!desktopPreview) bindSplit(el.splitResizer);

}

function renderAll() {
  renderTopbar();
  renderManuscript();
  renderObservatory();
  renderProvenanceDrawer();
  renderBottomTimeline();
}

const previewEvents = new AbortController();
const graphObserver = new ResizeObserver(fitGraph);
export function disposePreview() {
  previewEvents.abort();
  graphObserver.disconnect();
}

if (!desktopPreview) applyTheme(state.theme);
bindGlobalEvents();
graphObserver.observe(el.observatoryStage);
renderAll();
requestAnimationFrame(() => {
  el.manuscriptFeed.scrollTop = el.manuscriptFeed.scrollHeight;
});
