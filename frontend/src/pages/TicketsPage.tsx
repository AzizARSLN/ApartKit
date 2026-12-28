import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowLeft, MessageSquare, Plus } from "lucide-react";
import { type FormEvent, useMemo, useState } from "react";
import { useAuth } from "../auth/AuthContext";
import { Drawer, Field } from "../components/Drawer";
import { EmptyState, ErrorState, FormError, formatDateTr, LoadingRows, PageHeader } from "../components/ui";
import { api } from "../lib/api";
import { siteTitle } from "../lib/siteTitle";
import {
  ageText,
  CATEGORIES,
  filterTickets,
  labelOf,
  PRIORITIES,
  sortTickets,
  STATUSES,
  type Ticket,
} from "../lib/tickets";
import { unitLabel, useUnits } from "../lib/units";
import { useSiteId } from "../lib/useSite";

type Comment = { isPublic: boolean; id: number; body: string; createdAt: string; authorName: string | null };
type Employee = { id: number; firstName: string; lastName: string };

function useEmployees(siteId: number | undefined) {
  const { can } = useAuth();
  return useQuery({
    queryKey: ["employees", siteId],
    enabled: !!siteId && can("employee:manage"),
    queryFn: () => api<Employee[]>(`/employees?siteId=${siteId}`),
  });
}

function DoorPlate({ unitNo }: { unitNo: string | null }) {
  return (
    <span className={`door-plate ${unitNo ? "" : "is-common"}`}>
      <span className="sr-only">{unitNo ? "Daire " : ""}</span>
      {unitNo ?? "Ortak"}
    </span>
  );
}

function TicketRow({
  ticket,
  selected,
  showStatus,
  onSelect,
}: {
  ticket: Ticket;
  selected: boolean;
  showStatus: boolean;
  onSelect: () => void;
}) {
  const raised = ticket.priority === "URGENT" || ticket.priority === "HIGH";
  return (
    <li>
      <button type="button" className="ticket-row" aria-pressed={selected} onClick={onSelect}>
        <DoorPlate unitNo={ticket.unitNo} />
        <span className="ticket-main">
          <span className="ticket-title">{ticket.title}</span>
          {ticket.description ? <span className="ticket-excerpt">{ticket.description}</span> : null}
          <span className="ticket-meta">
            <span>{labelOf(CATEGORIES, ticket.category)}</span>
            {ticket.createdByName ? <span>{siteTitle(ticket.createdByName)}</span> : null}
            <span>{ageText(ticket.createdAt)}</span>
            {ticket.commentCount > 0 ? (
              <span className="inline-flex items-center gap-1">
                <MessageSquare size={14} aria-hidden />
                <span className="sr-only">Yazışma: </span>
                {ticket.commentCount}
              </span>
            ) : null}
          </span>
        </span>
        {showStatus || raised ? (
          <span className="ticket-side">
            {showStatus ? (
              <span className={`ticket-status is-${ticket.status.toLowerCase()}`}>{labelOf(STATUSES, ticket.status)}</span>
            ) : null}
            {raised ? (
              <span className={`badge ${ticket.priority === "URGENT" ? "badge-danger" : "badge-warn"}`}>
                {ticket.priority === "URGENT" ? "Acil" : "Öncelikli"}
              </span>
            ) : null}
          </span>
        ) : null}
      </button>
    </li>
  );
}

function TicketDetail({
  ticket,
  employees,
  onBack,
  onChanged,
}: {
  ticket: Ticket;
  employees: Employee[];
  onBack: () => void;
  onChanged: () => Promise<void>;
}) {
  const qc = useQueryClient();
  const [body, setBody] = useState("");
  const [isPublic, setIsPublic] = useState(ticket.fromResident);
  const comments = useQuery({
    queryKey: ["ticket-comments", ticket.id],
    queryFn: () => api<Comment[]>(`/tickets/${ticket.id}/comments`),
  });
  const patch = useMutation({
    mutationFn: (change: Partial<Pick<Ticket, "status" | "priority" | "assignedEmployeeId">>) =>
      api(`/tickets/${ticket.id}`, { method: "PATCH", body: JSON.stringify(change) }),
    onSuccess: onChanged,
  });
  const addComment = useMutation({
    mutationFn: () =>
      api(`/tickets/${ticket.id}/comments`, { method: "POST", body: JSON.stringify({ body: body.trim(), isPublic }) }),
    onSuccess: async () => {
      setBody("");
      await Promise.all([qc.invalidateQueries({ queryKey: ["ticket-comments", ticket.id] }), onChanged()]);
    },
  });

  return (
    <article className="surface ticket-detail" aria-label={ticket.title}>
      <button type="button" className="btn btn-ghost btn-sm ticket-back" onClick={onBack}>
        <ArrowLeft size={16} aria-hidden /> Listeye dön
      </button>
      <header className="ticket-detail-head">
        <DoorPlate unitNo={ticket.unitNo} />
        <div className="min-w-0">
          <h2>{ticket.title}</h2>
          <p className="muted">
            {labelOf(CATEGORIES, ticket.category)}
            {ticket.createdByName ? `, ${siteTitle(ticket.createdByName)}` : ""}, {formatDateTr(ticket.createdAt)}
          </p>
        </div>
      </header>
      {ticket.description ? <p className="ticket-text">{ticket.description}</p> : null}

      <div className="choices" role="group" aria-label="Durum">
        {STATUSES.map((s) => (
          <button
            key={s.value}
            type="button"
            aria-pressed={ticket.status === s.value}
            disabled={patch.isPending}
            onClick={() => ticket.status !== s.value && patch.mutate({ status: s.value })}
          >
            {s.label}
          </button>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <Field label="Öncelik">
          <select
            className="select"
            value={ticket.priority}
            disabled={patch.isPending}
            onChange={(e) => patch.mutate({ priority: e.target.value })}
          >
            {PRIORITIES.map((p) => (
              <option key={p.value} value={p.value}>
                {p.label}
              </option>
            ))}
          </select>
        </Field>
        {employees.length > 0 ? (
          <Field label="İlgilenen">
            <select
              className="select"
              value={ticket.assignedEmployeeId ?? ""}
              disabled={patch.isPending}
              onChange={(e) => patch.mutate({ assignedEmployeeId: e.target.value ? Number(e.target.value) : null })}
            >
              <option value="">Kimse atanmadı</option>
              {employees.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.firstName} {p.lastName}
                </option>
              ))}
            </select>
          </Field>
        ) : null}
      </div>
      <FormError error={patch.error} />

      <section className="ticket-thread">
        <h3>{ticket.fromResident ? "Yazışma" : "Notlar"}</h3>
        {comments.isLoading ? <LoadingRows rows={1} /> : null}
        {comments.isError ? <ErrorState error={comments.error} onRetry={() => void comments.refetch()} /> : null}
        {comments.data?.length === 0 ? (
          <p className="muted">{ticket.fromResident ? "Henüz yanıt yazılmadı." : "Henüz not yok."}</p>
        ) : null}
        <ul className="bare-list">
          {comments.data?.map((c) => (
            <li
              key={c.id}
              className={`ticket-message ${!c.isPublic ? "is-note" : c.authorName === ticket.createdByName ? "" : "is-reply"}`}
            >
              <p>{c.body}</p>
              <small className="muted">
                {siteTitle(c.authorName ?? "Silinmiş hesap")}, {formatDateTr(c.createdAt)}
                {ticket.fromResident && !c.isPublic ? " (yalnızca yönetim görür)" : ""}
              </small>
            </li>
          ))}
        </ul>
        <form
          className="space-y-3"
          onSubmit={(e) => {
            e.preventDefault();
            if (body.trim()) addComment.mutate();
          }}
        >
          <textarea
            className="input"
            rows={3}
            placeholder={isPublic ? "Sakine yanıt yazın" : "Yönetim için not yazın"}
            aria-label={isPublic ? "Sakine yanıt" : "Not"}
            value={body}
            onChange={(e) => setBody(e.target.value)}
          />
          <FormError error={addComment.error} />
          <div className="flex flex-wrap items-center justify-between gap-3">
            {ticket.fromResident ? (
              <label className="check">
                <input type="checkbox" checked={isPublic} onChange={(e) => setIsPublic(e.target.checked)} />
                Sakin de görsün
              </label>
            ) : (
              <span />
            )}
            <button className="btn" disabled={!body.trim() || addComment.isPending}>
              {isPublic ? "Yanıtı gönder" : "Notu kaydet"}
            </button>
          </div>
        </form>
      </section>
    </article>
  );
}

function NewTicket({
  siteId,
  employees,
  onClose,
  onCreated,
}: {
  siteId: number;
  employees: Employee[];
  onClose: () => void;
  onCreated: (id: number) => void;
}) {
  const units = useUnits(siteId);
  const [form, setForm] = useState({
    title: "",
    description: "",
    unitId: "",
    category: "FAULT",
    priority: "NORMAL",
    employeeId: "",
  });
  const set = (key: keyof typeof form) => (e: { target: { value: string } }) =>
    setForm((prev) => ({ ...prev, [key]: e.target.value }));
  const create = useMutation({
    mutationFn: () =>
      api<{ id: number }>("/tickets", {
        method: "POST",
        body: JSON.stringify({
          siteId,
          title: form.title.trim(),
          description: form.description.trim() || null,
          unitId: form.unitId ? Number(form.unitId) : null,
          category: form.category,
          priority: form.priority,
          assignedEmployeeId: form.employeeId ? Number(form.employeeId) : null,
        }),
      }),
    onSuccess: (created) => onCreated(created.id),
  });
  function onSubmit(e: FormEvent) {
    e.preventDefault();
    if (form.title.trim()) create.mutate();
  }

  return (
    <Drawer title="Yeni talep" onClose={onClose}>
      <form className="drawer-section space-y-4" onSubmit={onSubmit}>
        <Field label="Konu">
          <input
            className="input"
            data-autofocus
            required
            maxLength={255}
            placeholder="Örn. Asansör 3. katta kalıyor"
            value={form.title}
            onChange={set("title")}
          />
        </Field>
        <Field label="Açıklama">
          <textarea className="input" rows={4} value={form.description} onChange={set("description")} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field label="Yer">
            <select className="select" value={form.unitId} onChange={set("unitId")}>
              <option value="">Ortak alan</option>
              {units.data?.map((u) => (
                <option key={u.id} value={u.id}>
                  {unitLabel(u)}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Tür">
            <select className="select" value={form.category} onChange={set("category")}>
              {CATEGORIES.map((c) => (
                <option key={c.value} value={c.value}>
                  {c.label}
                </option>
              ))}
            </select>
          </Field>
          <Field label="Öncelik">
            <select className="select" value={form.priority} onChange={set("priority")}>
              {PRIORITIES.map((p) => (
                <option key={p.value} value={p.value}>
                  {p.label}
                </option>
              ))}
            </select>
          </Field>
          {employees.length > 0 ? (
            <Field label="İlgilenen">
              <select className="select" value={form.employeeId} onChange={set("employeeId")}>
                <option value="">Kimse atanmadı</option>
                {employees.map((p) => (
                  <option key={p.id} value={p.id}>
                    {p.firstName} {p.lastName}
                  </option>
                ))}
              </select>
            </Field>
          ) : null}
        </div>
        <FormError error={units.error ?? create.error} />
        <button className="btn" disabled={!form.title.trim() || create.isPending}>
          Talebi aç
        </button>
      </form>
    </Drawer>
  );
}

export function TicketsPage() {
  const siteId = useSiteId();
  const qc = useQueryClient();
  const [status, setStatus] = useState("OPEN");
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<number | null>(null);
  const [creating, setCreating] = useState(false);
  const employees = useEmployees(siteId).data ?? [];
  const list = useQuery({
    queryKey: ["tickets", siteId],
    enabled: !!siteId,
    queryFn: () => api<Ticket[]>(`/tickets?siteId=${siteId}`),
  });
  const refresh = () => qc.invalidateQueries({ queryKey: ["tickets"] });

  const all = useMemo(() => sortTickets(list.data ?? []), [list.data]);
  const visible = useMemo(() => filterTickets(all, status, search), [all, status, search]);
  const selected = all.find((t) => t.id === selectedId) ?? null;

  return (
    <div className="page">
      <PageHeader
        title="Talepler"
        actions={
          <button className="btn" type="button" disabled={!siteId} onClick={() => setCreating(true)}>
            <Plus size={18} aria-hidden /> Yeni talep
          </button>
        }
      />

      <div className={`ticket-layout ${selected ? "has-selection" : ""}`}>
        <section className="ticket-list" aria-label="Talep listesi">
          <div className="tabs is-page" role="group" aria-label="Duruma göre">
            {[...STATUSES, { value: "", label: "Hepsi" }].map((s) => (
              <button key={s.value} type="button" aria-pressed={status === s.value} onClick={() => setStatus(s.value)}>
                {s.label} <span className="count">{filterTickets(all, s.value, "").length}</span>
              </button>
            ))}
          </div>
          <input
            className="input"
            type="search"
            placeholder="Konu, daire ya da kişi ara"
            aria-label="Taleplerde ara"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          {list.isLoading ? <LoadingRows /> : null}
          {list.isError ? <ErrorState error={list.error} onRetry={() => void list.refetch()} /> : null}
          {list.data && visible.length === 0 ? (
            search ? (
              <EmptyState title="Aramanıza uyan talep yok" hint="Başka bir kelime deneyin ya da Hepsi’ne bakın." />
            ) : (
              <EmptyState title={status === "OPEN" ? "Açık talep yok" : "Burada talep yok"} />
            )
          ) : null}
          <ul className="bare-list surface ticket-rows" hidden={visible.length === 0}>
            {visible.map((t) => (
              <TicketRow key={t.id} ticket={t} selected={t.id === selectedId} showStatus={!status} onSelect={() => setSelectedId(t.id)} />
            ))}
          </ul>
        </section>
        {selected ? (
          <TicketDetail
            key={selected.id}
            ticket={selected}
            employees={employees}
            onBack={() => setSelectedId(null)}
            onChanged={refresh}
          />
        ) : null}
      </div>

      {creating && siteId ? (
        <NewTicket
          siteId={siteId}
          employees={employees}
          onClose={() => setCreating(false)}
          onCreated={(id) => {
            setCreating(false);
            setStatus("OPEN");
            setSearch("");
            void refresh().then(() => setSelectedId(id));
          }}
        />
      ) : null}
    </div>
  );
}
