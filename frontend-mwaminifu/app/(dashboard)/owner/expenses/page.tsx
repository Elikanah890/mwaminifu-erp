'use client';

import { useEffect, useMemo, useState } from 'react';
import { apiClient } from '@/lib/api/client';
import { useShop } from '@/lib/context/ShopContext';
import { useI18n } from '@/lib/context/I18nContext';
import { Expense, ExpenseCategory, RecurringExpense, ReportPeriod, PeopleOptions } from '@/lib/types';
import { formatCurrency, formatDate, errorMessage } from '@/lib/format';
import PageWrapper from '@/components/PageWrapper';
import ChartWrapper from '@/components/ChartWrapper';
import { SkeletonTable, EmptyState } from '@/components/Spinner';
import { Stagger, StaggerItem, Reveal } from '@/components/motion';
import Modal from '@/components/Modal';
import StatsCard from '@/components/StatsCard';
import { Pill } from '@/components/StatusBadge';
import { useToast } from '@/components/Toast';
import { usePermissions } from '@/lib/context/PermissionsContext';
import ExpenseCategorySelect, { categoryLabel } from '@/components/expenses/ExpenseCategorySelect';
import { paymentMethodLabel } from '@/lib/i18n/labels';
import PeriodSelector from '@/components/PeriodSelector';
import { resolveReportRange, eatDateInput } from '@/lib/report-period';
import { Plus, Receipt, Trash2, RefreshCw, Check, X } from 'lucide-react';

type Tab = 'expenses' | 'recurring';

export default function OwnerExpensesPage() {
  const { activeShopId } = useShop();
  const { t, locale } = useI18n();
  const { toast } = useToast();
  const { can } = usePermissions();

  const [tab, setTab] = useState<Tab>('expenses');
  const [categories, setCategories] = useState<ExpenseCategory[]>([]);

  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [loading, setLoading] = useState(true);
  const [addOpen, setAddOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [deleteTarget, setDeleteTarget] = useState<Expense | null>(null);
  const [deleteReason, setDeleteReason] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [period, setPeriod] = useState<ReportPeriod>('month');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [form, setForm] = useState({ category: 'Rent', amount: '', description: '', expenseDate: new Date().toISOString().slice(0, 10), paymentMethod: 'cash', person: '' });
  const [peopleOptions, setPeopleOptions] = useState<PeopleOptions | null>(null);

  const [recurring, setRecurring] = useState<RecurringExpense[]>([]);
  const [recurringLoading, setRecurringLoading] = useState(false);
  const [recurringOpen, setRecurringOpen] = useState(false);
  const [recurringForm, setRecurringForm] = useState({ category: 'Rent', amount: '', frequency: 'MONTHLY', dayOfWeek: '1', dayOfMonth: '1' });

  const load = () => {
    if (!activeShopId || !from || !to) return;
    setLoading(true);
    const params = new URLSearchParams();
    if (from) params.set('from', from);
    if (to) params.set('to', to);
    params.set('period', period);
    const qs = params.toString() ? `?${params.toString()}` : '';
    apiClient.get<Expense[]>(`/shops/${activeShopId}/expenses?limit=200${qs}`)
      .then((res) => setExpenses(res.data ?? []))
      .catch(() => {})
      .finally(() => setLoading(false));
  };

  useEffect(() => {
    const range = resolveReportRange('month');
    setFrom(eatDateInput(range.from));
    setTo(eatDateInput(range.to));
  }, []);

  useEffect(() => { load();   }, [activeShopId, from, to, period]);

  const changePeriod = (next: ReportPeriod) => {
    setPeriod(next);
    if (next === 'custom') return;
    const range = resolveReportRange(next, from, to);
    setFrom(eatDateInput(range.from));
    setTo(eatDateInput(range.to));
  };

  useEffect(() => {
    if (!activeShopId) return;
    apiClient.get<ExpenseCategory[]>(`/shops/${activeShopId}/expense-categories`)
      .then((res) => setCategories(res.data ?? []))
      .catch(() => {});
    apiClient.get<PeopleOptions>(`/shops/${activeShopId}/people-options`)
      .then((res) => setPeopleOptions(res.data ?? null))
      .catch(() => {});
  }, [activeShopId]);

  // Keep both forms on a valid category when switching shops/categories.
  useEffect(() => {
    if (!categories.length) return;
    setForm((prev) => categories.some((c) => c.value === prev.category) ? prev : { ...prev, category: categories[0].value });
    setRecurringForm((prev) => categories.some((c) => c.value === prev.category) ? prev : { ...prev, category: categories[0].value });
  }, [categories]);

  const labelForCategory = useMemo(() => {
    const byValue = new Map(categories.map((c) => [c.value, c]));
    return (value: string) => {
      const category = byValue.get(value);
      return category ? categoryLabel(category, locale) : value;
    };
  }, [categories, locale]);

  const loadRecurring = () => {
    if (!activeShopId) return;
    setRecurringLoading(true);
    apiClient.get<RecurringExpense[]>(`/shops/${activeShopId}/recurring-expenses`)
      .then((res) => setRecurring(res.data ?? []))
      .catch(() => {})
      .finally(() => setRecurringLoading(false));
  };

  useEffect(() => { if (tab === 'recurring') loadRecurring();   }, [activeShopId, tab]);

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const [personType, personId] = form.person ? form.person.split(':') : ['', ''];
      const personName = personType === 'EMPLOYEE'
        ? peopleOptions?.employees.find((p) => p.id === personId)?.name
        : personType === 'SUPPLIER'
          ? peopleOptions?.suppliers.find((p) => p.id === personId)?.name
          : personType === 'CONTACT'
            ? peopleOptions?.contacts.find((p) => p.id === personId)?.name
            : personType === 'CUSTOMER'
              ? peopleOptions?.customers.find((p) => p.id === personId)?.name
              : undefined;
      await apiClient.post(`/shops/${activeShopId}/expenses`, {
        category: form.category,
        amount: Number(form.amount),
        description: form.description,
        expenseDate: form.expenseDate,
        paymentMethod: form.paymentMethod,
        personType: personType || undefined,
        personId: personId || undefined,
        personName: personName || undefined,
      });
      toast(t('createdSuccessfully'), 'success');
      setAddOpen(false);
      setForm({ category: 'Rent', amount: '', description: '', expenseDate: new Date().toISOString().slice(0, 10), paymentMethod: 'cash', person: '' });
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const deleteExpense = (e: Expense) => {
    setDeleteTarget(e);
    setDeleteReason('');
  };

  const confirmDelete = async () => {
    if (!deleteTarget) return;
    if (deleteReason.trim().length < 3) {
      toast(t('deleteReasonRequired'), 'error');
      return;
    }
    setDeleting(true);
    try {
      await apiClient.del(`/expenses/${deleteTarget.id}`, { reason: deleteReason.trim() });
      toast(t('deletedSuccessfully'), 'success');
      setDeleteTarget(null);
      setDeleteReason('');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setDeleting(false);
    }
  };

  const setApproval = async (e: Expense, status: 'APPROVED' | 'REJECTED') => {
    try {
      // Routes are singular: /approve and /reject (not /approved|/rejected).
      const action = status === 'APPROVED' ? 'approve' : 'reject';
      await apiClient.put(`/expenses/${e.id}/${action}`);
      toast(status === 'APPROVED' ? t('expenseApproved') : t('expenseRejected'), 'success');
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const submitRecurring = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const payload: Record<string, unknown> = { category: recurringForm.category, amount: Number(recurringForm.amount), frequency: recurringForm.frequency };
      if (recurringForm.frequency === 'WEEKLY') payload.dayOfWeek = Number(recurringForm.dayOfWeek);
      if (recurringForm.frequency === 'MONTHLY') payload.dayOfMonth = Number(recurringForm.dayOfMonth);
      await apiClient.post(`/shops/${activeShopId}/recurring-expenses`, payload);
      toast(t('createdSuccessfully'), 'success');
      setRecurringOpen(false);
      loadRecurring();
    } catch (err) {
      toast(errorMessage(err), 'error');
    } finally {
      setSubmitting(false);
    }
  };

  const toggleRecurring = async (r: RecurringExpense) => {
    try {
      await apiClient.put(`/shops/${activeShopId}/recurring-expenses/${r.id}/toggle`, {});
      loadRecurring();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const deleteRecurring = async (r: RecurringExpense) => {
    if (!window.confirm(`${t('delete')}?`)) return;
    try {
      await apiClient.del(`/shops/${activeShopId}/recurring-expenses/${r.id}`);
      loadRecurring();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const generateDue = async () => {
    try {
      await apiClient.post(`/shops/${activeShopId}/recurring-expenses/generate-due`, {});
      loadRecurring();
      load();
    } catch (err) {
      toast(errorMessage(err), 'error');
    }
  };

  const filteredExpenses = useMemo(() => {
    if (!statusFilter) return expenses;
    return expenses.filter((e) => (e.approvalStatus ?? 'APPROVED') === statusFilter);
  }, [expenses, statusFilter]);

  const total = useMemo(
    () => expenses.filter((e) => (e.approvalStatus ?? 'APPROVED') === 'APPROVED').reduce((s, e) => s + e.amount, 0),
    [expenses]
  );

  const byCategory = useMemo(() => {
    const map: Record<string, number> = {};
    for (const e of expenses) {
      if ((e.approvalStatus ?? 'APPROVED') !== 'APPROVED') continue;
      map[e.category] = (map[e.category] ?? 0) + e.amount;
    }
    return Object.entries(map).map(([category, total]) => ({ category, total }));
  }, [expenses]);

  const pendingCount = expenses.filter((e) => e.approvalStatus === 'PENDING').length;

  return (
    <PageWrapper title={t('expenses')} description={t('expenses')} breadcrumb={[t('businessOwner'), t('finance'), t('expenses')]}>
      <div className="flex flex-wrap items-center justify-between gap-3 mb-6">
        <div className="flex gap-2">
          {(['expenses', 'recurring'] as Tab[]).map((tb) => (
            <button key={tb} onClick={() => setTab(tb)} className={`px-4 py-2 rounded-lg text-sm font-medium border capitalize ${tab === tb ? 'bg-primary text-primary-foreground border-primary' : 'bg-card text-muted-foreground border-border hover:bg-muted'}`}>
              {tb === 'expenses' ? t('expenses') : t('recurring')}
            </button>
          ))}
        </div>
        <button onClick={() => { if (tab === 'expenses') setAddOpen(true); else setRecurringOpen(true); }} className="btn-navy inline-flex items-center gap-2">
          <Plus size={16} /> {t('add')}
        </button>
      </div>

      {tab === 'expenses' && (
        <>
          <PeriodSelector period={period} onChange={changePeriod} from={from} to={to} onFrom={setFrom} onTo={setTo} />
          <div className="flex flex-wrap items-center gap-3 mb-4">
            <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="input-field max-w-[160px]">
              <option value="">{t('all')}</option>
              <option value="PENDING">{t('pending')}</option>
              <option value="APPROVED">{t('approved')}</option>
              <option value="REJECTED">{t('rejected')}</option>
            </select>
          </div>

          <Stagger className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4 mb-6">
            <StaggerItem><StatsCard title={t('expenses')} value={formatCurrency(total)} tone="red" icon={<Receipt size={20} />} /></StaggerItem>
            <StaggerItem><StatsCard title={t('transactionsCount')} value={String(expenses.length)} tone="navy" /></StaggerItem>
            <StaggerItem><StatsCard title={t('pending')} value={String(pendingCount)} tone="gold" /></StaggerItem>
            {byCategory.slice(0, 1).map((c) => <StaggerItem key={c.category}><StatsCard title={labelForCategory(c.category)} value={formatCurrency(c.total)} tone="teal" /></StaggerItem>)}
          </Stagger>

          <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
            <ChartWrapper title={t('expenses')} subtitle={t('transactions')} className="lg:col-span-2">
              {loading ? (
                <SkeletonTable rows={6} />
              ) : filteredExpenses.length === 0 ? (
                <EmptyState icon={<Receipt size={22} />} title={t('noExpensesYet')} description={t('noExpensesDesc')} action={can('expenses:create') ? <button onClick={() => setAddOpen(true)} className="btn-navy inline-flex items-center gap-2"><Plus size={16} /> {t('addExpense')}</button> : undefined} />
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-sm">
                    <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur text-left text-xs uppercase tracking-wider text-subtle-foreground">
                      <tr>
                        <th className="px-4 py-2">{t('date')}</th>
                        <th className="px-4 py-2">{t('category')}</th>
                        <th className="px-4 py-2">{t('description')}</th>
                        <th className="px-4 py-2">{t('paymentMethod')}</th>
                        <th className="px-4 py-2">{t('status')}</th>
                        <th className="px-4 py-2 text-right">{t('amount')}</th>
                        <th className="px-4 py-2 text-right">{t('actions')}</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-border">
                      {filteredExpenses.map((e) => (
                        <tr key={e.id} className="hover:bg-muted transition-colors hover:shadow-[inset_3px_0_0_var(--secondary)]">
                          <td className="px-4 py-2 text-muted-foreground">{formatDate(e.expenseDate)}</td>
                          <td className="px-4 py-2"><span className="inline-block px-2 py-1 rounded-full text-xs font-medium bg-primary/10 text-primary">{labelForCategory(e.category)}</span></td>
                          <td className="px-4 py-2 text-muted-foreground">{e.description ?? '-'}</td>
                          <td className="px-4 py-2 text-muted-foreground capitalize">{paymentMethodLabel(t, e.paymentMethod ?? 'cash')}</td>
                          <td className="px-4 py-2">
                            {(e.approvalStatus ?? 'APPROVED') === 'PENDING' ? <Pill tone="amber">{t('pending')}</Pill> : (e.approvalStatus ?? 'APPROVED') === 'APPROVED' ? <Pill tone="green">{t('approved')}</Pill> : <Pill tone="red">{t('rejected')}</Pill>}
                          </td>
                          <td className="px-4 py-2 text-right font-semibold text-danger">{formatCurrency(e.amount)}</td>
                          <td className="px-4 py-2 text-right">
                            <div className="flex items-center justify-end gap-2">
                              {(e.approvalStatus ?? 'APPROVED') === 'PENDING' && (
                                <>
                                  <button onClick={() => setApproval(e, 'APPROVED')} className="text-secondary hover:underline" title={t('approve')}><Check size={14} /></button>
                                  <button onClick={() => setApproval(e, 'REJECTED')} className="text-danger hover:underline" title={t('reject')}><X size={14} /></button>
                                </>
                              )}
                              {can('expenses:delete') && (
                                <button onClick={() => deleteExpense(e)} className="text-danger hover:underline" title={t('delete')}><Trash2 size={14} /></button>
                              )}
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </ChartWrapper>

            <ChartWrapper title={t('byCategory')} subtitle={t('expenses')}>
              {byCategory.length === 0 ? (
                <EmptyState icon={<Receipt size={22} />} title={t('noExpensesYet')} description={t('noExpensesDesc')} />
              ) : (
                <ul className="divide-y divide-border">
                  {byCategory.map((c) => (
                    <li key={c.category} className="py-2 flex justify-between text-sm">
                      <span className="text-muted-foreground">{labelForCategory(c.category)}</span>
                      <span className="font-semibold text-foreground">{formatCurrency(c.total)}</span>
                    </li>
                  ))}
                </ul>
              )}
            </ChartWrapper>
          </div>
        </>
      )}

      {tab === 'recurring' && (
        <>
          <div className="flex items-center justify-between mb-4">
            <p className="text-sm text-muted-foreground">{t('recurring')}</p>
            <button onClick={generateDue} className="btn-teal inline-flex items-center gap-2 text-sm"><RefreshCw size={14} /> {t('create')}</button>
          </div>
          {recurringLoading ? (
            <SkeletonTable rows={5} />
          ) : recurring.length === 0 ? (
            <Reveal><div className="surface-card"><EmptyState icon={<Receipt size={22} />} title={t('noExpensesYet')} description={t('noExpensesDesc')} /></div></Reveal>
          ) : (
            <Reveal><div className="surface-card overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="sticky top-0 z-10 bg-muted/80 backdrop-blur text-left text-xs uppercase tracking-wider text-subtle-foreground">
                  <tr><th className="px-4 py-3">{t('category')}</th><th className="px-4 py-3 text-right">{t('amount')}</th><th className="px-4 py-3">{t('frequency')}</th><th className="px-4 py-3">{t('date')}</th><th className="px-4 py-3">{t('status')}</th><th className="px-4 py-3 text-right">{t('actions')}</th></tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {recurring.map((r) => (
                    <tr key={r.id} className="hover:bg-muted transition-colors hover:shadow-[inset_3px_0_0_var(--secondary)]">
                      <td className="px-4 py-3 font-medium text-foreground">{r.category}</td>
                      <td className="px-4 py-3 text-right font-semibold text-danger">{formatCurrency(r.amount)}</td>
                      <td className="px-4 py-3 text-muted-foreground capitalize">{t(r.frequency.toLowerCase())}</td>
                      <td className="px-4 py-3 text-muted-foreground">{formatDate(r.nextDate)}</td>
                      <td className="px-4 py-3"><Pill tone={r.isActive ? 'green' : 'gray'}>{r.isActive ? t('active') : t('inactive')}</Pill></td>
                      <td className="px-4 py-3">
                        <div className="flex items-center justify-end gap-3">
                          <button onClick={() => toggleRecurring(r)} className="text-xs font-medium text-primary hover:underline">{r.isActive ? t('cancel') : t('activate')}</button>
                          <button onClick={() => deleteRecurring(r)} className="text-xs font-medium text-danger hover:underline">{t('delete')}</button>
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div></Reveal>
          )}
        </>
      )}

      <Modal open={addOpen} title={t('addExpense')} onClose={() => setAddOpen(false)}>
        <form onSubmit={submit} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('category')}</label>
            <ExpenseCategorySelect
              shopId={activeShopId ?? ''}
              value={form.category}
              onChange={(value) => setForm({ ...form, category: value })}
              categories={categories}
              onCreated={(category) => setCategories((prev) => [...prev, category])}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('amount')}</label>
            <input required type="number" min={1} value={form.amount} onChange={(e) => setForm({ ...form, amount: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('date')}</label>
            <input type="date" value={form.expenseDate} onChange={(e) => setForm({ ...form, expenseDate: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('paymentMethod')}</label>
            <select value={form.paymentMethod} onChange={(e) => setForm({ ...form, paymentMethod: e.target.value })} className="input-field">
              <option value="cash">{t('cash')}</option>
              <option value="mobile">{t('mobileMoney')}</option>
              <option value="bank">{t('bank')}</option>
              <option value="card">{t('card')}</option>
            </select>
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('description')}</label>
            <input value={form.description} onChange={(e) => setForm({ ...form, description: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('expensePerson')}</label>
            <select value={form.person} onChange={(e) => setForm({ ...form, person: e.target.value })} className="input-field">
              <option value="">—</option>
              {peopleOptions?.employees.length ? <optgroup label={t('employees')}>{peopleOptions.employees.map((p) => <option key={`EMPLOYEE:${p.id}`} value={`EMPLOYEE:${p.id}`}>{p.name}</option>)}</optgroup> : null}
              {peopleOptions?.suppliers.length ? <optgroup label={t('suppliers')}>{peopleOptions.suppliers.map((p) => <option key={`SUPPLIER:${p.id}`} value={`SUPPLIER:${p.id}`}>{p.name}</option>)}</optgroup> : null}
              {peopleOptions?.contacts.filter((p) => p.type === 'LENDER').length ? <optgroup label={t('lenders')}>{peopleOptions.contacts.filter((p) => p.type === 'LENDER').map((p) => <option key={`CONTACT:${p.id}`} value={`CONTACT:${p.id}`}>{p.name}</option>)}</optgroup> : null}
              {peopleOptions?.contacts.filter((p) => p.type !== 'LENDER').length ? <optgroup label={t('others')}>{peopleOptions.contacts.filter((p) => p.type !== 'LENDER').map((p) => <option key={`CONTACT:${p.id}`} value={`CONTACT:${p.id}`}>{p.name}</option>)}</optgroup> : null}
            </select>
          </div>
          <button type="submit" disabled={submitting} className="btn-navy w-full">{submitting ? t('loading') : t('save')}</button>
        </form>
      </Modal>

      <Modal open={recurringOpen} title={t('recurring')} onClose={() => setRecurringOpen(false)}>
        <form onSubmit={submitRecurring} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('category')}</label>
            <ExpenseCategorySelect
              shopId={activeShopId ?? ''}
              value={recurringForm.category}
              onChange={(value) => setRecurringForm({ ...recurringForm, category: value })}
              categories={categories}
              onCreated={(category) => setCategories((prev) => [...prev, category])}
            />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('amount')}</label>
            <input required type="number" min={1} value={recurringForm.amount} onChange={(e) => setRecurringForm({ ...recurringForm, amount: e.target.value })} className="input-field" />
          </div>
          <div>
            <label className="block text-sm font-medium text-foreground mb-1">{t('frequency')}</label>
            <select value={recurringForm.frequency} onChange={(e) => setRecurringForm({ ...recurringForm, frequency: e.target.value })} className="input-field">
              <option value="DAILY">{t('daily')}</option>
              <option value="WEEKLY">{t('weekly')}</option>
              <option value="MONTHLY">{t('monthly')}</option>
            </select>
          </div>
          {recurringForm.frequency === 'MONTHLY' && (
            <div>
              <label className="block text-sm font-medium text-foreground mb-1">{t('dayOfMonth')}</label>
              <input type="number" min={1} max={28} value={recurringForm.dayOfMonth} onChange={(e) => setRecurringForm({ ...recurringForm, dayOfMonth: e.target.value })} className="input-field" />
            </div>
          )}
          <button type="submit" disabled={submitting} className="btn-navy w-full">{submitting ? t('loading') : t('save')}</button>
        </form>
      </Modal>

      <Modal open={!!deleteTarget} title={t('confirmDelete')} onClose={() => setDeleteTarget(null)}>
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-sm text-muted-foreground">
              {labelForCategory(deleteTarget.category)} — {formatCurrency(deleteTarget.amount)} · {formatDate(deleteTarget.expenseDate)}
            </p>
            <div>
              <label className="mb-1 block text-sm font-medium text-foreground">{t('deleteReasonLabel')}</label>
              <textarea value={deleteReason} onChange={(e) => setDeleteReason(e.target.value)} className="input-field min-h-[72px]" />
            </div>
            <div className="flex gap-3">
              <button onClick={() => setDeleteTarget(null)} className="btn-outline flex-1">{t('cancel')}</button>
              <button onClick={confirmDelete} disabled={deleting} className="flex-1 rounded-lg bg-danger px-4 py-2 text-sm font-semibold text-white disabled:opacity-50">
                {deleting ? t('loading') : t('confirmDelete')}
              </button>
            </div>
          </div>
        )}
      </Modal>

    </PageWrapper>
  );
}
