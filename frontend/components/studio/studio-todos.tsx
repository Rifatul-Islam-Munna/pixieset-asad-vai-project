"use client";
import { useStudioLanguage } from "./studio-language-provider";

import { useEffect, useMemo, useState, type DragEvent, type FormEvent } from "react";
import { confirmAction } from "@/lib/app-dialog";
import {
  studioCreate, studioDelete, studioList, studioListBookingEvents, studioUpdate,
  type StudioRecord, type StudioSession,
} from "@/actions/studio";
import {
  CalendarDays, Check, Clock3, Flag, FolderKanban, GripVertical, ListTodo,
  Loader2, Plus, Search, Trash2, X,
} from "lucide-react";
import { toast } from "sonner";

type TodoStatus = "todo" | "in-progress" | "done";
type TodoPriority = "low" | "medium" | "high" | "urgent";
type TodoDraft = {
  title: string;
  description: string;
  dueDate: string;
  priority: TodoPriority;
  projectId: string;
  eventId: string;
};

const EMPTY_DRAFT: TodoDraft = {
  title: "",
  description: "",
  dueDate: "",
  priority: "medium",
  projectId: "",
  eventId: "",
};

const TODO_COLUMNS: Array<{ status: TodoStatus; title: string; description: string; tone: string; dot: string }> = [
  { status: "todo", title: "To do", description: "Ready when you are", tone: "border-[#e8e4ef] bg-[#faf9fc]", dot: "bg-[#9b8bb8]" },
  { status: "in-progress", title: "In progress", description: "Currently being worked on", tone: "border-[#dcd3f7] bg-[#faf8ff]", dot: "bg-[#7652c8]" },
  { status: "done", title: "Completed", description: "Finished tasks", tone: "border-[#d8eadf] bg-[#f8fcf9]", dot: "bg-[#4b9b68]" },
];

const PRIORITY_OPTIONS: TodoPriority[] = ["low", "medium", "high", "urgent"];

function dateInput(value?: string) {
  return value ? String(value).slice(0, 10) : "";
}

function dateKey(value: Date) {
  return value.getFullYear() + "-" + String(value.getMonth() + 1).padStart(2, "0") + "-" +
    String(value.getDate()).padStart(2, "0");
}

function formatDueDate(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "Date unavailable";
  return date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
}

function formatSessionDate(value?: string) {
  if (!value) return "Date unavailable";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? "Date unavailable" :
    date.toLocaleDateString(undefined, { day: "numeric", month: "short", year: "numeric" });
}

function sessionLabel(session: StudioSession) {
  return session.title + " · " + (session.clientName || session.serviceName || session.kind || "Session") +
    " · " + formatSessionDate(session.startAt);
}

function priorityOf(task: StudioRecord): TodoPriority {
  const value = String(task.details?.priority || "medium");
  return PRIORITY_OPTIONS.includes(value as TodoPriority) ? value as TodoPriority : "medium";
}

function priorityStyle(priority: TodoPriority) {
  if (priority === "urgent") return "border-[#f3d3d7] bg-[#fff1f2] text-[#b83e51]";
  if (priority === "high") return "border-[#f1dfc8] bg-[#fff8ed] text-[#a66a1d]";
  if (priority === "low") return "border-[#e5e2e9] bg-[#f8f7fa] text-[#77717f]";
  return "border-[#e4dcf6] bg-[#f6f2ff] text-[#7051b2]";
}

export function StudioTodosPage({
  projects,
  loading,
  refresh,
  notify,
}: {
  projects: StudioRecord[];
  loading: boolean;
  refresh: () => Promise<void>;
  notify: (message: string) => void;
}) {
  const {t:__studioT,locale:__studioLocale}=useStudioLanguage();
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | TodoStatus>("all");
  const [taskFilter,setTaskFilter]=useState<"all"|"important"|"scheduled"|"completed">("all");
  const [projectFilter, setProjectFilter] = useState("");
  const [sessionFilter, setSessionFilter] = useState("");
  const [sessionFilterSearch, setSessionFilterSearch] = useState("");
  const [sessionFilterSelected, setSessionFilterSelected] = useState<StudioSession | null>(null);
  const [sessionFilterSuggestions, setSessionFilterSuggestions] = useState<StudioSession[]>([]);
  const [sessionFilterLoading, setSessionFilterLoading] = useState(false);

  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(20);
  const [pageData, setPageData] = useState<{ items: StudioRecord[]; total: number; page: number; limit: number } | null>(null);
  const [loadingTasks, setLoadingTasks] = useState(true);
  const [listError, setListError] = useState("");
  const [reloadToken, setReloadToken] = useState(0);

  const [editor, setEditor] = useState<StudioRecord | "new" | null>(null);
  const [draft, setDraft] = useState<TodoDraft>(EMPTY_DRAFT);
  const [draftSession, setDraftSession] = useState<StudioSession | null>(null);
  const [saving, setSaving] = useState(false);
  const [sessionPickerSearch, setSessionPickerSearch] = useState("");
  const [sessionPickerPage, setSessionPickerPage] = useState(1);
  const [sessionPickerOptions, setSessionPickerOptions] = useState<StudioSession[]>([]);
  const [sessionPickerTotal, setSessionPickerTotal] = useState(0);
  const [sessionPickerLoading, setSessionPickerLoading] = useState(false);
  const [linkedSessions, setLinkedSessions] = useState<StudioSession[]>([]);

  const [draggedId, setDraggedId] = useState<string | null>(null);
  const [dragOver, setDragOver] = useState<TodoStatus | null>(null);

  useEffect(() => {
    let active = true;
    const timer = window.setTimeout(() => {
      setLoadingTasks(true);
      setListError("");
      void studioList("todos", {
        page,
        limit: pageSize,
        search: search.trim(),
        taskFilter,
        ...(statusFilter !== "all" ? { status: statusFilter } : {}),
        ...(projectFilter ? { projectId: projectFilter } : {}),
        ...(sessionFilter ? { eventId: sessionFilter } : {}),
      }).then((result) => {
        if (!active) return;
        setPageData(result);
        const lastPage = Math.max(1, Math.ceil(result.total / result.limit));
        if (page > lastPage) setPage(lastPage);
      }).catch((error) => {
        if (active) setListError(error instanceof Error ? error.message : "Could not load tasks");
      }).finally(() => {
        if (active) setLoadingTasks(false);
      });
    }, search.trim() ? 180 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [page, pageSize, search, statusFilter, taskFilter, projectFilter, sessionFilter, reloadToken]);

  const tasks = useMemo(() => pageData?.items || [], [pageData]);
  const sortedTasks = useMemo(() => [...tasks].sort((a, b) => {
    const aDue = a.dueDate ? new Date(a.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    const bDue = b.dueDate ? new Date(b.dueDate).getTime() : Number.MAX_SAFE_INTEGER;
    return aDue - bDue || new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime();
  }), [tasks]);

  const linkedEventIds = useMemo(() => [...new Set(
    tasks.map((task) => String(task.details?.eventId || "")).filter(Boolean),
  )], [tasks]);

  useEffect(() => {
    let active = true;
    if (!linkedEventIds.length) {
      void Promise.resolve().then(() => { if (active) setLinkedSessions([]); });
      return () => { active = false; };
    }
    void studioListBookingEvents({ ids: linkedEventIds }).then((result) => {
      if (active) setLinkedSessions(result.items);
    }).catch(() => {
      if (active) setLinkedSessions([]);
    });
    return () => { active = false; };
  }, [linkedEventIds]);

  useEffect(() => {
    let active = true;
    const query = sessionFilterSearch.trim();
    if (sessionFilterSelected || query.length < 2) {
      void Promise.resolve().then(() => {
        if (active) {
          setSessionFilterSuggestions([]);
          setSessionFilterLoading(false);
        }
      });
      return () => { active = false; };
    }
    const timer = window.setTimeout(() => {
      setSessionFilterLoading(true);
      void studioListBookingEvents({ page: 1, limit: 20, search: query }).then((result) => {
        if (active) setSessionFilterSuggestions(result.items);
      }).catch((error) => {
        if (active) toast.error(__studioT(error instanceof Error ? error.message : "Could not search sessions"));
      }).finally(() => {
        if (active) setSessionFilterLoading(false);
      });
    }, 180);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [sessionFilterSearch, sessionFilterSelected]);

  useEffect(() => {
    if (editor === null) return;
    let active = true;
    const timer = window.setTimeout(() => {
      setSessionPickerLoading(true);
      void studioListBookingEvents({
        page: sessionPickerPage,
        limit: 50,
        search: sessionPickerSearch.trim(),
      }).then((result) => {
        if (!active) return;
        setSessionPickerOptions(result.items);
        setSessionPickerTotal(result.total);
        const lastPage = Math.max(1, Math.ceil(result.total / result.limit));
        if (sessionPickerPage > lastPage) setSessionPickerPage(lastPage);
      }).catch((error) => {
        if (active) toast.error(__studioT(error instanceof Error ? error.message : "Could not load sessions"));
      }).finally(() => {
        if (active) setSessionPickerLoading(false);
      });
    }, sessionPickerSearch.trim() ? 180 : 0);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [editor, sessionPickerPage, sessionPickerSearch]);

  const today = dateKey(new Date());
  const openCount = tasks.filter((task) => task.status !== "done").length;
  const dueTodayCount = tasks.filter((task) => task.status !== "done" && dateInput(task.dueDate) === today).length;
  const overdueCount = tasks.filter((task) => task.status !== "done" && Boolean(task.dueDate) && dateInput(task.dueDate) < today).length;
  const completedCount = tasks.filter((task) => task.status === "done").length;
  const total = pageData?.total || 0;
  const pageCount = Math.max(1, Math.ceil(total / pageSize));
  const showingFrom = total ? (page - 1) * pageSize + 1 : 0;
  const showingTo = Math.min(page * pageSize, total);
  const sessionPickerPageCount = Math.max(1, Math.ceil(sessionPickerTotal / 50));

  const reload = async () => {
    await refresh();
    setReloadToken((value) => value + 1);
  };

  const openNew = () => {
    setDraft(EMPTY_DRAFT);
    setDraftSession(null);
    setSessionPickerSearch("");
    setSessionPickerPage(1);
    setSessionPickerOptions([]);
    setEditor("new");
  };

  const openExisting = (task: StudioRecord) => {
    const eventId = String(task.details?.eventId || "");
    setDraft({
      title: task.title || "",
      description: task.description || "",
      dueDate: dateInput(task.dueDate),
      priority: priorityOf(task),
      projectId: task.projectId || "",
      eventId,
    });
    const currentSession = linkedSessions.find((session) => session._id === eventId) || null;
    setDraftSession(currentSession);
    if (eventId && !currentSession) {
      void studioListBookingEvents({ ids: [eventId] }).then((result) => {
        setDraftSession(result.items[0] || null);
      }).catch(() => setDraftSession(null));
    }
    setSessionPickerSearch("");
    setSessionPickerPage(1);
    setSessionPickerOptions([]);
    setEditor(task);
  };

  const sessionOptionsForSelect = useMemo(() => {
    if (!draftSession || sessionPickerOptions.some((session) => session._id === draftSession._id))
      return sessionPickerOptions;
    return [draftSession, ...sessionPickerOptions];
  }, [draftSession, sessionPickerOptions]);

  const save = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    if (!draft.title.trim()) return;
    setSaving(true);
    try {
      const payload = {
        title: draft.title.trim(),
        description: draft.description.trim(),
        dueDate: draft.dueDate || null,
        projectId: draft.projectId || "",
        details: { priority: draft.priority, eventId: draft.eventId || "" },
      };
      if (editor === "new") {
        await studioCreate("todos", payload);
        notify(__studioT("Task created"));
      } else if (editor) {
        await studioUpdate("todos", editor._id, payload);
        notify(__studioT("Task updated"));
      }
      setEditor(null);
      await reload();
    } catch (error) {
      toast.error(__studioT(error instanceof Error ? error.message : "Could not save task"));
    } finally {
      setSaving(false);
    }
  };

  const changeStatus = async (task: StudioRecord, status: TodoStatus) => {
    if (task.status === status) return;
    try {
      await studioUpdate("todos", task._id, { status });
      notify(__studioT(status === "done" ? "Task completed" : "Task moved to " + TODO_COLUMNS.find((column) => column.status === status)?.title));
      await reload();
    } catch (error) {
      toast.error(__studioT(error instanceof Error ? error.message : "Could not update task"));
    }
  };

  const dropTask = (event: DragEvent<HTMLElement>, status: TodoStatus) => {
    event.preventDefault();
    const id = event.dataTransfer.getData("text/plain");
    const task = tasks.find((item) => item._id === id);
    if (task && task.status !== status) void changeStatus(task, status);
    setDraggedId(null);
    setDragOver(null);
  };

  const removeTask = async (task: StudioRecord) => {
    if (!(await confirmAction("Delete \"" + task.title + "\"? This cannot be undone.", __studioT))) return;
    try {
      await studioDelete("todos", task._id);
      notify(__studioT("Task deleted"));
      await reload();
    } catch (error) {
      toast.error(__studioT(error instanceof Error ? error.message : "Could not delete task"));
    }
  };

  const selectSessionFilter = (session: StudioSession) => {
    setSessionFilter(session._id);
    setSessionFilterSelected(session);
    setSessionFilterSearch("");
    setPage(1);
  };

  return (
    <section className="min-h-[75vh] space-y-8">
      <div className="flex flex-wrap items-start justify-between gap-5">
        <div>
          <p className="text-[10px] font-semibold uppercase tracking-[.16em] text-[#9b93a5]">{__studioT("Studio workspace")}</p>
          <h1 className="mt-2 text-2xl font-semibold tracking-tight text-[#25212d]">{__studioT("To-dos")}</h1>
          <p className="mt-2 max-w-xl text-sm leading-6 text-[#898391]">{__studioT("Keep every studio task organized. Link work to a project or session, then move it through your workflow.")}</p>
        </div>
        <button type="button" onClick={openNew} className="inline-flex h-10 items-center gap-2 bg-[#6337d8] px-4 text-sm font-semibold text-white transition hover:bg-[#532ac2]">
          <Plus className="size-4" />{__studioT("New task")}</button>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        {[
          { label: "Open tasks", value: openCount, icon: ListTodo },
          { label: "Due today", value: dueTodayCount, icon: Clock3 },
          { label: "Overdue", value: overdueCount, icon: Flag },
          { label: "Completed", value: completedCount, icon: Check },
        ].map((item) => (
          <div key={item.label} className="border border-[#ebe8f0] bg-white px-5 py-4">
            <div className="flex items-center justify-between">
              <span className="text-[11px] font-medium text-[#8d8795]">{__studioT(item.label)}</span>
              <item.icon className="size-4 text-[#9b8abf]" />
            </div>
            <p className="mt-3 text-2xl font-semibold tabular-nums text-[#282431]">{item.value}</p>
            <p className="mt-1 text-[10px] text-[#a09aa6]">{__studioT("Current page")}</p>
          </div>
        ))}
      </div>

      <div className="grid gap-3 xl:grid-cols-[minmax(220px,1.2fr)_170px_190px_minmax(220px,1fr)]">
        <div className="relative">
          <Search className="absolute left-3 top-3 size-4 text-[#a39daa]" />
          <input
            aria-label={__studioT("Search tasks")}
            className="h-10 w-full border border-[#e9e6ee] bg-white pl-9 pr-3 text-xs outline-none transition focus:border-[#9d83e1]"
            placeholder={__studioT("Search task title or description")}
            value={search}
            onChange={(event) => { setSearch(event.target.value); setPage(1); }}
          />
        </div>
        <select aria-label={__studioT("Task category")} value={taskFilter} onChange={e=>{setTaskFilter(e.target.value as typeof taskFilter);setStatusFilter("all");setPage(1);}} className="h-10 border border-[#e9e6ee] bg-white px-3 text-xs text-[#5f5968]"><option value="all">{__studioT("All tasks")}</option><option value="important">{__studioT("Important")}</option><option value="scheduled">{__studioT("Scheduled")}</option><option value="completed">{__studioT("Completed")}</option></select>
        <select disabled={taskFilter==="completed"}
          aria-label={__studioT("Filter by status")}
          value={statusFilter}
          onChange={(event) => { setStatusFilter(event.target.value as "all" | TodoStatus); setPage(1); }}
          className="h-10 border border-[#e9e6ee] bg-white px-3 text-xs text-[#5f5968] outline-none focus:border-[#9d83e1]"
        >
          <option value="all">{__studioT("All statuses")}</option>
          <option value="todo">{__studioT("To do")}</option>
          <option value="in-progress">{__studioT("In progress")}</option>
          <option value="done">{__studioT("Completed")}</option>
        </select>
        <select
          aria-label={__studioT("Filter by project")}
          value={projectFilter}
          onChange={(event) => { setProjectFilter(event.target.value); setPage(1); }}
          className="h-10 min-w-0 border border-[#e9e6ee] bg-white px-3 text-xs text-[#5f5968] outline-none focus:border-[#9d83e1]"
        >
          <option value="">{__studioT("All projects")}</option>
          {projects.map((project) => <option key={project._id} value={project._id}>{project.title}</option>)}
        </select>
        <div className="relative">
          <input
            aria-label={__studioT("Find a session to filter tasks")}
            className="h-10 w-full border border-[#e9e6ee] bg-white px-3 text-xs outline-none focus:border-[#9d83e1]"
            placeholder={__studioT("Filter by session...")}
            value={sessionFilterSelected ? sessionLabel(sessionFilterSelected) : sessionFilterSearch}
            onChange={(event) => {
              setSessionFilterSelected(null);
              setSessionFilter("");
              setSessionFilterSearch(event.target.value);
              setPage(1);
            }}
          />
          {sessionFilterSelected && (
            <button type="button" onClick={() => { setSessionFilterSelected(null); setSessionFilter(""); setSessionFilterSearch(""); setPage(1); }} aria-label={__studioT("Clear session filter")} className="absolute right-2 top-2 grid size-6 place-items-center text-[#8f8997] hover:bg-[#f5f2f8]">
              <X className="size-3.5" />
            </button>
          )}
          {!sessionFilterSelected && sessionFilterSearch.trim().length >= 2 && (
            <div className="absolute left-0 right-0 top-11 z-30 max-h-64 overflow-y-auto border border-[#e8e4ed] bg-white p-1 shadow-[0_12px_35px_rgba(30,22,45,.14)]">
              {sessionFilterLoading ? (
                <p className="px-3 py-3 text-xs text-[#8d8795]">{__studioT("Searching sessions…")}</p>
              ) : sessionFilterSuggestions.length ? sessionFilterSuggestions.map((session) => (
                <button key={session._id} type="button" onClick={() => selectSessionFilter(session)} className="block w-full px-3 py-2.5 text-left text-xs hover:bg-[#f7f4fc]">
                  <span className="block truncate font-semibold text-[#393342]">{session.title}</span>
                  <span className="mt-1 block truncate text-[10px] text-[#918b98]">{session.clientName || session.serviceName || __studioT("Session")} · {formatSessionDate(session.startAt)}</span>
                </button>
              )) : <p className="px-3 py-3 text-xs text-[#8d8795]">{__studioT("No sessions found")}</p>}
            </div>
          )}
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-3 text-xs text-[#918b98]">
        <span>{loadingTasks ? __studioT("Updating tasks…") : total + " " + (total === 1 ? "task" : "tasks") + " found"}</span>
        <span>{__studioT("Drag cards between columns to update their status")}</span>
      </div>

      {listError && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-3 border border-[#f0d8dc] bg-[#fff7f8] px-4 py-3 text-xs text-[#a33e50]">
          <span>{listError}</span>
          <button type="button" onClick={() => setReloadToken((value) => value + 1)} className="font-semibold underline">{__studioT("Retry")}</button>
        </div>
      )}

      {loadingTasks && !pageData ? (
        <div className="flex min-h-64 items-center justify-center gap-2 border border-[#ece9f0] text-sm text-[#8c8694]">
          <Loader2 className="size-4 animate-spin" />{__studioT("Loading tasks…")}</div>
      ) : (
        <div className={"grid items-start gap-4 xl:grid-cols-3 " + (loadingTasks ? "opacity-60" : "")}>
          {TODO_COLUMNS.map((column) => {
            const columnTasks = sortedTasks.filter((task) => task.status === column.status);
            return (
              <section
                key={column.status}
                onDragOver={(event) => { event.preventDefault(); setDragOver(column.status); }}
                onDragLeave={() => setDragOver((current) => current === column.status ? null : current)}
                onDrop={(event) => dropTask(event, column.status)}
                className={"min-h-[360px] border p-3 transition " + column.tone + (dragOver === column.status ? " ring-2 ring-[#b7a4e8] ring-inset" : "")}
              >
                <div className="flex items-center justify-between gap-3 px-1 py-2">
                  <div className="min-w-0">
                    <h2 className="flex items-center gap-2 text-sm font-semibold text-[#302b39]">
                      <span className={"size-2 rounded-full " + column.dot} />
                      {__studioT(column.title)}
                    </h2>
                    <p className="mt-1 text-[10px] text-[#98919f]">{__studioT(column.description)}</p>
                  </div>
                  <span className="grid size-7 shrink-0 place-items-center rounded-full bg-white text-[11px] font-semibold tabular-nums text-[#77717f]">{columnTasks.length}</span>
                </div>

                <div className="mt-3 space-y-3">
                  {columnTasks.map((task) => {
                    const priority = priorityOf(task);
                    const projectName = projects.find((project) => project._id === task.projectId)?.title;
                    const linkedSession = linkedSessions.find((session) => session._id === String(task.details?.eventId || ""));
                    const due = dateInput(task.dueDate);
                    const overdue = Boolean(due) && due < today && task.status !== "done";
                    const dueToday = Boolean(due) && due === today && task.status !== "done";
                    return (
                      <article
                        key={task._id}
                        draggable
                        onDragStart={(event) => {
                          event.dataTransfer.setData("text/plain", task._id);
                          event.dataTransfer.effectAllowed = "move";
                          setDraggedId(task._id);
                        }}
                        onDragEnd={() => { setDraggedId(null); setDragOver(null); }}
                        className={"border border-[#e9e5ee] bg-white p-3.5 shadow-[0_1px_2px_rgba(30,22,45,.03)] transition hover:border-[#c9b9ed] hover:shadow-[0_5px_18px_rgba(44,30,72,.07)] " + (draggedId === task._id ? "opacity-45" : "")}
                      >
                        <div className="flex items-start gap-2">
                          <span title={__studioT("Drag to move")} className="mt-0.5 shrink-0 cursor-grab text-[#b5afbd] active:cursor-grabbing">
                            <GripVertical className="size-4" />
                          </span>
                          <button type="button" onClick={() => openExisting(task)} className="min-w-0 flex-1 text-left">
                            <span className="block break-words text-[13px] font-semibold leading-5 text-[#2d2935]">{task.title}</span>
                            {task.description && <span className="mt-1.5 block line-clamp-2 text-[11px] leading-5 text-[#85808c]">{task.description}</span>}
                          </button>
                          <button type="button" aria-label={"Delete " + task.title} title={__studioT("Delete task")} onClick={() => void removeTask(task)} className="grid size-7 shrink-0 place-items-center text-[#b3acb8] transition hover:bg-[#fff2f3] hover:text-[#bd4a5b]">
                            <Trash2 className="size-3.5" />
                          </button>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2">
                          <span className={"inline-flex items-center gap-1 border px-2 py-1 text-[9px] font-semibold uppercase tracking-[.08em] " + priorityStyle(priority)}>
                            <Flag className="size-3" /> {__studioT(priority)}
                          </span>
                          {due && (
                            <span className={"inline-flex items-center gap-1 text-[10px] " + (overdue ? "font-semibold text-[#b83e51]" : dueToday ? "font-semibold text-[#a66a1d]" : "text-[#8d8794]")}>
                              <CalendarDays className="size-3" />
                              {overdue ? __studioT("Overdue · ") : dueToday ? __studioT("Due today · ") : __studioT("Due ")}
                              {formatDueDate(task.dueDate || "")}
                            </span>
                          )}
                        </div>

                        {(projectName || task.details?.eventId) && (
                          <div className="mt-2 space-y-1.5">
                            {projectName && (
                              <p className="flex min-w-0 items-center gap-1.5 truncate text-[10px] text-[#8d8795]" title={projectName}>
                                <FolderKanban className="size-3 shrink-0" /> <span className="truncate">{projectName}</span>
                              </p>
                            )}
                            {task.details?.eventId && (
                              <p className="flex min-w-0 items-center gap-1.5 truncate text-[10px] text-[#8d8795]" title={linkedSession ? sessionLabel(linkedSession) : __studioT("Linked session")}>
                                <CalendarDays className="size-3 shrink-0" />
                                <span className="truncate">{linkedSession?.title || __studioT("Linked session")}</span>
                              </p>
                            )}
                          </div>
                        )}

                        <div className="mt-3 flex items-center justify-between gap-2 border-t border-[#f0edf3] pt-2.5">
                          <select
                            aria-label={"Move " + task.title}
                            value={task.status as TodoStatus}
                            onChange={(event) => void changeStatus(task, event.target.value as TodoStatus)}
                            className="h-8 min-w-0 max-w-[150px] border-0 bg-[#f8f7fa] px-2 text-[10px] font-medium text-[#5f5968] outline-none focus:ring-1 focus:ring-[#a995df]"
                          >
                            {TODO_COLUMNS.map((option) => <option key={option.status} value={option.status}>{__studioT(option.title)}</option>)}
                          </select>
                          <button type="button" onClick={() => openExisting(task)} className="text-[10px] font-semibold text-[#6337d8] hover:underline">{__studioT("Edit task")}</button>
                        </div>
                      </article>
                    );
                  })}
                  {!columnTasks.length && (
                    <div className="grid min-h-28 place-items-center border border-dashed border-[#e3dfea] bg-white/70 px-4 text-center text-[11px] text-[#a09aa6]">
                      {search || statusFilter !== "all" || projectFilter || sessionFilter ? __studioT("No matching tasks on this page") : __studioT("Drop a task here")}
                    </div>
                  )}
                  {column.status === "todo" && (
                    <button type="button" onClick={openNew} className="flex w-full items-center justify-center gap-2 border border-dashed border-[#d9d2e4] bg-white/60 py-3 text-[11px] font-semibold text-[#81798d] transition hover:border-[#b8a5e5] hover:text-[#6337d8]">
                      <Plus className="size-3.5" />{__studioT("Add a task")}</button>
                  )}
                </div>
              </section>
            );
          })}
        </div>
      )}

      <div className="flex flex-wrap items-center justify-between gap-4 border-t border-[#ece9f0] pt-5">
        <div className="flex flex-wrap items-center gap-3 text-xs text-[#8d8795]">
          <span>{__studioT("Showing ")}{showingFrom}–{showingTo}{__studioT("of ")}{total}</span>
          <label className="flex items-center gap-2">{__studioT("Rows per page")}<select
              aria-label={__studioT("Rows per page")}
              value={pageSize}
              onChange={(event) => { setPageSize(Number(event.target.value)); setPage(1); }}
              className="h-9 border border-[#e8e4ed] bg-white px-2 text-xs text-[#514b59]"
            >
              {[10, 20, 50, 100].map((size) => <option key={size} value={size}>{size}</option>)}
            </select>
          </label>
        </div>
        <div className="flex items-center gap-2">
          <button type="button" disabled={page <= 1 || loadingTasks} onClick={() => setPage((value) => Math.max(1, value - 1))} className="h-9 border border-[#e8e4ed] bg-white px-3 text-xs font-semibold text-[#5f5968] transition hover:bg-[#f8f6fb] disabled:cursor-not-allowed disabled:opacity-40">{__studioT("Previous")}</button>
          <span className="min-w-20 text-center text-xs tabular-nums text-[#8d8795]">{__studioT("Page ")}{page}{__studioT("of ")}{pageCount}</span>
          <button type="button" disabled={page >= pageCount || loadingTasks} onClick={() => setPage((value) => Math.min(pageCount, value + 1))} className="h-9 border border-[#e8e4ed] bg-white px-3 text-xs font-semibold text-[#5f5968] transition hover:bg-[#f8f6fb] disabled:cursor-not-allowed disabled:opacity-40">{__studioT("Next")}</button>
        </div>
      </div>

      {editor !== null && (
        <div
          className="fixed inset-0 z-[120] flex items-start justify-center overflow-y-auto bg-[#1d1827]/55 px-3 py-8"
          onMouseDown={(event) => { if (event.target === event.currentTarget) setEditor(null); }}
        >
          <form onSubmit={(event) => void save(event)} role="dialog" aria-modal="true" aria-labelledby="studio-todo-title" className="my-auto w-full max-w-xl border border-[#ebe7f0] bg-white p-6 shadow-[0_24px_70px_rgba(18,12,30,.22)] sm:p-8">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-[10px] font-bold uppercase tracking-[.14em] text-[#9a91a6]">{__studioT("Studio task")}</p>
                <h2 id="studio-todo-title" className="mt-2 text-xl font-semibold text-[#282431]">{editor === "new" ? __studioT("Create a task") : __studioT("Edit task")}</h2>
                <p className="mt-1 text-xs text-[#918b98]">{__studioT("Link this task to the project and/or session it belongs to.")}</p>
              </div>
              <button type="button" aria-label={__studioT("Close task editor")} onClick={() => setEditor(null)} className="grid size-8 place-items-center text-[#8e8796] hover:bg-[#f6f4f8]"><X className="size-4" /></button>
            </div>

            <div className="mt-7 space-y-5">
              <label className="block space-y-2 text-xs font-semibold text-[#494451]">{__studioT("Task name *")}<input required autoFocus maxLength={220} value={draft.title} onChange={(event) => setDraft({ ...draft, title: event.target.value })} placeholder={__studioT("e.g. Prepare the wedding preview gallery")} className="h-11 w-full border border-[#e6e2eb] px-3 text-sm font-normal outline-none focus:border-[#9273dc]" />
              </label>
              <label className="block space-y-2 text-xs font-semibold text-[#494451]">{__studioT("Description")}<textarea rows={4} maxLength={12000} value={draft.description} onChange={(event) => setDraft({ ...draft, description: event.target.value })} placeholder={__studioT("Add notes or next steps…")} className="w-full resize-y border border-[#e6e2eb] px-3 py-3 text-sm font-normal leading-6 outline-none focus:border-[#9273dc]" />
              </label>
              <div className="grid gap-4 sm:grid-cols-2">
                <label className="block space-y-2 text-xs font-semibold text-[#494451]">{__studioT("Due date")}<input type="date" value={draft.dueDate} onChange={(event) => setDraft({ ...draft, dueDate: event.target.value })} className="h-11 w-full border border-[#e6e2eb] bg-white px-3 text-sm font-normal outline-none focus:border-[#9273dc]" />
                </label>
                <label className="block space-y-2 text-xs font-semibold text-[#494451]">{__studioT("Priority")}<select value={draft.priority} onChange={(event) => setDraft({ ...draft, priority: event.target.value as TodoPriority })} className="h-11 w-full border border-[#e6e2eb] bg-white px-3 text-sm font-normal outline-none focus:border-[#9273dc]">
                    <option value="low">{__studioT("Low")}</option>
                    <option value="medium">{__studioT("Medium")}</option>
                    <option value="high">{__studioT("High")}</option>
                    <option value="urgent">{__studioT("Urgent")}</option>
                  </select>
                </label>
              </div>
              <label className="block space-y-2 text-xs font-semibold text-[#494451]">{__studioT("Linked project ")}<span className="font-normal text-[#9b95a1]">{__studioT("(optional)")}</span>
                <select value={draft.projectId} onChange={(event) => setDraft({ ...draft, projectId: event.target.value })} className="h-11 w-full border border-[#e6e2eb] bg-white px-3 text-sm font-normal outline-none focus:border-[#9273dc]">
                  <option value="">{__studioT("No linked project")}</option>
                  {projects.map((project) => <option key={project._id} value={project._id}>{project.title}</option>)}
                </select>
                {loading && <span className="block text-[10px] font-normal text-[#99939f]">{__studioT("Updating project list…")}</span>}
              </label>
              <div className="space-y-2">
                <label htmlFor="todo-session-search" className="block text-xs font-semibold text-[#494451]">{__studioT("Linked session ")}<span className="font-normal text-[#9b95a1]">{__studioT("(optional)")}</span>
                </label>
                <input
                  id="todo-session-search"
                  value={sessionPickerSearch}
                  onChange={(event) => { setSessionPickerSearch(event.target.value); setSessionPickerPage(1); }}
                  placeholder={__studioT("Search sessions by title or client")}
                  className="h-10 w-full border border-[#e6e2eb] px-3 text-xs outline-none focus:border-[#9273dc]"
                />
                <select
                  value={draft.eventId}
                  onChange={(event) => {
                    const selected = sessionOptionsForSelect.find((session) => session._id === event.target.value) || null;
                    setDraft({ ...draft, eventId: event.target.value });
                    setDraftSession(selected);
                  }}
                  className="h-11 w-full border border-[#e6e2eb] bg-white px-3 text-sm outline-none focus:border-[#9273dc]"
                >
                  <option value="">{__studioT("No linked session")}</option>
                  {sessionOptionsForSelect.map((session) => (
                    <option key={session._id} value={session._id}>{sessionLabel(session)}</option>
                  ))}
                </select>
                <div className="flex items-center justify-between gap-3 text-[10px] text-[#96909d]">
                  <span>{sessionPickerLoading ? __studioT("Searching sessions…") : sessionPickerTotal + " sessions found"}</span>
                  <span className="flex items-center gap-2">
                    <button type="button" disabled={sessionPickerPage <= 1 || sessionPickerLoading} onClick={() => setSessionPickerPage((value) => Math.max(1, value - 1))} className="font-semibold text-[#6e58a4] disabled:opacity-40">{__studioT("Previous")}</button>
                    <span>{__studioT("Page ")}{sessionPickerPage}{__studioT("of ")}{sessionPickerPageCount}</span>
                    <button type="button" disabled={sessionPickerPage >= sessionPickerPageCount || sessionPickerLoading} onClick={() => setSessionPickerPage((value) => Math.min(sessionPickerPageCount, value + 1))} className="font-semibold text-[#6e58a4] disabled:opacity-40">{__studioT("Next")}</button>
                  </span>
                </div>
                {draft.eventId && draftSession && <p className="text-[10px] text-[#6e58a4]">{__studioT("Selected: ")}{sessionLabel(draftSession)}</p>}
              </div>
            </div>

            <div className="mt-8 flex justify-end gap-3 border-t border-[#efedf2] pt-5">
              <button type="button" onClick={() => setEditor(null)} className="h-10 border border-[#e7e3eb] px-4 text-xs font-semibold text-[#615b68] hover:bg-[#f8f7fa]">{__studioT("Cancel")}</button>
              <button type="submit" disabled={saving || !draft.title.trim()} className="inline-flex h-10 items-center gap-2 bg-[#6337d8] px-5 text-xs font-semibold text-white transition hover:bg-[#532ac2] disabled:cursor-not-allowed disabled:opacity-50">
                {saving ? <Loader2 className="size-4 animate-spin" /> : <Check className="size-4" />}
                {saving ? __studioT("Saving…") : editor === "new" ? __studioT("Create task") : __studioT("Save changes")}
              </button>
            </div>
          </form>
        </div>
      )}
    </section>
  );
}
