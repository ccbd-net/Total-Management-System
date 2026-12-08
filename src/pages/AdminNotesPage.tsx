import React, { useState, useEffect, useCallback, useRef } from 'react';
import {
  NotebookPen,
  ListTodo,
  Plus,
  Pin,
  PinOff,
  Pencil,
  Trash2,
  Check,
  Search,
  Lock,
  Unlock,
  Calendar,
  AlertTriangle,
  CheckCircle2,
  Circle,
  X,
  Megaphone,
} from 'lucide-react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type {
  AdminNote,
  AdminNoteCategory,
  AdminTodo,
  AdminTodoPriority,
} from '../types/index.ts';
import { formatBengaliDate, toBengaliDigits } from '../utils/formatters.ts';
import { DateInput } from '../components/DateInput.tsx';

const NOTE_CATEGORIES: Array<{
  key: AdminNoteCategory;
  label: string;
  accentClass: string;
}> = [
  { key: 'general', label: 'সাধারণ', accentClass: 'text-[#1d4ed8] dark:text-[#5ceeff] border-[#bfdbfe] dark:border-[#00e5ff]/40 bg-[#eff6ff] dark:bg-[#00e5ff]/10' },
  { key: 'urgent', label: 'জরুরি', accentClass: 'text-[#dc2626] dark:text-[#ff4d6d] border-[#fecaca] dark:border-[#ff4d6d]/40 bg-rose-50 dark:bg-[#ff4d6d]/10' },
  { key: 'vehicle', label: 'গাড়ি', accentClass: 'text-[#15803d] dark:text-[#22ff66] border-[#bbf7d0] dark:border-[#22ff66]/40 bg-emerald-50 dark:bg-[#22ff66]/10' },
  { key: 'staff', label: 'স্টাফ', accentClass: 'text-violet-700 dark:text-[#d896ff] border-violet-200 dark:border-[#c084fc]/40 bg-violet-50 dark:bg-[#c084fc]/10' },
  { key: 'finance', label: 'হিসাব', accentClass: 'text-amber-700 dark:text-[#ffb020] border-amber-200 dark:border-[#ff9f1c]/40 bg-amber-50 dark:bg-[#ff9f1c]/10' },
];

const PRIORITY_META: Record<
  AdminTodoPriority,
  { label: string; barClass: string; textClass: string }
> = {
  high: {
    label: 'উচ্চ',
    barClass: 'bg-[#dc2626] dark:bg-[#ff4d6d]',
    textClass: 'text-[#dc2626] dark:text-[#ff4d6d]',
  },
  medium: {
    label: 'মাঝারি',
    barClass: 'bg-amber-500 dark:bg-[#ffb020]',
    textClass: 'text-amber-700 dark:text-[#ffb020]',
  },
  low: {
    label: 'সাধারণ',
    barClass: 'bg-[#15803d] dark:bg-[#22ff66]',
    textClass: 'text-[#15803d] dark:text-[#22ff66]',
  },
};

export const AdminNotesPage: React.FC = () => {
  const { isManager1Only, isSystemDeveloper } = useAuth();
  const canAccessNotepad = isManager1Only || isSystemDeveloper;

  const [notes, setNotes] = useState<AdminNote[]>([]);
  const [todos, setTodos] = useState<AdminTodo[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [errorMsg, setErrorMsg] = useState<string>('');
  const [statusMsg, setStatusMsg] = useState<string>('');

  // Workspace controls
  const [searchTerm, setSearchTerm] = useState<string>('');
  const [categoryFilter, setCategoryFilter] = useState<'all' | AdminNoteCategory>('all');
  const [todoFilter, setTodoFilter] = useState<'active' | 'completed' | 'all'>('active');

  // Note form state
  const [noteFormOpen, setNoteFormOpen] = useState<boolean>(false);
  const [editingNoteId, setEditingNoteId] = useState<string | null>(null);
  const [noteTitle, setNoteTitle] = useState<string>('');
  const [noteContent, setNoteContent] = useState<string>('');
  const [noteCategory, setNoteCategory] = useState<AdminNoteCategory>('general');
  const [notePinned, setNotePinned] = useState<boolean>(false);
  const [noteLocked, setNoteLocked] = useState<boolean>(false);
  const [savingNote, setSavingNote] = useState<boolean>(false);
  const [confirmDeleteNoteId, setConfirmDeleteNoteId] = useState<string | null>(null);
  const noteTitleInputRef = useRef<HTMLInputElement | null>(null);

  // To-Do form state
  const [editingTodoId, setEditingTodoId] = useState<string | null>(null);
  const [todoTitle, setTodoTitle] = useState<string>('');
  const [todoNotes, setTodoNotes] = useState<string>('');
  const [todoPriority, setTodoPriority] = useState<AdminTodoPriority>('medium');
  const [todoDueDate, setTodoDueDate] = useState<string>('');
  const [todoPinned, setTodoPinned] = useState<boolean>(true);
  const [savingTodo, setSavingTodo] = useState<boolean>(false);
  const [confirmDeleteTodoId, setConfirmDeleteTodoId] = useState<string | null>(null);
  const todoTitleInputRef = useRef<HTMLInputElement | null>(null);

  const loadData = useCallback(async () => {
    if (!canAccessNotepad) {
      setLoading(false);
      return;
    }
    setLoading(true);
    setErrorMsg('');
    try {
      const [notesRes, todosRes] = await Promise.all([
        api.getAdminNotes(),
        api.getAdminTodos(),
      ]);
      setNotes(notesRes.notes || []);
      setTodos(todosRes.todos || []);
    } catch (err: any) {
      setErrorMsg(err?.message || 'নোট ও টু-ডু তালিকা লোড করতে সমস্যা হয়েছে।');
    } finally {
      setLoading(false);
    }
  }, [canAccessNotepad]);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const flashStatus = (msg: string) => {
    setStatusMsg(msg);
    window.setTimeout(() => {
      setStatusMsg((curr) => (curr === msg ? '' : curr));
    }, 3000);
  };

  if (!canAccessNotepad) {
    return (
      <div className="vms-bevel-card rounded-2xl p-6 text-center max-w-lg mx-auto mt-6 space-y-2">
        <Lock className="w-8 h-8 text-[#dc2626] dark:text-[#ff4d6d] mx-auto" />
        <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
          প্রবেশাধিকার সংরক্ষিত
        </h2>
        <p className="text-xs text-slate-600 dark:text-slate-300">
          নোটপ্যাড শুধুমাত্র কোম্পানির মাস্টার এডমিন (ম্যানেজার-০১) অথবা সিস্টেম ডেভেলপার ব্যবহার করতে পারবেন।
        </p>
      </div>
    );
  }

  const resetNoteForm = () => {
    setEditingNoteId(null);
    setNoteTitle('');
    setNoteContent('');
    setNoteCategory('general');
    setNotePinned(false);
    setNoteLocked(false);
    setNoteFormOpen(false);
  };

  const openNewNoteForm = () => {
    setEditingNoteId(null);
    setNoteTitle('');
    setNoteContent('');
    setNoteCategory('general');
    setNotePinned(false);
    setNoteLocked(false);
    setNoteFormOpen(true);
    window.setTimeout(() => noteTitleInputRef.current?.focus(), 60);
  };

  const handleEditNote = (note: AdminNote) => {
    if (note.isLocked) {
      setErrorMsg('নোটটি লক করা আছে। এডিট করতে আগে আনলক করুন।');
      return;
    }
    setEditingNoteId(note.id);
    setNoteTitle(note.title);
    setNoteContent(note.content);
    setNoteCategory(note.category);
    setNotePinned(Boolean(note.isPinned));
    setNoteLocked(Boolean(note.isLocked));
    setNoteFormOpen(true);
    window.setTimeout(() => noteTitleInputRef.current?.focus(), 60);
  };

  const handleSaveNote = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!noteTitle.trim() && !noteContent.trim()) {
      setErrorMsg('অনুগ্রহ করে নোটের শিরোনাম অথবা বিস্তারিত লিখুন।');
      return;
    }
    setSavingNote(true);
    try {
      if (editingNoteId) {
        const res = await api.updateAdminNote(editingNoteId, {
          title: noteTitle.trim() || 'শিরোনামহীন নোট',
          content: noteContent.trim(),
          category: noteCategory,
          isPinned: notePinned,
          isLocked: noteLocked,
        });
        setNotes((prev) =>
          prev
            .map((n) => (n.id === editingNoteId ? res.note : n))
            .sort((a, b) => (a.isPinned !== b.isPinned ? (a.isPinned ? -1 : 1) : b.updatedAt.localeCompare(a.updatedAt)))
        );
        flashStatus('নোট আপডেট করা হয়েছে।');
      } else {
        const res = await api.createAdminNote({
          title: noteTitle.trim() || 'শিরোনামহীন নোট',
          content: noteContent.trim(),
          category: noteCategory,
          isPinned: notePinned,
          isLocked: noteLocked,
        });
        setNotes((prev) =>
          [res.note, ...prev].sort((a, b) =>
            a.isPinned !== b.isPinned ? (a.isPinned ? -1 : 1) : b.updatedAt.localeCompare(a.updatedAt)
          )
        );
        flashStatus('নতুন নোট সংরক্ষণ করা হয়েছে।');
      }
      resetNoteForm();
    } catch (err: any) {
      setErrorMsg(err?.message || 'নোট সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingNote(false);
    }
  };

  const handleTogglePinNote = async (note: AdminNote) => {
    if (note.isLocked) {
      setErrorMsg('লক করা নোটের পিন পরিবর্তন করতে আগে আনলক করুন।');
      return;
    }
    try {
      const res = await api.updateAdminNote(note.id, { isPinned: !note.isPinned });
      setNotes((prev) =>
        prev
          .map((n) => (n.id === note.id ? res.note : n))
          .sort((a, b) => (a.isPinned !== b.isPinned ? (a.isPinned ? -1 : 1) : b.updatedAt.localeCompare(a.updatedAt)))
      );
    } catch (err: any) {
      setErrorMsg(err?.message || 'পিন পরিবর্তন করা যায়নি।');
    }
  };

  const handleToggleLockNote = async (note: AdminNote) => {
    try {
      const nextLocked = !Boolean(note.isLocked);
      const res = await api.updateAdminNote(note.id, { isLocked: nextLocked });
      setNotes((prev) => prev.map((n) => (n.id === note.id ? res.note : n)));
      if (nextLocked && editingNoteId === note.id) {
        resetNoteForm();
      }
      flashStatus(nextLocked ? 'নোটটি লক করা হয়েছে।' : 'নোটটি আনলক করা হয়েছে।');
    } catch (err: any) {
      setErrorMsg(err?.message || 'নোটের লক অবস্থা পরিবর্তন করা যায়নি।');
    }
  };

  const handleDeleteNote = async (id: string) => {
    try {
      await api.deleteAdminNote(id);
      setNotes((prev) => prev.filter((n) => n.id !== id));
      setConfirmDeleteNoteId(null);
      if (editingNoteId === id) resetNoteForm();
      flashStatus('নোট মুছে ফেলা হয়েছে।');
    } catch (err: any) {
      setErrorMsg(err?.message || 'নোট ডিলিট করা যায়নি।');
    }
  };

  const resetTodoForm = () => {
    setEditingTodoId(null);
    setTodoTitle('');
    setTodoNotes('');
    setTodoPriority('medium');
    setTodoDueDate('');
    setTodoPinned(true);
  };

  const handleEditTodo = (todo: AdminTodo) => {
    setEditingTodoId(todo.id);
    setTodoTitle(todo.title);
    setTodoNotes(todo.notes || '');
    setTodoPriority(todo.priority);
    setTodoDueDate(todo.dueDate || '');
    setTodoPinned(Boolean(todo.isPinned));
    window.setTimeout(() => todoTitleInputRef.current?.focus(), 60);
  };

  const handleSaveTodo = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    if (!todoTitle.trim()) {
      setErrorMsg('টু-ডু কাজের শিরোনাম লিখুন।');
      return;
    }
    setSavingTodo(true);
    try {
      if (editingTodoId) {
        const res = await api.updateAdminTodo(editingTodoId, {
          title: todoTitle.trim(),
          notes: todoNotes.trim(),
          priority: todoPriority,
          dueDate: todoDueDate.trim(),
          isPinned: todoPinned,
        });
        setTodos((prev) =>
          prev
            .map((t) => (t.id === editingTodoId ? res.todo : t))
            .sort((a, b) => (Boolean(a.isPinned) !== Boolean(b.isPinned) ? (a.isPinned ? -1 : 1) : b.updatedAt.localeCompare(a.updatedAt)))
        );
        flashStatus('কাজের তথ্য আপডেট করা হয়েছে।');
      } else {
        const res = await api.createAdminTodo({
          title: todoTitle.trim(),
          notes: todoNotes.trim(),
          priority: todoPriority,
          dueDate: todoDueDate.trim(),
          isPinned: todoPinned,
        });
        setTodos((prev) =>
          [res.todo, ...prev].sort((a, b) =>
            Boolean(a.isPinned) !== Boolean(b.isPinned) ? (a.isPinned ? -1 : 1) : b.updatedAt.localeCompare(a.updatedAt)
          )
        );
        flashStatus('নতুন কাজ তালিকায় যুক্ত হয়েছে।');
      }
      resetTodoForm();
    } catch (err: any) {
      setErrorMsg(err?.message || 'কাজ সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSavingTodo(false);
    }
  };

  const handleToggleTodoPin = async (todo: AdminTodo) => {
    try {
      const nextPinned = !Boolean(todo.isPinned);
      const res = await api.updateAdminTodo(todo.id, { isPinned: nextPinned });
      setTodos((prev) =>
        prev
          .map((t) => (t.id === todo.id ? res.todo : t))
          .sort((a, b) => (Boolean(a.isPinned) !== Boolean(b.isPinned) ? (a.isPinned ? -1 : 1) : b.updatedAt.localeCompare(a.updatedAt)))
      );
      flashStatus(nextPinned ? 'নোটিশ বোর্ডে পিন করা হয়েছে।' : 'নোটিশ বোর্ড থেকে সরানো হয়েছে।');
    } catch (err: any) {
      setErrorMsg(err?.message || 'নোটিশ পিন পরিবর্তন করা যায়নি।');
    }
  };

  const handleToggleTodoComplete = async (todo: AdminTodo) => {
    try {
      const res = await api.updateAdminTodo(todo.id, { isCompleted: !todo.isCompleted });
      setTodos((prev) => prev.map((t) => (t.id === todo.id ? res.todo : t)));
    } catch (err: any) {
      setErrorMsg(err?.message || 'স্ট্যাটাস পরিবর্তন করা যায়নি।');
    }
  };

  const handleDeleteTodo = async (id: string) => {
    try {
      await api.deleteAdminTodo(id);
      setTodos((prev) => prev.filter((t) => t.id !== id));
      setConfirmDeleteTodoId(null);
      if (editingTodoId === id) resetTodoForm();
      flashStatus('কাজটি তালিকা থেকে সরানো হয়েছে।');
    } catch (err: any) {
      setErrorMsg(err?.message || 'কাজটি ডিলিট করা যায়নি।');
    }
  };

  const normalizedQuery = searchTerm.trim().toLowerCase();
  const filteredNotes = notes.filter((note) => {
    if (categoryFilter !== 'all' && note.category !== categoryFilter) return false;
    if (!normalizedQuery) return true;
    return (
      note.title.toLowerCase().includes(normalizedQuery) ||
      note.content.toLowerCase().includes(normalizedQuery)
    );
  });

  const filteredTodos = todos.filter((todo) => {
    if (todoFilter === 'active' && todo.isCompleted) return false;
    if (todoFilter === 'completed' && !todo.isCompleted) return false;
    if (!normalizedQuery) return true;
    return (
      todo.title.toLowerCase().includes(normalizedQuery) ||
      (todo.notes || '').toLowerCase().includes(normalizedQuery)
    );
  });

  const pinnedNotesCount = notes.filter((n) => n.isPinned).length;
  const activeTodosCount = todos.filter((t) => !t.isCompleted).length;
  const completedTodosCount = todos.filter((t) => t.isCompleted).length;

  return (
    <div className="space-y-4">
      {/* Top Bar */}
      <div className="vms-bevel-card rounded-2xl p-3.5 sm:p-4 flex flex-col lg:flex-row lg:items-center justify-between gap-3">
        <div className="space-y-1">
          <div className="flex items-center gap-2">
            <NotebookPen className="w-5 h-5 text-[#0284c7] dark:text-[#00e5ff]" />
            <h2 className="text-sm sm:text-base font-extrabold text-slate-950 dark:text-white">
              {isSystemDeveloper
                ? 'ডেভেলপার নোটপ্যাড ও টু-ডু লিস্ট (System Developer)'
                : 'এডমিন নোটপ্যাড ও নোটিশ টু-ডু লিস্ট (মাস্টার এডমিন — ম্যানেজার-০১)'}
            </h2>
          </div>
          <p className="text-[11px] font-medium text-slate-600 dark:text-slate-300 flex items-center gap-1.5">
            <Lock className="w-3.5 h-3.5 text-[#15803d] dark:text-[#22ff66] shrink-0" />
            <span>
              নোটপ্যাডে জরুরি তথ্য লক করে নিরাপদে রাখুন, এবং টু-ডু লিস্ট পিন করে ড্যাশবোর্ড নোটিশ বোর্ডে সকল স্টাফকে জানান।
            </span>
          </p>
        </div>

        {/* Summary Counters + Search */}
        <div className="flex flex-wrap items-center gap-2">
          <div className="grid grid-cols-4 gap-1.5 text-center border border-slate-200 dark:border-[#1e355e] rounded-xl px-2.5 py-1.5 bg-[#f8fafc] dark:bg-[#071124]">
            <div className="px-1.5">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">নোট</div>
              <div className="text-xs font-extrabold text-[#1d4ed8] dark:text-[#5ceeff] tabular-nums">
                {toBengaliDigits(notes.length)}
              </div>
            </div>
            <div className="px-1.5 border-l border-slate-200 dark:border-[#1e355e]">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">পিন</div>
              <div className="text-xs font-extrabold text-amber-600 dark:text-[#ffb020] tabular-nums">
                {toBengaliDigits(pinnedNotesCount)}
              </div>
            </div>
            <div className="px-1.5 border-l border-slate-200 dark:border-[#1e355e]">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">বাকি কাজ</div>
              <div className="text-xs font-extrabold text-[#dc2626] dark:text-[#ff4d6d] tabular-nums">
                {toBengaliDigits(activeTodosCount)}
              </div>
            </div>
            <div className="px-1.5 border-l border-slate-200 dark:border-[#1e355e]">
              <div className="text-[10px] font-bold text-slate-500 dark:text-slate-400">সম্পন্ন</div>
              <div className="text-xs font-extrabold text-[#15803d] dark:text-[#22ff66] tabular-nums">
                {toBengaliDigits(completedTodosCount)}
              </div>
            </div>
          </div>

          <div className="relative flex-1 min-w-[190px]">
            <Search className="w-3.5 h-3.5 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="text"
              value={searchTerm}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder="নোট বা কাজ খুঁজুন..."
              className="w-full pl-8 pr-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#071124] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] dark:focus:ring-[#00e5ff]"
            />
          </div>
        </div>
      </div>

      {errorMsg && (
        <div className="p-3 rounded-xl border border-[#dc2626]/40 bg-rose-50 dark:bg-rose-950/30 text-[#dc2626] dark:text-[#ff4d6d] text-xs font-bold flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>{errorMsg}</span>
        </div>
      )}

      {statusMsg && (
        <div className="p-3 rounded-xl border border-[#15803d]/40 bg-emerald-50 dark:bg-emerald-950/30 text-[#15803d] dark:text-[#22ff66] text-xs font-bold flex items-center gap-2">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>{statusMsg}</span>
        </div>
      )}

      {/* Dual Workspace Grid */}
      <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
        {/* LEFT PANEL: NOTEPAD (7 Cols) */}
        <section className="lg:col-span-7 vms-bevel-card rounded-2xl p-3.5 sm:p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#1c3358]">
            <div className="flex items-center gap-2">
              <NotebookPen className="w-4 h-4 text-[#1d4ed8] dark:text-[#5ceeff]" />
              <h3 className="text-sm font-extrabold text-slate-950 dark:text-white">
                ব্যক্তিগত নোটপ্যাড (Notepad)
              </h3>
            </div>
            <button
              type="button"
              onClick={noteFormOpen ? resetNoteForm : openNewNoteForm}
              className="px-3 py-1.5 rounded-xl vms-seatplan-btn text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer whitespace-nowrap shrink-0"
            >
              {noteFormOpen ? <X className="w-3.5 h-3.5" /> : <Plus className="w-3.5 h-3.5" />}
              <span>{noteFormOpen ? 'বন্ধ করুন' : 'নতুন নোট'}</span>
            </button>
          </div>

          {/* Inline Create / Edit Note Form */}
          {noteFormOpen && (
            <form
              onSubmit={handleSaveNote}
              className="p-3 rounded-xl border border-[#bfdbfe] dark:border-[#00e5ff]/40 bg-[#f8fafc] dark:bg-[#071124] space-y-2.5"
            >
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  ref={noteTitleInputRef}
                  type="text"
                  value={noteTitle}
                  onChange={(e) => setNoteTitle(e.target.value)}
                  placeholder="নোটের শিরোনাম (যেমন: গাড়ি মেরামত / স্টাফ হিসাব)..."
                  maxLength={160}
                  className="flex-1 px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#0b162c] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] dark:focus:ring-[#00e5ff]"
                />
                <select
                  value={noteCategory}
                  onChange={(e) => setNoteCategory(e.target.value as AdminNoteCategory)}
                  className="px-2.5 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#0b162c] text-slate-900 dark:text-white focus:outline-none"
                >
                  {NOTE_CATEGORIES.map((c) => (
                    <option key={c.key} value={c.key}>
                      {c.label}
                    </option>
                  ))}
                </select>
              </div>

              <textarea
                rows={4}
                value={noteContent}
                onChange={(e) => setNoteContent(e.target.value)}
                placeholder="আপনার গুরুত্বপূর্ণ তথ্য বা বিবরণ এখানে লিখুন..."
                maxLength={8000}
                className="w-full px-3 py-2 text-xs rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#0b162c] text-slate-900 dark:text-white leading-relaxed focus:outline-none focus:ring-2 focus:ring-[#1d4ed8] dark:focus:ring-[#00e5ff]"
              />

              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={notePinned}
                      onChange={(e) => setNotePinned(e.target.checked)}
                      className="rounded border-slate-300 text-[#0284c7]"
                    />
                    <span>সবার উপরে পিন করে রাখুন</span>
                  </label>
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-amber-700 dark:text-[#ffb020] cursor-pointer">
                    <input
                      type="checkbox"
                      checked={noteLocked}
                      onChange={(e) => setNoteLocked(e.target.checked)}
                      className="rounded border-amber-400 text-amber-600"
                    />
                    <Lock className="w-3.5 h-3.5" />
                    <span>নোটটি লক করে রাখুন</span>
                  </label>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={resetNoteForm}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#1e355e] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    বাতিল
                  </button>
                  <button
                    type="submit"
                    disabled={savingNote}
                    className="px-3.5 py-1.5 rounded-xl bg-[#15803d] hover:bg-[#166534] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>{savingNote ? 'সংরক্ষণ হচ্ছে...' : editingNoteId ? 'আপডেট করুন' : 'সংরক্ষণ করুন'}</span>
                  </button>
                </div>
              </div>
            </form>
          )}

          {/* Category Filter Strip */}
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => setCategoryFilter('all')}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                categoryFilter === 'all'
                  ? 'vms-tab-selected'
                  : 'bg-white dark:bg-[#071124] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#1e355e]'
              }`}
            >
              সব ({toBengaliDigits(notes.length)})
            </button>
            {NOTE_CATEGORIES.map((cat) => (
              <button
                key={cat.key}
                type="button"
                onClick={() => setCategoryFilter(cat.key)}
                className={`px-2.5 py-1 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors ${
                  categoryFilter === cat.key
                    ? 'vms-tab-selected'
                    : 'bg-white dark:bg-[#071124] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#1e355e]'
                }`}
              >
                {cat.label}
              </button>
            ))}
          </div>

          {/* Notes List */}
          {loading ? (
            <div className="space-y-2.5">
              {[1, 2, 3].map((k) => (
                <div key={k} className="h-20 rounded-xl border border-slate-200 dark:border-[#1e355e] bg-slate-100/70 dark:bg-[#09152b] animate-pulse" />
              ))}
            </div>
          ) : filteredNotes.length === 0 ? (
            <div className="py-10 px-4 text-center border border-dashed border-slate-300 dark:border-[#1e355e] rounded-xl space-y-2.5">
              <NotebookPen className="w-7 h-7 text-slate-400 mx-auto" />
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {notes.length === 0
                  ? 'এখনো কোনো নোট সংরক্ষণ করা হয়নি'
                  : 'এই ফিল্টারে কোনো নোট পাওয়া যায়নি'}
              </div>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                গাড়ি, স্টাফ, পিন/পাসওয়ার্ড বা জরুরি তথ্য লিখে লক করে রাখুন।
              </p>
              {notes.length === 0 && !noteFormOpen && (
                <button
                  type="button"
                  onClick={openNewNoteForm}
                  className="px-3.5 py-1.5 rounded-xl vms-seatplan-btn text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>প্রথম নোট লিখুন</span>
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#1c3358] border border-slate-200 dark:border-[#1e355e] rounded-xl overflow-hidden bg-white dark:bg-[#071124]">
              {filteredNotes.map((note) => {
                const catMeta = NOTE_CATEGORIES.find((c) => c.key === note.category) || NOTE_CATEGORIES[0];
                const isConfirmingDel = confirmDeleteNoteId === note.id;
                return (
                  <div
                    key={note.id}
                    className={`p-3 space-y-1.5 transition-colors ${
                      note.isPinned ? 'bg-amber-50/40 dark:bg-[#10203d]' : ''
                    }`}
                  >
                    <div className="flex items-start justify-between gap-2">
                      <div className="min-w-0 flex-1 space-y-1">
                        <div className="flex flex-wrap items-center gap-2">
                          <span className={`px-2 py-0.5 rounded border text-[10px] font-extrabold ${catMeta.accentClass}`}>
                            {catMeta.label}
                          </span>
                          {note.isPinned && (
                            <span className="text-[10px] font-extrabold text-amber-600 dark:text-[#ffb020] inline-flex items-center gap-0.5">
                              <Pin className="w-3 h-3" />
                              পিন করা
                            </span>
                          )}
                          {note.isLocked && (
                            <span className="text-[10px] font-extrabold text-rose-600 dark:text-[#ff4d6d] inline-flex items-center gap-0.5">
                              <Lock className="w-3 h-3" />
                              লক করা
                            </span>
                          )}
                          <span className="text-[10px] text-slate-500 dark:text-slate-400 tabular-nums">
                            {formatBengaliDate(note.updatedAt.split('T')[0])}
                          </span>
                        </div>
                        <h4 className="text-xs sm:text-sm font-extrabold text-slate-950 dark:text-white break-words">
                          {note.title}
                        </h4>
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => handleToggleLockNote(note)}
                          title={note.isLocked ? 'নোট আনলক করুন' : 'নোট লক করুন'}
                          className={`p-1.5 rounded-lg border cursor-pointer ${
                            note.isLocked
                              ? 'border-amber-300 dark:border-amber-500/60 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-amber-300'
                              : 'border-slate-200 dark:border-[#1e355e] text-slate-600 dark:text-slate-300 hover:text-amber-600'
                          }`}
                        >
                          {note.isLocked ? <Unlock className="w-3.5 h-3.5" /> : <Lock className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleTogglePinNote(note)}
                          disabled={Boolean(note.isLocked)}
                          title={note.isPinned ? 'পিন সরান' : 'উপরে পিন করুন'}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e355e] text-slate-600 dark:text-slate-300 hover:text-amber-600 dark:hover:text-[#ffb020] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          {note.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEditNote(note)}
                          disabled={Boolean(note.isLocked)}
                          title={note.isLocked ? 'লক করা নোট এডিট করতে আনলক করুন' : 'এডিট করুন'}
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e355e] text-[#0284c7] dark:text-[#5ceeff] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        {isConfirmingDel ? (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => handleDeleteNote(note.id)}
                              className="px-2 py-1 rounded-lg bg-[#dc2626] text-white text-[10px] font-bold cursor-pointer"
                            >
                              নিশ্চিত
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteNoteId(null)}
                              className="px-1.5 py-1 rounded-lg border border-slate-200 dark:border-[#1e355e] text-[10px] font-bold cursor-pointer"
                            >
                              না
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            disabled={Boolean(note.isLocked)}
                            onClick={() => setConfirmDeleteNoteId(note.id)}
                            title={note.isLocked ? 'লক করা নোট ডিলিট করতে আনলক করুন' : 'মুছে ফেলুন'}
                            className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e355e] text-[#dc2626] dark:text-[#ff4d6d] cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>

                    {note.isLocked ? (
                      <div className="p-2.5 rounded-lg bg-slate-100 dark:bg-[#0c1b36] border border-slate-200 dark:border-[#243d6b] text-[11px] font-bold text-slate-600 dark:text-slate-300 flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5">
                          <Lock className="w-3.5 h-3.5 text-amber-600 dark:text-amber-400 shrink-0" />
                          <span>এই নোটের তথ্য লক করা আছে। দেখতে চাইলে আনলক করুন।</span>
                        </span>
                        <button
                          type="button"
                          onClick={() => handleToggleLockNote(note)}
                          className="px-2 py-0.5 rounded bg-white dark:bg-[#152647] border border-[#b6c5d8] dark:border-[#4163a1] text-[10px] font-extrabold text-slate-900 dark:text-white cursor-pointer shrink-0"
                        >
                          আনলক
                        </button>
                      </div>
                    ) : (
                      note.content && (
                        <p className="text-xs text-slate-700 dark:text-slate-200 whitespace-pre-wrap leading-relaxed break-words">
                          {note.content}
                        </p>
                      )
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </section>

        {/* RIGHT PANEL: TO-DO LIST (5 Cols) */}
        <section className="lg:col-span-5 vms-bevel-card rounded-2xl p-3.5 sm:p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200 dark:border-[#1c3358]">
            <div className="flex items-center gap-2">
              <ListTodo className="w-4 h-4 text-[#15803d] dark:text-[#22ff66]" />
              <h3 className="text-sm font-extrabold text-slate-950 dark:text-white">
                করণীয় ও নোটিশ বোর্ড (To-Do List)
              </h3>
            </div>
            <span className="text-[11px] font-bold text-[#15803d] dark:text-[#22ff66] tabular-nums">
              {toBengaliDigits(activeTodosCount)} বাকি
            </span>
          </div>

          {!isSystemDeveloper && (
            <div className="px-2.5 py-1.5 rounded-xl bg-emerald-50/70 dark:bg-[#0d291c]/60 border border-emerald-200 dark:border-emerald-700/50 text-[11px] font-semibold text-[#15803d] dark:text-[#22ff66] flex items-center gap-1.5">
              <Megaphone className="w-3.5 h-3.5 shrink-0" />
              <span>পিন করা কাজগুলো ড্যাশবোর্ডের নোটিশ বোর্ডে ড্রাইভার, সুপারভাইজার ও সকল স্টাফ দেখতে পাবেন।</span>
            </div>
          )}

          {/* Add / Edit To-Do Form */}
          <form
            onSubmit={handleSaveTodo}
            className="p-3 rounded-xl border border-slate-200 dark:border-[#1e355e] bg-[#f8fafc] dark:bg-[#071124] space-y-2.5"
          >
            <input
              ref={todoTitleInputRef}
              type="text"
              value={todoTitle}
              onChange={(e) => setTodoTitle(e.target.value)}
              placeholder="নতুন কাজের নাম বা নোটিশ লিখুন..."
              maxLength={200}
              className="w-full px-3 py-2 text-xs font-bold rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#0b162c] text-slate-900 dark:text-white focus:outline-none focus:ring-2 focus:ring-[#15803d] dark:focus:ring-[#00e5ff]"
            />

            <div className="grid grid-cols-2 gap-2">
              <div>
                <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  অগ্রাধিকার
                </label>
                <select
                  value={todoPriority}
                  onChange={(e) => setTodoPriority(e.target.value as AdminTodoPriority)}
                  className="w-full px-2.5 py-1.5 text-xs font-bold rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#0b162c] text-slate-900 dark:text-white"
                >
                  <option value="high">উচ্চ (জরুরি)</option>
                  <option value="medium">মাঝারি</option>
                  <option value="low">সাধারণ</option>
                </select>
              </div>
              <div>
                <label className="block text-[10px] font-bold text-slate-600 dark:text-slate-300 mb-1">
                  টার্গেট তারিখ (ঐচ্ছিক)
                </label>
                <DateInput
                  value={todoDueDate}
                  onChange={(e) => setTodoDueDate(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#0b162c] text-slate-900 dark:text-white tabular-nums"
                />
              </div>
            </div>

            <input
              type="text"
              value={todoNotes}
              onChange={(e) => setTodoNotes(e.target.value)}
              placeholder="সংক্ষিপ্ত মন্তব্য (ঐচ্ছিক)..."
              maxLength={1000}
              className="w-full px-3 py-1.5 text-xs rounded-xl border border-slate-200 dark:border-[#1e355e] bg-white dark:bg-[#0b162c] text-slate-900 dark:text-white"
            />

            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={todoPinned}
                  onChange={(e) => setTodoPinned(e.target.checked)}
                  className="rounded border-slate-300 text-[#15803d]"
                />
                <Pin className="w-3.5 h-3.5 text-amber-600 dark:text-[#ffb020]" />
                <span>নোটিশ বোর্ডে পিন করুন</span>
              </label>

              <div className="flex items-center gap-2">
                {editingTodoId && (
                  <button
                    type="button"
                    onClick={resetTodoForm}
                    className="px-3 py-1.5 rounded-xl border border-slate-200 dark:border-[#1e355e] text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer"
                  >
                    বাতিল
                  </button>
                )}
                <button
                  type="submit"
                  disabled={savingTodo}
                  className="px-3.5 py-1.5 rounded-xl bg-[#15803d] hover:bg-[#166534] text-white text-xs font-bold inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-60"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>{savingTodo ? 'সংরক্ষণ হচ্ছে...' : editingTodoId ? 'কাজ আপডেট করুন' : 'তালিকায় যোগ করুন'}</span>
                </button>
              </div>
            </div>
          </form>

          {/* Filter Tabs */}
          <div className="grid grid-cols-3 gap-1.5">
            {(
              [
                { key: 'active', label: `বাকি (${toBengaliDigits(activeTodosCount)})` },
                { key: 'completed', label: `সম্পন্ন (${toBengaliDigits(completedTodosCount)})` },
                { key: 'all', label: `সব (${toBengaliDigits(todos.length)})` },
              ] as const
            ).map((tab) => (
              <button
                key={tab.key}
                type="button"
                onClick={() => setTodoFilter(tab.key)}
                className={`py-1.5 px-2 rounded-lg text-[11px] font-bold border cursor-pointer transition-colors tabular-nums ${
                  todoFilter === tab.key
                    ? 'bg-[#15803d] text-white border-[#15803d]'
                    : 'bg-white dark:bg-[#071124] text-slate-700 dark:text-slate-300 border-slate-200 dark:border-[#1e355e]'
                }`}
              >
                {tab.label}
              </button>
            ))}
          </div>

          {/* Todo Checklist */}
          {loading ? (
            <div className="space-y-2">
              {[1, 2, 3].map((k) => (
                <div key={k} className="h-14 rounded-xl border border-slate-200 dark:border-[#1e355e] bg-slate-100/70 dark:bg-[#09152b] animate-pulse" />
              ))}
            </div>
          ) : filteredTodos.length === 0 ? (
            <div className="py-8 px-4 text-center border border-dashed border-slate-300 dark:border-[#1e355e] rounded-xl space-y-2">
              <ListTodo className="w-6 h-6 text-slate-400 mx-auto" />
              <div className="text-xs font-bold text-slate-700 dark:text-slate-200">
                {todos.length === 0
                  ? 'এখনো কোনো করণীয় কাজ যুক্ত করা হয়নি'
                  : 'এই তালিকায় কোনো কাজ নেই'}
              </div>
              {todos.length === 0 && (
                <button
                  type="button"
                  onClick={() => todoTitleInputRef.current?.focus()}
                  className="px-3 py-1.5 rounded-xl bg-[#15803d] text-white text-xs font-bold inline-flex items-center gap-1 cursor-pointer"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>নতুন কাজ যোগ করুন</span>
                </button>
              )}
            </div>
          ) : (
            <div className="divide-y divide-slate-200 dark:divide-[#1c3358] border border-slate-200 dark:border-[#1e355e] rounded-xl overflow-hidden bg-white dark:bg-[#071124]">
              {filteredTodos.map((todo) => {
                const pMeta = PRIORITY_META[todo.priority] || PRIORITY_META.medium;
                const isConfirmingDel = confirmDeleteTodoId === todo.id;
                return (
                  <div
                    key={todo.id}
                    className={`p-3 flex items-start gap-2.5 transition-colors ${
                      todo.isCompleted ? 'opacity-70 bg-slate-50/60 dark:bg-[#060d1b]/60' : ''
                    }`}
                  >
                    <button
                      type="button"
                      onClick={() => handleToggleTodoComplete(todo)}
                      aria-label={todo.isCompleted ? 'অসম্পন্ন হিসেবে চিহ্নিত করুন' : 'সম্পন্ন হিসেবে চিহ্নিত করুন'}
                      className="mt-0.5 shrink-0 cursor-pointer text-[#15803d] dark:text-[#22ff66]"
                    >
                      {todo.isCompleted ? (
                        <CheckCircle2 className="w-5 h-5" />
                      ) : (
                        <Circle className="w-5 h-5 text-slate-400 dark:text-slate-500 hover:text-[#15803d] dark:hover:text-[#22ff66]" />
                      )}
                    </button>

                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className={`inline-flex items-center gap-1 text-[10px] font-extrabold ${pMeta.textClass}`}>
                          <span className={`w-1.5 h-1.5 rounded-full ${pMeta.barClass}`} />
                          {pMeta.label}
                        </span>
                        {todo.isPinned && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-600/50 text-[9.5px] font-extrabold text-amber-700 dark:text-[#ffb020]">
                            <Pin className="w-2.5 h-2.5" />
                            <span>নোটিশ বোর্ড</span>
                          </span>
                        )}
                        {todo.dueDate && (
                          <span className="inline-flex items-center gap-1 text-[10px] font-bold text-slate-600 dark:text-slate-300 tabular-nums">
                            <Calendar className="w-3 h-3 text-[#0284c7] dark:text-[#5ceeff]" />
                            {formatBengaliDate(todo.dueDate)}
                          </span>
                        )}
                      </div>

                      <div
                        className={`text-xs font-extrabold break-words ${
                          todo.isCompleted
                            ? 'line-through text-slate-500 dark:text-slate-400'
                            : 'text-slate-950 dark:text-white'
                        }`}
                      >
                        {todo.title}
                      </div>

                      {todo.notes && (
                        <div className="text-[11px] text-slate-600 dark:text-slate-300 break-words">
                          {todo.notes}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => handleToggleTodoPin(todo)}
                        title={todo.isPinned ? 'নোটিশ বোর্ড থেকে সরান' : 'নোটিশ বোর্ডে পিন করুন'}
                        className={`p-1.5 rounded-lg border cursor-pointer ${
                          todo.isPinned
                            ? 'border-amber-300 dark:border-amber-500/60 bg-amber-50 dark:bg-amber-950/30 text-amber-700 dark:text-[#ffb020]'
                            : 'border-slate-200 dark:border-[#1e355e] text-slate-500 dark:text-slate-300 hover:text-amber-600'
                        }`}
                      >
                        {todo.isPinned ? <PinOff className="w-3.5 h-3.5" /> : <Pin className="w-3.5 h-3.5" />}
                      </button>
                      <button
                        type="button"
                        onClick={() => handleEditTodo(todo)}
                        title="এডিট করুন"
                        className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e355e] text-[#0284c7] dark:text-[#5ceeff] cursor-pointer"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      {isConfirmingDel ? (
                        <div className="flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => handleDeleteTodo(todo.id)}
                            className="px-2 py-1 rounded-lg bg-[#dc2626] text-white text-[10px] font-bold cursor-pointer"
                          >
                            হ্যাঁ
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteTodoId(null)}
                            className="px-1.5 py-1 rounded-lg border border-slate-200 dark:border-[#1e355e] text-[10px] font-bold cursor-pointer"
                          >
                            না
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteTodoId(todo.id)}
                          title="মুছে ফেলুন"
                          className="p-1.5 rounded-lg border border-slate-200 dark:border-[#1e355e] text-[#dc2626] dark:text-[#ff4d6d] cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
