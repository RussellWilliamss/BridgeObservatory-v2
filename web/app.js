const $ = (id) => document.getElementById(id);
const element = (tag, text, className) => {
  const node = document.createElement(tag);
  if (text !== undefined) node.textContent = text;
  if (className) node.className = className;
  return node;
};
const badge = (text) => element('span', text.toUpperCase(), `badge ${text}`);
let selected = null;
let refreshing = false;
async function get(path) {
  const response = await fetch(path);
  if (!response.ok) throw new Error('Unable to load diagnostics.');
  return response.json();
}

function render(run) {
  const providers = run.providers;
  const allQuotes = providers.flatMap((p) => p.report.quotes);
  const alerts = providers.flatMap((p) => p.alerts.map((a) => ({ ...a, provider: p.id })));
  $('status').textContent = `${new Date(run.startedAt).toLocaleString()} · ${run.durationMs} ms · ${run.id.slice(0, 8)}`;
  $('stats').replaceChildren();
  for (const [label, value, detail] of [
    ['Providers online', `${providers.filter((p) => p.report.passed).length} / ${providers.length}`, 'All configured checks must pass'],
    ['Routes validated', `${allQuotes.filter((q) => q.status === 'passed').length} / ${allQuotes.length}`, 'Directed catalog and quote checks'],
    ['Diagnostic alerts', alerts.length, 'Includes changes from the previous run'],
    ['Wallet checks', run.wallets.filter((w) => w.status === 'passed').length, 'Public key format round trips']
  ]) {
    const card = element('div', undefined, 'stat');
    card.append(element('div', label, 'stat-label'), element('div', value, 'stat-value'), element('div', detail, 'stat-detail'));
    $('stats').append(card);
  }
  $('provider-cards').replaceChildren();
  $('quote-rows').replaceChildren();
  for (const p of providers) {
    const card = element('div', undefined, 'provider-card');
    const heading = element('div', undefined, 'provider-heading');
    heading.append(element('h3', p.id), badge(p.report.passed ? 'passed' : 'failed'));
    card.append(heading, element('div', `${p.type.toUpperCase()} · ${p.report.mode} · Circuit: ${p.transport.circuit}`, 'provider-meta'));
    const bar = element('div', undefined, 'health-bar');
    const progress = element('progress'); progress.max = Math.max(1, p.summary.total); progress.value = p.summary.passed;
    bar.append(progress); card.append(bar);
    const numbers = element('div', undefined, 'provider-numbers');
    numbers.append(element('span', `${p.summary.passed} passed / ${p.summary.total} routes`), element('span', `p95 ${p.summary.p95Ms ?? '-'} ms`));
    card.append(numbers);
    if (p.report.errors.length) card.append(element('p', p.report.errors.map((e) => e.message).join(' '), 'empty'));
    $('provider-cards').append(card);
    for (const q of p.report.quotes) {
      const row = element('tr');
      row.append(element('td', p.id), element('td', `${q.depositCoinCode} → ${q.receiveCoinCode}`));
      const status = element('td'); status.append(badge(q.status)); row.append(status, element('td', q.latencyMs === undefined ? '-' : `${q.latencyMs} ms`));
      row.append(element('td', q.issues.length ? q.issues.join('; ') : Object.entries(q.fields ?? {}).map(([key, value]) => `${key}: ${value}`).join(' · ')));
      $('quote-rows').append(row);
    }
  }
  $('alert-list').replaceChildren();
  if (!alerts.length) $('alert-list').append(element('p', 'No route or response contract issues detected.', 'empty'));
  for (const alert of alerts) {
    const item = element('div', undefined, 'finding');
    item.append(badge(alert.severity), document.createTextNode(` ${alert.type.replaceAll('-', ' ')}`), element('small', `${alert.provider}${alert.route ? ` · ${alert.route}` : ''}${alert.fields ? ` · ${alert.fields.join(', ')}` : ''}`));
    $('alert-list').append(item);
  }
  $('wallet-list').replaceChildren();
  for (const wallet of run.wallets) {
    const item = element('div', undefined, 'wallet');
    item.append(badge(wallet.status), document.createTextNode(` Wallet ${wallet.index + 1}`), element('small', wallet.issue ?? `${wallet.network} · ${wallet.prefix} · fingerprint ${wallet.publicKeyFingerprint}`));
    $('wallet-list').append(item);
  }
  if (!run.wallets.length) $('wallet-list').append(element('p', 'No wallet compatibility fixtures configured.', 'empty'));
  renderGraph(run.graph);
}

function renderGraph(graph) {
  const svg = $('graph'); svg.replaceChildren();
  const ns = 'http://www.w3.org/2000/svg';
  const create = (tag, attributes, text) => {
    const node = document.createElementNS(ns, tag);
    for (const [key, value] of Object.entries(attributes)) node.setAttribute(key, value);
    if (text) node.textContent = text;
    svg.append(node); return node;
  };
  const defs = create('defs', {});
  const marker = document.createElementNS(ns, 'marker');
  for (const [key, value] of Object.entries({ id: 'arrow', viewBox: '0 0 10 10', refX: '8', refY: '5', markerWidth: '6', markerHeight: '6', orient: 'auto-start-reverse' })) marker.setAttribute(key, value);
  const path = document.createElementNS(ns, 'path'); path.setAttribute('d', 'M 0 0 L 10 5 L 0 10 z'); path.setAttribute('fill', '#a59aff'); marker.append(path); defs.append(marker);
  const groups = [...new Set(graph.nodes.map((n) => n.provider))];
  const positions = new Map();
  for (const [index, provider] of groups.entries()) {
    const center = 900 / groups.length * (index + 0.5);
    create('text', { x: center, y: 25, 'text-anchor': 'middle', class: 'provider-label' }, provider);
    const nodes = graph.nodes.filter((n) => n.provider === provider);
    nodes.forEach((node, i) => {
      const angle = 2 * Math.PI * i / nodes.length - Math.PI / 2;
      positions.set(node.id, { x: center + Math.cos(angle) * 100, y: 153 + Math.sin(angle) * 88 });
    });
  }
  for (const edge of graph.edges) {
    const from = positions.get(edge.from), to = positions.get(edge.to);
    const dx = to.x - from.x, dy = to.y - from.y, distance = Math.hypot(dx, dy) || 1;
    const offsetX = -dy / distance * 5, offsetY = dx / distance * 5;
    create('line', { x1: from.x + dx / distance * 30 + offsetX, y1: from.y + dy / distance * 30 + offsetY,
      x2: to.x - dx / distance * 34 + offsetX, y2: to.y - dy / distance * 34 + offsetY,
      class: edge.status, 'marker-end': 'url(#arrow)' });
  }
  for (const node of graph.nodes) {
    const pos = positions.get(node.id);
    create('circle', { cx: pos.x, cy: pos.y, r: 28 });
    create('text', { x: pos.x, y: pos.y + 4, 'text-anchor': 'middle' }, node.label);
  }
}

async function refresh() {
  if (refreshing) return;
  refreshing = true; $('refresh').disabled = true;
  try {
    const [status, history] = await Promise.all([get('/api/status'), get('/api/runs')]);
    $('mode').textContent = status.mode === 'demo' ? 'DEMO / SYNTHETIC DATA' : 'LIVE / READ-ONLY';
    $('notice').textContent = history.corruptRecords ? `${history.corruptRecords} stored records failed integrity validation.` : '';
    const run = history.runs.find((r) => r.id === selected) ?? history.runs[0];
    if (run) render(run);
    $('run-list').replaceChildren();
    for (const item of history.runs) {
      const row = element('div', undefined, 'run');
      const label = element('div', new Date(item.startedAt).toLocaleString());
      label.append(element('small', `${item.mode} · ${item.scenario ?? 'live'} · ${item.id.slice(0, 8)}`));
      const button = element('button', item.id === run?.id ? 'Viewing' : 'Inspect');
      button.onclick = () => { selected = item.id; render(item); refresh(); };
      row.append(label, badge(item.passed ? 'passed' : 'failed'), button); $('run-list').append(row);
    }
  } catch { $('notice').textContent = 'Unable to load diagnostics. Check the local server connection.'; }
  finally { refreshing = false; $('refresh').disabled = false; }
}

$('refresh').onclick = () => { selected = null; refresh(); };
const stream = new EventSource('/api/events');
stream.onopen = () => { $('connection').textContent = 'Event stream connected'; };
stream.onerror = () => { $('connection').textContent = 'Reconnecting to event stream'; };
stream.onmessage = ({ data }) => {
  const event = JSON.parse(data);
  const row = element('div', event.type, 'event');
  row.append(element('small', `${new Date(event.time).toLocaleTimeString()}${event.provider ? ` · ${event.provider}` : ''}`));
  $('event-list').prepend(row);
  while ($('event-list').children.length > 40) $('event-list').lastChild.remove();
  if (event.type === 'run.completed') refresh();
};
refresh();
