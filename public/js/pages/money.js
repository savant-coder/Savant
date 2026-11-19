/**
 * Money Matters: personal finance tracker.
 *   - totals, savings rate and monthly budget with progress bar
 *   - 6-month income vs expense bar chart and this month's spending donut
 *   - sortable, filterable transaction table with full CRUD
 *   - CSV export of the filtered transactions
 */
import { $, $$, esc, money, formatDate, plural } from '../core/dom.js';
import { icon } from '../core/icons.js';
import { get, post, put, del } from '../core/api.js';
import { toast, openModal, confirmDialog, emptyState } from '../core/ui.js';
import { renderFields, bindForm } from '../core/forms.js';
import { barChart, donutChart, bindTooltips } from '../core/charts.js';
import { state } from '../core/state.js';
import { updateUser } from '../app.js';

const V = window.Validation;
const FIELDS = V.resources.transactions.fields;

function openEditor(item, onSaved) {
  const mode = item ? 'edit' : 'create';
  const defaults = item || { type: 'expense', date: V.todayISO() };
  openModal({
    title: item ? 'Edit transaction' : 'Add transaction',
    body: `<form id="tx-form"><div class="form-error" role="alert"></div>
      <div class="form-grid">${renderFields(FIELDS.filter(f => f.name !== 'note'), defaults, mode)}</div>${renderFields(FIELDS.filter(f => f.name === 'note'), defaults, mode)}
      <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">${item ? 'Save changes' : 'Add transaction'}</button></div></form>`,
    onMount(el, close) {
      bindForm($('#tx-form', el), FIELDS, {
        mode, original: item,
        async onSubmit(values) {
          item ? await put(`/api/transactions/${item.id}`, values) : await post('/api/transactions', values);
          close();
          toast(item ? 'Transaction updated.' : 'Transaction added.');
          onSaved();
        }
      });
    }
  });
}

function openBudget(onSaved) {
  openModal({
    title: 'Set a monthly budget',
    subtitle: 'We will warn you as your spending approaches it.',
    body: `<form id="budget-form"><div class="form-error" role="alert"></div>
      ${renderFields([{ name: 'monthlyBudget', label: 'Monthly spending limit (₹)', type: 'number', required: true, min: 0, max: 10000000 }], { monthlyBudget: state.user.monthlyBudget || '' })}
      <div class="modal-foot"><button type="button" class="btn" data-close>Cancel</button><button class="btn btn-primary" type="submit">Save budget</button></div></form>`,
    onMount(el, close) {
      bindForm($('#budget-form', el), [{ name: 'monthlyBudget', label: 'Monthly spending limit', type: 'number', required: true, min: 0, max: 10000000 }], {
        async onSubmit(values) {
          const { user } = await put('/api/profile/budget', values);
          updateUser(user);
          close();
          toast('Budget saved.');
          onSaved();
        }
      });
    }
  });
}

/** Build a CSV string (quoted, Excel-friendly) and trigger a download. */
function exportCsv(rows) {
  const header = ['Date', 'Type', 'Category', 'Amount', 'Note'];
  const quote = v => `"${String(v ?? '').replace(/"/g, '""')}"`;
  const csv = [header, ...rows.map(r => [r.date, r.type, r.category, r.amount, r.note])].map(r => r.map(quote).join(',')).join('\r\n');
  const url = URL.createObjectURL(new Blob(['﻿', csv], { type: 'text/csv;charset=utf-8' }));
  const a = Object.assign(document.createElement('a'), { href: url, download: `savant-transactions-${V.todayISO()}.csv` });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  toast(`Exported ${plural(rows.length, 'transaction')}.`);
}

export async function renderMoney({ el, isCurrent }) {
  const load = () => Promise.all([get('/api/transactions'), get('/api/finance/insights')]);
  let [{ items }, insights] = await load();
  const view = { q: '', type: 'all', sort: { key: 'date', dir: -1 } };

  function shell() {
    const income = items.filter(t => t.type === 'income').reduce((a, t) => a + t.amount, 0);
    const expense = items.filter(t => t.type === 'expense').reduce((a, t) => a + t.amount, 0);
    const thisMonth = insights.months[insights.months.length - 1] || { income: 0, expense: 0 };
    const lastMonth = insights.months[insights.months.length - 2] || { income: 0, expense: 0 };
    const budget = insights.budget;
    const pct = budget ? Math.round(thisMonth.expense / budget * 100) : 0;
    const savingsRate = income ? Math.round((income - expense) / income * 100) : 0;
    const change = lastMonth.expense ? Math.round((thisMonth.expense - lastMonth.expense) / lastMonth.expense * 100) : null;
    const top = insights.categories[0];

    el.innerHTML = `
      <div class="page-head"><div><span class="eyebrow"><span class="dot"></span>Private · only you can see this</span><h1 style="margin-top:12px">Money Matters</h1><p>What came in, what went out, and how this month compares.</p></div>
        <div class="actions"><button class="btn" data-budget>${icon('target', 'icon-sm')}${budget ? 'Edit budget' : 'Set budget'}</button>
        <button class="btn btn-primary" data-new>${icon('plus', 'icon-sm')}Add transaction</button></div></div>

      <div class="grid grid-4 stagger">
        <div class="card stat"><span class="stat-label">${icon('trendUp', 'icon-sm')}Total income</span><div class="value trend-up">${money(income)}</div><div class="sub">All time</div></div>
        <div class="card stat"><span class="stat-label">${icon('trendDown', 'icon-sm')}Total expenses</span><div class="value trend-down">${money(expense)}</div><div class="sub">All time</div></div>
        <div class="card stat"><span class="stat-label">${icon('wallet', 'icon-sm')}Balance</span><div class="value">${money(income - expense)}</div><div class="sub">Savings rate ${savingsRate}%</div></div>
        <div class="card stat"><span class="stat-label">${icon('target', 'icon-sm')}This month</span><div class="value">${money(thisMonth.expense)}</div>
          <div class="sub">${budget ? `${pct}% of ${money(budget)} budget` : 'No budget set'}</div>
          ${budget ? `<div class="progress ${pct >= 100 ? 'over' : pct >= 80 ? 'warn' : ''}"><span style="width:${Math.min(100, pct)}%"></span></div>` : ''}</div>
      </div>

      ${budget && pct >= 80 ? `<div class="notice ${pct >= 100 ? 'danger' : 'warning'} mt">${icon('alert')}<span><b>${pct >= 100 ? 'Over budget.' : 'Heads up.'}</b> You've spent ${money(thisMonth.expense)} of your ${money(budget)} monthly budget.</span></div>` : ''}

      <div class="grid grid-2 mt">
        <div class="card"><div class="card-head"><div><h3>Last 6 months</h3><p>Income vs expenses per month.</p></div></div><div id="bar"></div></div>
        <div class="card"><div class="card-head"><div><h3>Spending this month</h3><p>By category.</p></div></div>
          ${insights.categories.length ? `<div id="donut">${donutChart(insights.categories.map(c => ({ label: c.category, value: c.total })), { centerLabel: 'Spent' })}</div>` : '<p class="muted small">No expenses logged this month yet.</p>'}
          <div class="stack small mt" style="gap:6px">
            ${top ? `<span>${icon('sparkles', 'icon-sm')} Biggest category: <b>${esc(top.category)}</b> (${money(top.total)})</span>` : ''}
            ${change !== null ? `<span class="${change > 0 ? 'trend-down' : 'trend-up'}">${icon(change > 0 ? 'trendUp' : 'trendDown', 'icon-sm')} Spending ${change > 0 ? 'up' : 'down'} ${Math.abs(change)}% vs last month</span>` : ''}
          </div>
        </div>
      </div>

      <div class="card flush mt">
        <div style="padding:16px 18px 0"><div class="card-head" style="margin-bottom:10px"><div><h3>Transactions</h3><p id="tx-count"></p></div>
          <button class="btn btn-sm" data-export>${icon('download', 'icon-sm')}Export CSV</button></div>
          <div class="toolbar"><div class="search-box">${icon('search')}<input class="input" id="tx-q" type="search" placeholder="Search category or note…" aria-label="Search transactions"></div>
            <div class="segmented" role="group" aria-label="Type filter"><button data-type="all" class="active">All</button><button data-type="income">Income</button><button data-type="expense">Expenses</button></div></div></div>
        <div id="tx-table"></div>
      </div>`;
    $('#bar', el).innerHTML = barChart({
      labels: insights.months.map(m => m.label),
      series: [{ name: 'Income', color: '#1a2ffb', values: insights.months.map(m => m.income) }, { name: 'Expenses', color: '#ff4c41', values: insights.months.map(m => m.expense) }]
    });
    $('#tx-q', el).addEventListener('input', e => { view.q = e.target.value; drawTable(); });
    drawTable();
  }

  function filtered() {
    const q = view.q.toLowerCase();
    const { key, dir } = view.sort;
    return items
      .filter(t => (view.type === 'all' || t.type === view.type) && (!q || `${t.category} ${t.note}`.toLowerCase().includes(q)))
      .sort((a, b) => (key === 'amount' ? a.amount - b.amount : String(a[key]).localeCompare(String(b[key]))) * dir);
  }

  function drawTable() {
    const list = filtered();
    $('#tx-count', el).textContent = `${plural(list.length, 'transaction')}${list.length !== items.length ? ` of ${items.length}` : ''}`;
    $$('[data-type]', el).forEach(b => b.classList.toggle('active', b.dataset.type === view.type));
    const th = (key, label, cls = '') => `<th class="sortable ${cls} ${view.sort.key === key ? 'sorted' : ''}" data-sort="${key}">${label}<span class="arrow">${view.sort.key === key && view.sort.dir === -1 ? '↓' : '↑'}</span></th>`;
    $('#tx-table', el).innerHTML = !items.length
      ? `<div style="padding:0 18px 18px">${emptyState({ iconName: 'wallet', title: 'No transactions yet', text: 'Log your first income or expense to see insights.', action: `<button class="btn btn-primary" data-new>${icon('plus', 'icon-sm')}Add transaction</button>` })}</div>`
      : !list.length ? `<p class="muted" style="padding:0 18px 18px">No transactions match.</p>`
      : `<div class="table-wrap"><table class="table"><thead><tr>${th('date', 'Date')}${th('category', 'Category')}<th>Note</th>${th('type', 'Type')}${th('amount', 'Amount', 'num')}<th></th></tr></thead>
        <tbody>${list.map(t => `<tr data-id="${t.id}"><td class="nowrap">${esc(formatDate(t.date))}</td><td><b>${esc(t.category)}</b></td><td class="muted">${esc(t.note || '–')}</td>
          <td><span class="badge ${t.type === 'income' ? 'success' : 'danger'}">${t.type === 'income' ? 'Income' : 'Expense'}</span></td>
          <td class="num"><b class="${t.type === 'income' ? 'trend-up' : 'trend-down'}">${t.type === 'income' ? '+' : '−'}${money(t.amount)}</b></td>
          <td><div class="actions"><button class="btn btn-ghost btn-icon btn-sm" data-edit aria-label="Edit">${icon('edit')}</button>
          <button class="btn btn-ghost btn-icon btn-sm btn-danger" data-del aria-label="Delete">${icon('trash')}</button></div></td></tr>`).join('')}</tbody></table></div>`;
  }

  const refresh = async () => { if (!isCurrent()) return; [{ items }, insights] = await load(); shell(); };

  el.addEventListener('click', async event => {
    if (event.target.closest('[data-new]')) return openEditor(null, refresh);
    if (event.target.closest('[data-budget]')) return openBudget(refresh);
    if (event.target.closest('[data-export]')) return filtered().length ? exportCsv(filtered()) : toast('Nothing to export yet.', 'error');
    const type = event.target.closest('[data-type]');
    if (type) { view.type = type.dataset.type; return drawTable(); }
    const sort = event.target.closest('[data-sort]');
    if (sort) { const key = sort.dataset.sort; view.sort = { key, dir: view.sort.key === key ? -view.sort.dir : (key === 'date' || key === 'amount' ? -1 : 1) }; return drawTable(); }
    const row = event.target.closest('tr[data-id]');
    if (!row) return;
    const t = items.find(x => x.id === row.dataset.id);
    if (event.target.closest('[data-edit]')) return openEditor(t, refresh);
    if (event.target.closest('[data-del]') && await confirmDialog({ title: 'Delete transaction?', message: `${t.category} · ${money(t.amount)} on ${formatDate(t.date)} will be removed.`, confirmLabel: 'Delete', danger: true })) {
      try { await del(`/api/transactions/${t.id}`); toast('Transaction deleted.'); refresh(); } catch (error) { toast(error.message, 'error'); }
    }
  });

  bindTooltips(el);
  shell();
  if (sessionStorage.getItem('os-open-create') === 'transactions') { sessionStorage.removeItem('os-open-create'); setTimeout(() => openEditor(null, refresh), 60); }
}
