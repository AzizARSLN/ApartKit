import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { FileText, Plus, Trash2, Upload } from "lucide-react";
import { type FormEvent, useMemo, useRef, useState } from "react";
import { EmptyState, ErrorState, FormError, formatDateTr, LoadingRows, PageHeader } from "../components/ui";
import { api, apiUpload, formatMoney, loadSession } from "../lib/api";
import { expenseStatusLabel } from "../lib/statusLabels";

type ExpenseCategory = { id: number; code: string; name: string };

type ExpenseRow = {
  id: number;
  expenseDate: string;
  categoryId: number;
  categoryCode: string | null;
  categoryName: string | null;
  title: string | null;
  amount: string;
  paymentStatus: string;
  period: string | null;
  description: string | null;
  documentName: string | null;
  documentMime: string | null;
  hasDocument: boolean;
  status: string;
  bankTransactionId: number | null;
};

function normalizeMoneyInput(raw: string): string {
  const cleaned = raw.trim().replace(/\s/g, "").replace(",", ".");
  if (!/^\d+(\.\d{1,2})?$/.test(cleaned)) {
    throw new Error("Tutar geçersiz (örn. 1250.50)");
  }
  const [whole, frac = ""] = cleaned.split(".");
  return `${whole}.${(frac + "00").slice(0, 2)}`;
}

async function openExpenseDocument(expenseId: number, fileName: string | null) {
  const session = loadSession();
  const base = import.meta.env.VITE_API_BASE_URL ?? "/api/v1";
  const res = await fetch(`${base}/expenses/${expenseId}/document`, {
    headers: session?.accessToken ? { Authorization: `Bearer ${session.accessToken}` } : {},
  });
  if (!res.ok) throw new Error("Belge indirilemedi.");
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const w = window.open(url, "_blank");
  if (!w) {
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName ?? `gider-belge-${expenseId}`;
    document.body.appendChild(a);
    a.click();
    a.remove();
  }
  window.setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

export function ExpensesPage() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<"expenses" | "groups">("expenses");

  // Filters
  const [filterCategoryId, setFilterCategoryId] = useState("");
  const [fromDate, setFromDate] = useState("");
  const [toDate, setToDate] = useState("");

  // New Expense Form
  const [expDate, setExpDate] = useState(() => new Date().toISOString().slice(0, 10));
  const [expCategoryId, setExpCategoryId] = useState("");
  const [expTitle, setExpTitle] = useState("");
  const [expAmount, setExpAmount] = useState("");
  const [expDescription, setExpDescription] = useState("");
  const [expFile, setExpFile] = useState<File | null>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);

  // Group Form
  const [groupCode, setGroupCode] = useState("");
  const [groupName, setGroupName] = useState("");
  const [editingGroup, setEditingGroup] = useState<ExpenseCategory | null>(null);

  // Messages
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const kurumQuery = useQuery({
    queryKey: ["kurum-me"],
    queryFn: () => api<{ id: number; siteId: number | null }>("/kurum/me"),
  });
  const siteId = kurumQuery.data?.siteId ?? undefined;

  const categoriesQuery = useQuery({
    queryKey: ["expense-categories"],
    queryFn: () => api<ExpenseCategory[]>("/expense-categories"),
  });

  const expensesQuery = useQuery({
    queryKey: ["expenses", siteId, filterCategoryId, fromDate, toDate],
    enabled: !!siteId,
    queryFn: () => {
      const params = new URLSearchParams({ siteId: String(siteId) });
      if (filterCategoryId) params.set("categoryId", filterCategoryId);
      if (fromDate) params.set("fromDate", fromDate);
      if (toDate) params.set("toDate", toDate);
      return api<ExpenseRow[]>(`/expenses?${params}`);
    },
  });

  const categories = categoriesQuery.data ?? [];
  const items = expensesQuery.data ?? [];

  const totalAmount = useMemo(() => {
    let sum = 0;
    for (const row of items) {
      if (row.status !== "CANCELLED") sum += Number(row.amount || 0);
    }
    return sum;
  }, [items]);

  const refresh = async () => {
    await Promise.all([
      qc.invalidateQueries({ queryKey: ["expenses"] }),
      qc.invalidateQueries({ queryKey: ["expense-periods"] }),
      qc.invalidateQueries({ queryKey: ["expense-categories"] }),
    ]);
  };

  const createExpense = useMutation({
    mutationFn: async () => {
      if (!siteId) throw new Error("Site bulunamadı.");
      const catId = Number(expCategoryId || categories[0]?.id);
      if (!catId) throw new Error("Önce bir gider grubu tanımlayın.");
      const amount = normalizeMoneyInput(expAmount);
      const created = await api<{ id: number }>("/expenses", {
        method: "POST",
        body: JSON.stringify({
          siteId,
          expenseDate: expDate,
          categoryId: catId,
          title: expTitle.trim() || null,
          amount,
          description: expDescription.trim() || null,
          paymentStatus: "PAID",
        }),
      });
      if (expFile) {
        const form = new FormData();
        form.append("file", expFile);
        await apiUpload(`/expenses/${created.id}/document`, form);
      }
      return created;
    },
    onSuccess: async () => {
      setExpTitle("");
      setExpAmount("");
      setExpDescription("");
      setExpFile(null);
      if (fileInputRef.current) fileInputRef.current.value = "";
      setError(null);
      setMessage("Gider kaydedildi.");
      await refresh();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Gider kaydedilemedi."),
  });

  const uploadDoc = useMutation({
    mutationFn: async ({ id, file }: { id: number; file: File }) => {
      const form = new FormData();
      form.append("file", file);
      return apiUpload(`/expenses/${id}/document`, form);
    },
    onSuccess: async () => {
      setError(null);
      setMessage("Gider belgesi yüklendi.");
      await refresh();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Belge yüklenemedi."),
  });

  const deleteDoc = useMutation({
    mutationFn: (id: number) => api(`/expenses/${id}/document`, { method: "DELETE" }),
    onSuccess: async () => {
      setMessage("Belge silindi.");
      await refresh();
    },
  });

  const cancelExpense = useMutation({
    mutationFn: (id: number) =>
      api(`/expenses/${id}/cancel`, { method: "POST", body: JSON.stringify({}) }),
    onSuccess: async () => {
      setMessage("Gider iptal edildi.");
      await refresh();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "İptal başarısız."),
  });

  const saveGroup = useMutation({
    mutationFn: async () => {
      if (editingGroup) {
        return api(`/expense-categories/${editingGroup.id}`, {
          method: "PATCH",
          body: JSON.stringify({ code: groupCode.trim(), name: groupName.trim() }),
        });
      }
      return api("/expense-categories", {
        method: "POST",
        body: JSON.stringify({ code: groupCode.trim(), name: groupName.trim() }),
      });
    },
    onSuccess: async () => {
      setGroupCode("");
      setGroupName("");
      setEditingGroup(null);
      setError(null);
      setMessage("Gider grubu kaydedildi.");
      await refresh();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Grup kaydedilemedi."),
  });

  const deleteGroup = useMutation({
    mutationFn: (id: number) => api(`/expense-categories/${id}`, { method: "DELETE" }),
    onSuccess: async () => {
      setError(null);
      setMessage("Gider grubu silindi.");
      await refresh();
    },
    onError: (err) => setError(err instanceof Error ? err.message : "Grup silinemedi."),
  });

  const handleExpenseSubmit = (e: FormEvent) => {
    e.preventDefault();
    createExpense.mutate();
  };

  const handleGroupSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!groupCode.trim() || !groupName.trim()) return;
    saveGroup.mutate();
  };

  return (
    <div className="page">
      <PageHeader
        title="Giderler"
        description="Gider gruplarını tanımlayın, tarih bazlı gider başlığı, açıklama, tutar ve gider belgesi dosyası ile kayıt altına alın."
        actions={
          <div className="rounded-[14px] bg-[var(--accent-soft)] px-4 py-2 text-right">
            <div className="muted text-[11px]">Listelenen toplam</div>
            <div className="text-xl font-semibold">{formatMoney(totalAmount)}</div>
          </div>
        }
      />

      <div className="flex flex-wrap gap-2 rise">
        <button
          type="button"
          className={`btn ${tab === "expenses" ? "" : "btn-ghost"}`}
          onClick={() => setTab("expenses")}
        >
          Gider Kayıtları ({items.length})
        </button>
        <button
          type="button"
          className={`btn ${tab === "groups" ? "" : "btn-ghost"}`}
          onClick={() => setTab("groups")}
        >
          Gider Grupları ({categories.length})
        </button>
      </div>

      {message ? <p className="text-sm text-[var(--success)]">{message}</p> : null}
      {error ? <p className="text-sm text-[var(--danger)]">{error}</p> : null}

      {tab === "groups" ? (
        <div className="space-y-4">
          <section className="surface p-4 space-y-3 rise">
            <h2 className="font-semibold text-base flex items-center gap-2">
              <Plus size={16} /> {editingGroup ? "Gider Grubunu Düzenle" : "Yeni Gider Grubu Tanımla"}
            </h2>
            <form onSubmit={handleGroupSubmit} className="grid grid-cols-1 md:grid-cols-4 gap-3 items-end">
              <label className="text-xs muted space-y-1">
                <span>Grup Kodu *</span>
                <input
                  className="input"
                  required
                  placeholder="ELEKTRIK"
                  value={groupCode}
                  onChange={(e) => setGroupCode(e.target.value)}
                />
              </label>
              <label className="text-xs muted space-y-1 md:col-span-2">
                <span>Grup Adı *</span>
                <input
                  className="input"
                  required
                  placeholder="Elektrik ve Aydınlatma Giderleri"
                  value={groupName}
                  onChange={(e) => setGroupName(e.target.value)}
                />
              </label>
              <div className="flex gap-2">
                <button className="btn flex-1" type="submit" disabled={saveGroup.isPending}>
                  {editingGroup ? "Güncelle" : "Ekle"}
                </button>
                {editingGroup ? (
                  <button
                    className="btn btn-ghost"
                    type="button"
                    onClick={() => {
                      setEditingGroup(null);
                      setGroupCode("");
                      setGroupName("");
                    }}
                  >
                    Vazgeç
                  </button>
                ) : null}
              </div>
            </form>
            <FormError error={saveGroup.error || deleteGroup.error} />
          </section>

          <section className="table-wrap rise">
            {categoriesQuery.isLoading ? (
              <LoadingRows rows={4} />
            ) : categories.length === 0 ? (
              <EmptyState title="Henüz gider grubu yok" hint="Yukarıdaki formdan ilk gider grubunu ekleyin." />
            ) : (
              <table className="data">
                <thead>
                  <tr>
                    <th>Kod</th>
                    <th>Gider Grubu Adı</th>
                    <th className="text-right">İşlem</th>
                  </tr>
                </thead>
                <tbody>
                  {categories.map((c) => (
                    <tr key={c.id}>
                      <td className="font-mono text-xs">{c.code}</td>
                      <td className="font-medium">{c.name}</td>
                      <td className="text-right whitespace-nowrap">
                        <button
                          className="btn btn-ghost btn-sm mr-1"
                          type="button"
                          onClick={() => {
                            setEditingGroup(c);
                            setGroupCode(c.code);
                            setGroupName(c.name);
                          }}
                        >
                          Düzenle
                        </button>
                        <button
                          className="btn btn-ghost btn-sm text-[var(--danger)]"
                          type="button"
                          onClick={() => {
                            if (confirm(`"${c.name}" gider grubu silinsin mi?`)) {
                              deleteGroup.mutate(c.id);
                            }
                          }}
                        >
                          <Trash2 size={14} />
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            )}
          </section>
        </div>
      ) : (
        <div className="space-y-4">
          <section className="surface p-4 space-y-3 rise">
            <h2 className="font-semibold text-base flex items-center gap-2">
              <Plus size={16} /> Yeni Gider Ekle
            </h2>
            <form onSubmit={handleExpenseSubmit} className="grid grid-cols-1 md:grid-cols-6 gap-3 items-end">
              <label className="text-xs muted space-y-1">
                <span>Tarih *</span>
                <input className="input" type="date" required value={expDate} onChange={(e) => setExpDate(e.target.value)} />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Gider Grubu *</span>
                <select
                  className="input"
                  required
                  value={expCategoryId || String(categories[0]?.id ?? "")}
                  onChange={(e) => setExpCategoryId(e.target.value)}
                >
                  {categories.length === 0 ? <option value="">Önce grup tanımlayın</option> : null}
                  {categories.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name}
                    </option>
                  ))}
                </select>
              </label>
              <label className="text-xs muted space-y-1 md:col-span-2">
                <span>Gider Başlığı *</span>
                <input
                  className="input"
                  required
                  placeholder="Örn. Ortak Alan Elektrik Faturası"
                  value={expTitle}
                  onChange={(e) => setExpTitle(e.target.value)}
                />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Tutar (TL) *</span>
                <input
                  className="input text-right"
                  inputMode="decimal"
                  required
                  placeholder="1250.00"
                  value={expAmount}
                  onChange={(e) => setExpAmount(e.target.value)}
                />
              </label>
              <label className="text-xs muted space-y-1">
                <span>Gider Belgesi</span>
                <input
                  ref={fileInputRef}
                  className="input text-xs py-1.5"
                  type="file"
                  accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.doc,.docx"
                  onChange={(e) => setExpFile(e.target.files?.[0] ?? null)}
                />
              </label>
              <label className="text-xs muted space-y-1 md:col-span-5">
                <span>Açıklama</span>
                <input
                  className="input"
                  placeholder="Gider detayı, fatura no, tedarikçi notu..."
                  value={expDescription}
                  onChange={(e) => setExpDescription(e.target.value)}
                />
              </label>
              <button className="btn w-full" type="submit" disabled={createExpense.isPending || categories.length === 0}>
                {createExpense.isPending ? "Kaydediliyor…" : "Gider Ekle"}
              </button>
            </form>
            <FormError error={createExpense.error} />
          </section>

          <section className="surface p-3 flex flex-wrap gap-3 items-end rise">
            <label className="text-xs muted space-y-1">
              <span>Başlangıç Tarihi</span>
              <input className="input" type="date" value={fromDate} onChange={(e) => setFromDate(e.target.value)} />
            </label>
            <label className="text-xs muted space-y-1">
              <span>Bitiş Tarihi</span>
              <input className="input" type="date" value={toDate} onChange={(e) => setToDate(e.target.value)} />
            </label>
            <label className="text-xs muted space-y-1 min-w-[200px]">
              <span>Gider Grubu</span>
              <select className="input" value={filterCategoryId} onChange={(e) => setFilterCategoryId(e.target.value)}>
                <option value="">Tümü</option>
                {categories.map((c) => (
                  <option key={c.id} value={c.id}>
                    {c.name}
                  </option>
                ))}
              </select>
            </label>
            {(fromDate || toDate || filterCategoryId) ? (
              <button
                className="btn btn-ghost btn-sm"
                type="button"
                onClick={() => {
                  setFromDate("");
                  setToDate("");
                  setFilterCategoryId("");
                }}
              >
                Filtreleri Temizle
              </button>
            ) : null}
          </section>

          {expensesQuery.isError ? <ErrorState error={expensesQuery.error} onRetry={() => expensesQuery.refetch()} /> : null}

          <section className="table-wrap rise">
            {expensesQuery.isLoading ? (
              <LoadingRows rows={5} />
            ) : items.length === 0 ? (
              <EmptyState
                title="Gider kaydı bulunamadı"
                hint="Yukarıdaki formdan tarih, gider grubu, başlık ve belge ekleyerek yeni gider oluşturun."
              />
            ) : (
              <table className="data">
                <thead>
                  <tr>
                    <th>Tarih</th>
                    <th>Gider Grubu</th>
                    <th>Gider Başlığı</th>
                    <th>Açıklama</th>
                    <th className="money">Tutar</th>
                    <th>Belge</th>
                    <th>Kaynak</th>
                    <th>Durum</th>
                    <th></th>
                  </tr>
                </thead>
                <tbody>
                  {items.map((e) => {
                    const cancelled = e.status === "CANCELLED";
                    return (
                      <tr key={e.id}>
                        <td className="whitespace-nowrap">{formatDateTr(e.expenseDate)}</td>
                        <td>{e.categoryName ?? e.categoryCode ?? "—"}</td>
                        <td className="font-medium">{e.title ?? "—"}</td>
                        <td className="max-w-[260px] truncate muted">{e.description ?? "—"}</td>
                        <td className="money whitespace-nowrap">{formatMoney(e.amount)}</td>
                        <td className="whitespace-nowrap">
                          {e.hasDocument ? (
                            <div className="flex items-center gap-1">
                              <button
                                className="btn btn-ghost btn-sm"
                                type="button"
                                onClick={() =>
                                  openExpenseDocument(e.id, e.documentName).catch((err) =>
                                    setError(err instanceof Error ? err.message : "Belge açılamadı."),
                                  )
                                }
                              >
                                <FileText size={14} /> Belge
                              </button>
                              {!cancelled ? (
                                <button
                                  className="btn btn-ghost btn-sm text-[var(--danger)]"
                                  type="button"
                                  aria-label="Belgeyi sil"
                                  onClick={() => deleteDoc.mutate(e.id)}
                                >
                                  <Trash2 size={13} />
                                </button>
                              ) : null}
                            </div>
                          ) : !cancelled ? (
                            <label className="btn btn-ghost btn-sm cursor-pointer">
                              <Upload size={13} /> Ekle
                              <input
                                type="file"
                                className="hidden"
                                accept=".pdf,.png,.jpg,.jpeg,.webp,.xlsx,.xls,.csv,.doc,.docx"
                                onChange={(ev) => {
                                  const f = ev.target.files?.[0];
                                  if (f) uploadDoc.mutate({ id: e.id, file: f });
                                  ev.target.value = "";
                                }}
                              />
                            </label>
                          ) : (
                            "—"
                          )}
                        </td>
                        <td>{e.bankTransactionId ? "Banka" : "Manuel"}</td>
                        <td>
                          <span className="badge">{expenseStatusLabel(e.status)}</span>
                        </td>
                        <td className="whitespace-nowrap text-right">
                          {!cancelled ? (
                            <button
                              className="btn btn-ghost btn-sm"
                              type="button"
                              onClick={() => {
                                if (confirm("Gider iptal edilsin mi?")) {
                                  cancelExpense.mutate(e.id);
                                }
                              }}
                            >
                              İptal
                            </button>
                          ) : null}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
