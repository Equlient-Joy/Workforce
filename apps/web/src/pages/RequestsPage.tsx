import { useRef, useState } from "react";
import { useSearchParams } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { ArrowUpRight, Boxes, Headphones, Inbox, Plus, Receipt } from "lucide-react";
import { apiFetch } from "@/lib/api";
import { useAuth } from "@/lib/auth";
import { useRecordSelection } from "@/lib/useRecordSelection";
import { DetailPanel, Sheet } from "@/components/DetailPanel";
import { isActionableRequest, RequestPanel, type RequestRow } from "@/components/RecordPanels";
import { Badge, Button, Card, EmptyState, ErrorState, humanize, Input, LoadingState, PageHeader, Select, statusTone, ViewTabs } from "@/components/ui";

const views = [
  { value: "inbox", label: "Inbox" }, { value: "tickets", label: "Help desk" },
  { value: "expenses", label: "Expenses" }, { value: "loans", label: "Equipment" },
] as const;
const inboxFilters = [{ value: "all", label: "All" }, { value: "action", label: "Needs my action" }, { value: "mine", label: "My requests" }] as const;

interface Ticket {
  request_id: string;
  subject: string;
  status: string;
  category: string;
  requester_name: string;
  assignee_name: string | null;
  assignee_employee_id: string | null;
  description: string;
  resolution: string | null;
}
interface Expense {
  request_id: string;
  employee_name: string;
  amount_inr: string;
  category: string;
  expense_date: string;
  status: string;
  receipt_attachment_id: string | null;
  reimbursement_ref: string | null;
  reimbursed_at: string | null;
}
interface Asset {
  id: string;
  asset_tag: string;
  name: string;
  status: string;
  active_loan_request_id: string | null;
  holder_name: string | null;
  loan_due_date: string | null;
  loan_status: string | null;
}

function TicketDetails({ ticket }: { ticket: Ticket }) {
  const { user, hasRole } = useAuth();
  const qc = useQueryClient();
  const canManage = hasRole("office_services", "hr", "org_admin");
  const [owner, setOwner] = useState(ticket.assignee_employee_id || user?.employee_id || "");
  const [resolution, setResolution] = useState(ticket.resolution || "");
  const [comment, setComment] = useState("");
  const id = encodeURIComponent(ticket.request_id);
  const comments = useQuery({
    queryKey: ["ticket-comments", user?.account_id, ticket.request_id],
    queryFn: () => apiFetch<{ items: { id: string; author_name: string; body: string }[] }>("/api/v1/tickets/" + id + "/comments"),
  });
  const employees = useQuery({
    queryKey: ["employees-list", user?.account_id],
    queryFn: () => apiFetch<{ items: { id: string; full_name: string }[] }>("/api/v1/people/employees?page_size=100"),
    enabled: canManage,
  });
  const update = useMutation({
    mutationFn: (resolve: boolean) => apiFetch("/api/v1/tickets/" + id, {
      method: "PATCH",
      body: JSON.stringify({
        status: resolve ? "resolved" : undefined,
        assignee_employee_id: owner || undefined,
        resolution: resolution || (resolve ? "Resolved by office services" : undefined),
      }),
    }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["tickets"] }), qc.invalidateQueries({ queryKey: ["requests-inbox"] }), qc.invalidateQueries({ queryKey: ["request-detail"] })]);
    },
  });
  const addComment = useMutation({
    mutationFn: () => apiFetch("/api/v1/tickets/" + id + "/comments", { method: "POST", body: JSON.stringify({ body: comment.trim() }) }),
    onSuccess: async () => {
      setComment("");
      await comments.refetch();
    },
  });

  return <div className="stacked-form text-sm">
    <p className="flex flex-wrap items-center gap-2"><Badge tone={statusTone(ticket.status)}>{humanize(ticket.status)}</Badge> {ticket.requester_name} · {ticket.category.toUpperCase()}</p>
    <p className="break-words">{ticket.description || "No description."}</p>
    <p className="text-muted">Assignee: {ticket.assignee_name || "Unassigned"}</p>
    {ticket.resolution && <p className="form-note break-words">Resolution: {ticket.resolution}</p>}
    {canManage && <form className="stacked-form border-t border-line pt-4" onSubmit={(event) => { event.preventDefault(); update.mutate(false); }}>
      <label>Ticket assignee<Select value={owner} onChange={(event) => setOwner(event.target.value)}>
        <option value="">Select assignee</option>
        {employees.data?.items.map((employee) => <option key={employee.id} value={employee.id}>{employee.full_name}</option>)}
      </Select></label>
      <label>Resolution note<Input value={resolution} onChange={(event) => setResolution(event.target.value)} /></label>
      <div className="flex flex-wrap gap-2">
        <Button type="submit" variant="outline" disabled={update.isPending}>Save changes</Button>
        {ticket.status !== "resolved" && <Button type="button" disabled={update.isPending} onClick={() => update.mutate(true)}>Resolve</Button>}
      </div>
      {update.isSuccess && <p role="status" className="form-note">Ticket updated.</p>}
      {update.isError && <ErrorState title={update.error.message} />}
    </form>}
    <section className="stacked-form border-t border-line pt-4">
      <h3 className="font-semibold">Comments</h3>
      {comments.isPending && <LoadingState label="Loading comments…" />}
      {comments.isError && <ErrorState title={comments.error.message} onRetry={() => void comments.refetch()} />}
      {comments.data?.items.map((entry) => <p key={entry.id} className="rounded-lg bg-slate-50 p-3 break-words"><strong>{entry.author_name}</strong> · {entry.body}</p>)}
      {comments.data?.items.length === 0 && <p className="text-muted">No comments yet.</p>}
      <form className="stacked-form" onSubmit={(event) => { event.preventDefault(); if (comment.trim()) addComment.mutate(); }}>
        <label>Ticket comment<Input value={comment} onChange={(event) => setComment(event.target.value)} /></label>
        <Button type="submit" variant="outline" className="justify-self-start" disabled={!comment.trim() || addComment.isPending}>Post comment</Button>
        {addComment.isError && <ErrorState title={addComment.error.message} />}
      </form>
    </section>
  </div>;
}

function ExpenseForm({ close }: { close: () => void }) {
  const qc = useQueryClient();
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [date, setDate] = useState("");
  const [attachmentId, setAttachmentId] = useState("");
  const upload = useMutation({
    mutationFn: (file: File) => {
      const data = new FormData();
      data.append("file", file);
      data.append("owner_type", "expense");
      data.append("owner_id", "pending");
      return apiFetch<{ id: string }>("/api/v1/attachments", { method: "POST", body: data });
    },
    onSuccess: ({ id }) => setAttachmentId(id),
  });
  const submit = useMutation({
    mutationFn: () => apiFetch("/api/v1/expenses", {
      method: "POST", body: JSON.stringify({ amount_inr: amount, category: category.trim(), expense_date: date, receipt_attachment_id: attachmentId || null }),
    }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["expenses"] }), qc.invalidateQueries({ queryKey: ["requests-inbox"] })]);
      close();
    },
  });
  return <form className="stacked-form" onSubmit={(event) => { event.preventDefault(); if (!upload.isPending && !upload.isError) submit.mutate(); }}>
    <label>Amount INR<Input required inputMode="decimal" value={amount} onChange={(event) => setAmount(event.target.value)} /></label>
    <label>Expense category<Input required value={category} onChange={(event) => setCategory(event.target.value)} /></label>
    <label>Expense date<Input required type="date" value={date} onChange={(event) => setDate(event.target.value)} /></label>
    <label>Receipt upload<Input type="file" accept=".pdf,.png,.jpg,.jpeg" disabled={upload.isPending || submit.isPending} onChange={(event) => {
      const file = event.target.files?.[0];
      event.target.value = "";
      setAttachmentId("");
      upload.reset();
      if (file) upload.mutate(file);
    }} /></label>
    {upload.isPending && <LoadingState label="Uploading receipt…" />}
    {attachmentId && <p role="status" className="form-note">Receipt uploaded</p>}
    {(upload.isError || submit.isError) && <ErrorState title={(upload.error || submit.error)?.message} />}
    <Button type="submit" className="justify-self-start" disabled={submit.isPending || upload.isPending || upload.isError}>Submit claim</Button>
  </form>;
}

function TicketForm({ close }: { close: () => void }) {
  const qc = useQueryClient();
  const [category, setCategory] = useState("it");
  const [subject, setSubject] = useState("");
  const [description, setDescription] = useState("");
  const submit = useMutation({
    mutationFn: () => apiFetch("/api/v1/tickets", {
      method: "POST", body: JSON.stringify({ category, subject: subject.trim(), description }),
    }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["tickets"] }), qc.invalidateQueries({ queryKey: ["requests-inbox"] })]);
      close();
    },
  });
  return <form className="stacked-form" onSubmit={(event) => { event.preventDefault(); if (subject.trim()) submit.mutate(); }}>
    <label>Ticket category<Select value={category} onChange={(event) => setCategory(event.target.value)}>
      <option value="it">IT</option><option value="facilities">Facilities</option><option value="hr">HR</option>
    </Select></label>
    <label>Subject<Input required value={subject} onChange={(event) => setSubject(event.target.value)} /></label>
    <label>Details<textarea className="ui-field min-h-28 py-2" value={description} onChange={(event) => setDescription(event.target.value)} /></label>
    {submit.isError && <ErrorState title={submit.error.message} />}
    <Button type="submit" disabled={!subject.trim() || submit.isPending} className="justify-self-start">Submit ticket</Button>
  </form>;
}

function LoanForm({ assets, close }: { assets: Asset[]; close: () => void }) {
  const qc = useQueryClient();
  const [asset, setAsset] = useState("");
  const [due, setDue] = useState("");
  const submit = useMutation({
    mutationFn: () => apiFetch("/api/v1/loans", { method: "POST", body: JSON.stringify({ asset_id: asset, due_date: due }) }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["assets"] }), qc.invalidateQueries({ queryKey: ["requests-inbox"] })]);
      close();
    },
  });
  return <form className="stacked-form" onSubmit={(event) => { event.preventDefault(); submit.mutate(); }}>
    <label>Asset<Select required value={asset} onChange={(event) => setAsset(event.target.value)}>
      <option value="">Select equipment</option>
      {assets.filter((item) => item.status === "available").map((item) => <option key={item.id} value={item.id}>{item.asset_tag} · {item.name}</option>)}
    </Select></label>
    <label>Due date<Input type="date" required value={due} onChange={(event) => setDue(event.target.value)} /></label>
    {submit.isError && <ErrorState title={submit.error.message} />}
    <Button type="submit" disabled={submit.isPending} className="justify-self-start">Request loan</Button>
  </form>;
}

function ExpenseDetails({ expense }: { expense: Expense }) {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const [reference, setReference] = useState("");
  const reimburse = useMutation({
    mutationFn: () => apiFetch("/api/v1/expenses/" + encodeURIComponent(expense.request_id) + "/reimburse", {
      method: "POST", body: JSON.stringify({ reimbursement_ref: reference.trim() }),
    }),
    onSuccess: () => qc.invalidateQueries({ queryKey: ["expenses"] }),
  });
  return <div className="stacked-form text-sm">
    <p><Badge tone={statusTone(expense.status)}>{humanize(expense.status)}</Badge></p>
    <p><strong>{expense.employee_name}</strong> · {expense.expense_date}</p>
    {expense.receipt_attachment_id && <a className="text-link justify-self-start" href={"/api/v1/attachments/" + encodeURIComponent(expense.receipt_attachment_id)} target="_blank" rel="noreferrer">Download receipt <ArrowUpRight size={14} aria-hidden /></a>}
    {expense.reimbursement_ref && <p className="form-note">Reimbursed · {expense.reimbursement_ref}</p>}
    {hasRole("finance") && expense.status === "approved" && !expense.reimbursed_at && <form className="stacked-form border-t border-line pt-4" onSubmit={(event) => { event.preventDefault(); if (reference.trim()) reimburse.mutate(); }}>
      <label>Reimbursement reference<Input required value={reference} onChange={(event) => setReference(event.target.value)} /></label>
      <Button type="submit" className="justify-self-start" disabled={!reference.trim() || reimburse.isPending}>Reimburse</Button>
      {reimburse.isError && <ErrorState title={reimburse.error.message} />}
    </form>}
  </div>;
}

function AssetDetails({ asset }: { asset: Asset }) {
  const { hasRole } = useAuth();
  const qc = useQueryClient();
  const update = useMutation({
    mutationFn: (action: "issue" | "return") => apiFetch("/api/v1/loans/" + encodeURIComponent(asset.active_loan_request_id ?? "") + "/" + action, { method: "POST" }),
    onSuccess: async () => {
      await Promise.all([qc.invalidateQueries({ queryKey: ["assets"] }), qc.invalidateQueries({ queryKey: ["requests-inbox"] })]);
    },
  });
  const status = asset.loan_status || asset.status;
  return <div className="stacked-form text-sm">
    <p>{asset.asset_tag} · <Badge tone={statusTone(status)}>{humanize(status)}</Badge></p>
    {asset.holder_name && <p>{asset.holder_name} · Due {asset.loan_due_date}</p>}
    {hasRole("office_services", "org_admin") && asset.active_loan_request_id && (status === "approved" || status === "issued") && (
      <Button className="justify-self-start" onClick={() => update.mutate(status === "approved" ? "issue" : "return")} disabled={update.isPending}>{status === "approved" ? "Issue" : "Record return"}</Button>
    )}
    {update.isSuccess && <p role="status" className="form-note">Equipment record updated.</p>}
    {update.isError && <ErrorState title={update.error.message} />}
  </div>;
}

export default function RequestsPage() {
  const { user } = useAuth();
  const [params, setParams] = useSearchParams();
  const inboxRecord = useRecordSelection("id");
  const itemRecord = useRecordSelection("item");
  const tab = inboxRecord.selected ? "inbox" : views.find((view) => view.value === params.get("tab"))?.value ?? "inbox";
  const selection = tab === "inbox" ? inboxRecord : itemRecord;
  const { selected, select } = selection;
  const [filter, setFilter] = useState<(typeof inboxFilters)[number]["value"]>("all");
  const section = useRef<HTMLHeadingElement>(null);

  const inbox = useQuery({
    queryKey: ["requests-inbox", user?.account_id],
    queryFn: () => apiFetch<{ items: RequestRow[] }>("/api/v1/requests"),
    enabled: Boolean(user) && tab === "inbox",
  });
  const tickets = useQuery({
    queryKey: ["tickets", user?.account_id],
    queryFn: () => apiFetch<{ items: Ticket[] }>("/api/v1/tickets"),
    enabled: Boolean(user) && tab === "tickets",
  });
  const expenses = useQuery({
    queryKey: ["expenses", user?.account_id],
    queryFn: () => apiFetch<{ items: Expense[] }>("/api/v1/expenses"),
    enabled: Boolean(user) && tab === "expenses",
  });
  const assets = useQuery({
    queryKey: ["assets", user?.account_id],
    queryFn: () => apiFetch<{ items: Asset[] }>("/api/v1/assets"),
    enabled: Boolean(user) && tab === "loans",
  });

  const selectedTicket = tickets.data?.items.find((item) => item.request_id === selected);
  const selectedExpense = expenses.data?.items.find((item) => item.request_id === selected);
  const selectedAsset = assets.data?.items.find((item) => item.id === selected);
  const panel = { onClose: () => select(""), returnFocusId: "request-" + selected, fallbackFocusId: "requests-list" };
  const expenseTitle = (item: Expense) => "₹" + item.amount_inr + " · " + item.category;
  const sources = {
    inbox: { title: "Request inbox", query: inbox, icon: Inbox, rows: inbox.data?.items
      .filter((row) => filter === "all" || (filter === "mine" ? row.requester_employee_id === user?.employee_id : user && isActionableRequest(row, user)))
      .map((row) => ({ id: row.id, title: row.subject, meta: row.requester_name + " · " + humanize(row.kind), status: row.status })) },
    tickets: { title: "Help desk tickets", query: tickets, icon: Headphones, rows: tickets.data?.items
      .map((row) => ({ id: row.request_id, title: row.subject, meta: row.category.toUpperCase() + " · " + (row.assignee_name || "Unassigned"), status: row.status })) },
    expenses: { title: "Expense claims", query: expenses, icon: Receipt, rows: expenses.data?.items
      .map((row) => ({ id: row.request_id, title: expenseTitle(row), meta: row.employee_name + " · " + row.expense_date, status: row.reimbursed_at ? "reimbursed" : row.status })) },
    loans: { title: "Equipment inventory", query: assets, icon: Boxes, rows: assets.data?.items
      .map((row) => ({ id: row.id, title: row.name, meta: row.asset_tag + (row.holder_name ? " · " + row.holder_name : ""), status: row.loan_status || row.status })) },
  };
  const { title, query, icon: Icon, rows = [] } = sources[tab];
  const addLabel = { tickets: "New ticket", expenses: "New claim", loans: "Request equipment" };
  const detailTitle = selectedTicket?.subject || (selectedExpense && expenseTitle(selectedExpense)) || selectedAsset?.name;
  const detail = tab === "tickets" && selectedTicket ? <TicketDetails ticket={selectedTicket} />
    : tab === "expenses" && selectedExpense ? <ExpenseDetails expense={selectedExpense} />
    : tab === "loans" && selectedAsset ? <AssetDetails asset={selectedAsset} /> : null;

  return <div className="page-flow">
    <PageHeader title="Requests" description="Review approvals and manage office services." actions={tab !== "inbox" && (
      <Sheet key={tab} title={addLabel[tab]} trigger={<Button type="button"><Plus size={17} aria-hidden />{addLabel[tab]}</Button>}>
        {(close) => tab === "tickets" ? <TicketForm close={close} /> : tab === "expenses" ? <ExpenseForm close={close} /> : <LoanForm assets={assets.data?.items ?? []} close={close} />}
      </Sheet>
    )} />
    <ViewTabs label="Request sections" options={views} value={tab} onChange={(value) => {
      const next = new URLSearchParams(params);
      next.set("tab", value);
      next.delete("id");
      next.delete("item");
      setParams(next, { replace: Boolean(selected), preventScrollReset: true });
    }} />
    <div className={selected ? "list-detail has-detail" : "list-detail"}>
      <Card className="queue-card">
        <div className="queue-head">
          <h2 ref={section} id="requests-list" tabIndex={-1}>{title} {query.data && <span className="count">{rows.length}</span>}</h2>
          {tab === "inbox" && <ViewTabs label="Inbox filters" options={inboxFilters} value={filter} onChange={setFilter} />}
        </div>
        {query.isPending && <LoadingState />}
        {query.isError && <ErrorState title={query.error.message} onRetry={() => void query.refetch()} />}
        {query.isSuccess && !rows.length && <EmptyState title={filter === "action" && tab === "inbox" ? "No approvals waiting" : "No records to show"} />}
        <ul className="record-list">
          {rows.map((row) => <li key={row.id}>
            <button id={"request-" + row.id} type="button" className="record-row" aria-expanded={selected === row.id} onClick={() => select(row.id)}>
              <span className="tile-icon"><Icon size={17} aria-hidden /></span>
              <span className="record-copy"><strong>{row.title}</strong><small>{row.meta}</small></span>
              <Badge tone={statusTone(row.status)}>{humanize(row.status)}</Badge>
              <ArrowUpRight size={16} aria-hidden className="row-arrow" />
            </button>
          </li>)}
        </ul>
      </Card>
      {tab === "inbox" && selected && <RequestPanel key={selected} id={selected} {...panel} />}
      {tab !== "inbox" && selected && <DetailPanel key={tab + selected} title={detailTitle || "Record details"} {...panel}>
        {detail ?? (query.isPending ? <LoadingState /> : query.isError ? <ErrorState title={query.error.message} onRetry={() => void query.refetch()} /> : <EmptyState title="Record unavailable" />)}
      </DetailPanel>}
    </div>
  </div>;
}
