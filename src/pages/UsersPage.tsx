import React, { useState, useEffect } from 'react';
import { useAuth } from '../context/AuthContext.tsx';
import { api } from '../services/api.ts';
import type { User, Counter, Supervisor, Driver } from '../types/index.ts';
import { toBengaliDigits, formatBengaliDateTime } from '../utils/formatters.ts';
import { buildWhatsAppUrl, normalizeWhatsAppPhone } from '../utils/whatsapp.ts';
import {
  Users,
  Plus,
  Search,
  KeyRound,
  Shield,
  Phone,
  Building2,
  CheckCircle,
  AlertTriangle,
  RefreshCw,
  X,
  Edit,
  Trash2,
  UserCheck,
  Briefcase,
  UserCog,
  Truck,
  Lock,
  Mail,
  MessageCircle,
  UserPlus,
} from 'lucide-react';

export type UsersSubTab = 'create_user' | 'users' | 'supervisors' | 'drivers';

export const UsersPage: React.FC<{
  subTab?: UsersSubTab;
  onSubTabChange?: (tab: UsersSubTab) => void;
}> = ({ subTab, onSubTabChange }) => {
  const {
    user: currentUser,
    isManager1Only,
    canManageUsers,
    canManageStaffDirectory,
    isSystemDeveloper,
    activeCompanyId,
  } = useAuth();
  const [activeTab, setActiveTabState] = useState<UsersSubTab>(
    subTab || (canManageUsers ? 'users' : 'supervisors')
  );

  useEffect(() => {
    if (subTab && subTab !== activeTab) {
      if (!canManageUsers && (subTab === 'users' || subTab === 'create_user')) {
        setActiveTabState('supervisors');
      } else {
        setActiveTabState(subTab);
      }
    } else if (!canManageUsers && (activeTab === 'users' || activeTab === 'create_user')) {
      setActiveTabState('supervisors');
    }
  }, [subTab, canManageUsers]);

  const setActiveTab = (tab: UsersSubTab) => {
    setActiveTabState(tab);
    onSubTabChange?.(tab);
  };
  const [users, setUsers] = useState<User[]>([]);
  const [supervisors, setSupervisors] = useState<Supervisor[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [counters, setCounters] = useState<Counter[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [searchTerm, setSearchTerm] = useState<string>('');

  // User Modal / Inline Creator State
  const [isUserModalOpen, setIsUserModalOpen] = useState<boolean>(false);
  const [editingUser, setEditingUser] = useState<User | null>(null);
  const [loginId, setLoginId] = useState<string>('');
  const [email, setEmail] = useState<string>('');
  const [emailTouched, setEmailTouched] = useState<boolean>(false);
  const [name, setName] = useState<string>('');
  const [role, setRole] = useState<User['role']>('booking_point');
  const [counterId, setCounterId] = useState<string>('');
  const [phone, setPhone] = useState<string>('');
  const [password, setPassword] = useState<string>('');
  const [pin, setPin] = useState<string>('');
  const [status, setStatus] = useState<'active' | 'inactive'>('active');

  // Supervisor Modal & Quick-Add State (Name + WhatsApp Phone)
  const [isSupModalOpen, setIsSupModalOpen] = useState<boolean>(false);
  const [editingSup, setEditingSup] = useState<Supervisor | null>(null);
  const [supName, setSupName] = useState<string>('');
  const [supPhone, setSupPhone] = useState<string>('');
  const [quickSupNames, setQuickSupNames] = useState<string>('');
  const [quickSupPhone, setQuickSupPhone] = useState<string>('');
  const [supSubmitting, setSupSubmitting] = useState<boolean>(false);

  // Driver Modal & Quick-Add State (Name + WhatsApp Phone)
  const [isDriverModalOpen, setIsDriverModalOpen] = useState<boolean>(false);
  const [editingDriver, setEditingDriver] = useState<Driver | null>(null);
  const [driverName, setDriverName] = useState<string>('');
  const [driverPhone, setDriverPhone] = useState<string>('');
  const [quickDriverNames, setQuickDriverNames] = useState<string>('');
  const [quickDriverPhone, setQuickDriverPhone] = useState<string>('');
  const [driverSubmitting, setDriverSubmitting] = useState<boolean>(false);

  const [errorMsg, setErrorMsg] = useState<string>('');
  const [successMsg, setSuccessMsg] = useState<string>('');
  const [deleteConfirmTarget, setDeleteConfirmTarget] = useState<{
    type: 'user' | 'supervisor' | 'driver';
    id: string;
    name: string;
  } | null>(null);
  const [deletingTarget, setDeletingTarget] = useState<boolean>(false);

  const fetchData = async () => {
    setLoading(true);
    try {
      const [uRes, cRes, sRes, dRes] = await Promise.all([
        canManageUsers
          ? api.getUsers().catch(() => ({ users: [] as User[] }))
          : Promise.resolve({ users: [] as User[] }),
        api.getCounters(),
        api.getSupervisors(),
        api.getDrivers(),
      ]);
      setUsers(uRes.users);
      setCounters(cRes.counters);
      setSupervisors(sRes.supervisors);
      setDrivers(dRes.drivers || []);
    } catch (err) {
      console.error('Failed to load user, supervisor and driver data:', err);
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchData();
  }, [canManageUsers]);

  // USER CRUD
  const openAddUserModal = () => {
    setEditingUser(null);
    setLoginId('');
    setEmail('');
    setEmailTouched(false);
    setName('');
    setRole('booking_point');
    setCounterId(counters[0]?.id || '');
    setPhone('');
    setPassword('');
    setPin('');
    setStatus('active');
    setErrorMsg('');
    setIsUserModalOpen(true);
  };

  const openEditUserModal = (u: User) => {
    setEditingUser(u);
    setLoginId(u.loginId ?? '');
    setEmail(u.isCredentialHidden ? '' : (u.email ?? ''));
    setEmailTouched(false);
    setName(u.name ?? '');
    const normalizedEditRole: User['role'] =
      u.role === 'company_admin' || u.role === 'master_admin'
        ? 'manager_1'
        : u.role === 'moderator' || u.role === 'manager_2'
        ? 'md_1'
        : u.role === 'down_counter_head'
        ? 'coordinator'
        : u.role || 'booking_point';
    setRole(normalizedEditRole);
    setCounterId(u.counterId ?? '');
    setPhone(u.phone ?? '');
    setPassword('');
    setPin('');
    setStatus(u.status || 'active');
    setErrorMsg('');
    setIsUserModalOpen(true);
  };

  const handleSaveUser = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    const cleanPin = pin.trim();
    const cleanPwd = password.trim();
    const cleanEmail = email.trim().toLowerCase();

    if (cleanPin && (cleanPin.length < 4 || cleanPin.length > 6 || !/^\d+$/.test(cleanPin))) {
      setErrorMsg('ঐচ্ছিক পিন কোড অবশ্যই ৪ থেকে ৬ ডিজিটের সংখ্যা হতে হবে!');
      return;
    }
    if (cleanPwd && cleanPwd.length < 4) {
      setErrorMsg('পাসওয়ার্ড কমপক্ষে ৪ অক্ষরের হতে হবে!');
      return;
    }

    try {
      if (editingUser) {
        const updatePayload: any = {
          name,
          role,
          counterId: role === 'booking_point' ? counterId : null,
          phone,
          status,
          pin: cleanPin || undefined,
          password: cleanPwd || undefined,
        };
        if (!editingUser.isCredentialHidden || emailTouched) {
          updatePayload.email = cleanEmail;
        }
        await api.updateUser(editingUser.id, updatePayload);
        setSuccessMsg(`ব্যবহারকারী "${name}" এর তথ্য সফলভাবে আপডেট হয়েছে!`);
      } else {
        if (!cleanPin && !cleanPwd) {
          setErrorMsg('নতুন ব্যবহারকারীর জন্য কমপক্ষে ৪ অক্ষরের পাসওয়ার্ড অথবা ৪-৬ ডিজিট পিন আবশ্যক!');
          return;
        }
        await api.createUser({
          loginId,
          email: cleanEmail || undefined,
          name,
          role,
          counterId: role === 'booking_point' ? counterId : undefined,
          phone,
          pin: cleanPin || undefined,
          password: cleanPwd || undefined,
          companyId: activeCompanyId || currentUser?.companyId,
        });
        setSuccessMsg(`নতুন ব্যবহারকারী "${name}" সফলভাবে তৈরি হয়েছে!`);
      }
      setIsUserModalOpen(false);
      if (activeTab === 'create_user' && !editingUser) {
        setLoginId('');
        setEmail('');
        setEmailTouched(false);
        setName('');
        setPhone('');
        setPassword('');
        setPin('');
      }
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'ব্যবহারকারী সংরক্ষণ ব্যর্থ হয়েছে।');
    }
  };

  const handleDeleteUser = (u: User) => {
    if (u.id === currentUser?.id) {
      setErrorMsg('আপনি নিজের একাউন্ট ডিলিট করতে পারবেন না!');
      return;
    }
    setErrorMsg('');
    setSuccessMsg('');
    setDeleteConfirmTarget({ type: 'user', id: u.id, name: u.name });
  };

  // SUPERVISOR CRUD (NAME ONLY - Comma-separated bulk add supported)
  const parseCommaNames = (raw: string): string[] =>
    raw
      .split(/[,،\n]+/)
      .map((s) => s.trim())
      .filter(Boolean);

  const openAddSupModal = () => {
    setEditingSup(null);
    setSupName('');
    setSupPhone('');
    setErrorMsg('');
    setIsSupModalOpen(true);
  };

  const openEditSupModal = (s: Supervisor) => {
    setEditingSup(s);
    setSupName(s.name ?? '');
    setSupPhone(s.phone ?? '');
    setErrorMsg('');
    setIsSupModalOpen(true);
  };

  const handleSaveSupervisor = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!supName.trim()) {
      setErrorMsg('সুপারভাইজারের নাম আবশ্যক!');
      return;
    }

    setSupSubmitting(true);
    try {
      if (editingSup) {
        await api.updateSupervisor(editingSup.id, {
          name: supName.trim(),
          phone: supPhone.trim(),
        });
        setSuccessMsg(`সুপারভাইজার "${supName.trim()}" এর তথ্য আপডেট হয়েছে!`);
      } else {
        const res = await api.createSupervisor({
          name: supName.trim(),
          phone: parseCommaNames(supName).length === 1 ? supPhone.trim() : undefined,
          companyId: activeCompanyId || currentUser?.companyId,
        });
        const count = res.createdCount || res.supervisors?.length || 1;
        setSuccessMsg(
          count > 1
            ? `একসাথে ${toBengaliDigits(count)} জন সুপারভাইজার সফলভাবে যুক্ত হয়েছে!`
            : `নতুন সুপারভাইজার "${res.supervisor?.name || supName.trim()}" তালিকায় যুক্ত হয়েছে!`
        );
      }
      setIsSupModalOpen(false);
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'সুপারভাইজার সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSupSubmitting(false);
    }
  };

  const handleQuickAddSupervisors = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!quickSupNames.trim()) return;

    setSupSubmitting(true);
    try {
      const namesCount = parseCommaNames(quickSupNames).length;
      const res = await api.createSupervisor({
        name: quickSupNames.trim(),
        phone: namesCount === 1 && quickSupPhone.trim() ? quickSupPhone.trim() : undefined,
        companyId: activeCompanyId || currentUser?.companyId,
      });
      const count = res.createdCount || res.supervisors?.length || 1;
      setQuickSupNames('');
      setQuickSupPhone('');
      setSuccessMsg(
        count > 1
          ? `একসাথে ${toBengaliDigits(count)} জন সুপারভাইজার সফলভাবে যুক্ত হয়েছে!`
          : `নতুন সুপারভাইজার "${res.supervisor?.name || ''}" তালিকায় যুক্ত হয়েছে!`
      );
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'সুপারভাইজার সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setSupSubmitting(false);
    }
  };

  const handleDeleteSupervisor = (s: Supervisor) => {
    setErrorMsg('');
    setSuccessMsg('');
    setDeleteConfirmTarget({ type: 'supervisor', id: s.id, name: s.name });
  };

  // DRIVER CRUD (NAME & WHATSAPP PHONE - Comma-separated bulk add supported)
  const openAddDriverModal = () => {
    setEditingDriver(null);
    setDriverName('');
    setDriverPhone('');
    setErrorMsg('');
    setIsDriverModalOpen(true);
  };

  const openEditDriverModal = (d: Driver) => {
    setEditingDriver(d);
    setDriverName(d.name ?? '');
    setDriverPhone(d.phone ?? '');
    setErrorMsg('');
    setIsDriverModalOpen(true);
  };

  const handleSaveDriver = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');

    if (!driverName.trim()) {
      setErrorMsg('ড্রাইভারের নাম আবশ্যক!');
      return;
    }

    setDriverSubmitting(true);
    try {
      if (editingDriver) {
        await api.updateDriver(editingDriver.id, {
          name: driverName.trim(),
          phone: driverPhone.trim(),
        });
        setSuccessMsg(`ড্রাইভার "${driverName.trim()}" এর তথ্য আপডেট হয়েছে!`);
      } else {
        const res = await api.createDriver({
          name: driverName.trim(),
          phone: parseCommaNames(driverName).length === 1 ? driverPhone.trim() : undefined,
          companyId: activeCompanyId || currentUser?.companyId,
        });
        const count = res.createdCount || res.drivers?.length || 1;
        setSuccessMsg(
          count > 1
            ? `একসাথে ${toBengaliDigits(count)} জন ড্রাইভার সফলভাবে যুক্ত হয়েছে!`
            : `নতুন ড্রাইভার "${res.driver?.name || driverName.trim()}" তালিকায় যুক্ত হয়েছে!`
        );
      }
      setIsDriverModalOpen(false);
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'ড্রাইভার সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setDriverSubmitting(false);
    }
  };

  const handleQuickAddDrivers = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg('');
    setSuccessMsg('');
    if (!quickDriverNames.trim()) return;

    setDriverSubmitting(true);
    try {
      const namesCount = parseCommaNames(quickDriverNames).length;
      const res = await api.createDriver({
        name: quickDriverNames.trim(),
        phone: namesCount === 1 && quickDriverPhone.trim() ? quickDriverPhone.trim() : undefined,
        companyId: activeCompanyId || currentUser?.companyId,
      });
      const count = res.createdCount || res.drivers?.length || 1;
      setQuickDriverNames('');
      setQuickDriverPhone('');
      setSuccessMsg(
        count > 1
          ? `একসাথে ${toBengaliDigits(count)} জন ড্রাইভার সফলভাবে যুক্ত হয়েছে!`
          : `নতুন ড্রাইভার "${res.driver?.name || ''}" তালিকায় যুক্ত হয়েছে!`
      );
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'ড্রাইভার সংরক্ষণ ব্যর্থ হয়েছে।');
    } finally {
      setDriverSubmitting(false);
    }
  };

  const handleDeleteDriver = (d: Driver) => {
    setErrorMsg('');
    setSuccessMsg('');
    setDeleteConfirmTarget({ type: 'driver', id: d.id, name: d.name });
  };

  const confirmDeleteTargetAction = async () => {
    if (!deleteConfirmTarget) return;
    setDeletingTarget(true);
    setErrorMsg('');
    setSuccessMsg('');
    try {
      if (deleteConfirmTarget.type === 'user') {
        await api.deleteUser(deleteConfirmTarget.id);
        setSuccessMsg(`ব্যবহারকারী "${deleteConfirmTarget.name}" সফলভাবে মুছে ফেলা হয়েছে!`);
      } else if (deleteConfirmTarget.type === 'supervisor') {
        await api.deleteSupervisor(deleteConfirmTarget.id);
        setSuccessMsg(`সুপারভাইজার "${deleteConfirmTarget.name}" সফলভাবে মুছে ফেলা হয়েছে!`);
      } else {
        await api.deleteDriver(deleteConfirmTarget.id);
        setSuccessMsg(`ড্রাইভার "${deleteConfirmTarget.name}" সফলভাবে মুছে ফেলা হয়েছে!`);
      }
      setDeleteConfirmTarget(null);
      await fetchData();
    } catch (err: any) {
      setErrorMsg(err.message || 'তথ্য মুছে ফেলা ব্যর্থ হয়েছে।');
    } finally {
      setDeletingTarget(false);
    }
  };

  const filteredUsers = users.filter((u) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    const visibleLoginId = u.isCredentialHidden ? '' : (u.loginId || '').toLowerCase();
    return (
      u.name.toLowerCase().includes(term) ||
      visibleLoginId.includes(term) ||
      (u.counterName && u.counterName.toLowerCase().includes(term))
    );
  });

  const filteredSupervisors = supervisors.filter((s) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return s.name.toLowerCase().includes(term) || (s.phone || '').toLowerCase().includes(term);
  });

  const filteredDrivers = drivers.filter((d) => {
    if (!searchTerm.trim()) return true;
    const term = searchTerm.toLowerCase();
    return d.name.toLowerCase().includes(term) || (d.phone || '').toLowerCase().includes(term);
  });

  return (
    <div className="space-y-3">
      {/* Compact Header */}
      <div className="vms-seatplan-route-card rounded-xl overflow-hidden">
        <div className="vms-seatplan-route-header px-3 py-2 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            {activeTab === 'supervisors' ? (
              <Briefcase className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#5ceeff]" />
            ) : activeTab === 'drivers' ? (
              <Truck className="w-4 h-4 shrink-0 text-emerald-700 dark:text-[#22ff66]" />
            ) : activeTab === 'create_user' ? (
              <UserPlus className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#5ceeff]" />
            ) : (
              <Users className="w-4 h-4 shrink-0 text-[#0284c7] dark:text-[#5ceeff]" />
            )}
            <div className="min-w-0">
              <h2 className="text-xs sm:text-sm font-bold leading-tight truncate text-slate-900 dark:text-white">
                {activeTab === 'supervisors'
                  ? `সুপারভাইজার (Mobile for WhatsApp) (${toBengaliDigits(supervisors.length)} জন)`
                  : activeTab === 'drivers'
                  ? `ড্রাইভার (Mobile for WhatsApp) (${toBengaliDigits(drivers.length)} জন)`
                  : activeTab === 'create_user'
                  ? 'ইউজার ক্রিয়েটর (সিস্টেম এডমিন অনলী)'
                  : `ইউজার ডাটা (${toBengaliDigits(users.length)} জন)`}
              </h2>
              <p className="hidden sm:block text-[10px] text-slate-600 dark:text-slate-300 leading-tight truncate">
                {activeTab === 'supervisors'
                  ? 'সুপারভাইজার নাম, WhatsApp মোবাইল নম্বর ও ট্রিপ তালিকা'
                  : activeTab === 'drivers'
                  ? 'ড্রাইভারের নাম, WhatsApp মোবাইল নম্বর ও ট্রিপ তালিকা'
                  : activeTab === 'create_user'
                  ? 'নতুন কাউন্টার অপারেটর, সুপারভাইজার, ড্রাইভার, সমন্বয়ক, পরিচালক, চেকার, ফুয়েল, ম্যানেজার ও এমডি একাউন্ট তৈরি'
                  : 'সকল নিবন্ধিত ইউজার, রোল, কাউন্টার ও নিরাপত্তা পরিচালনা'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={fetchData}
              className="p-1.5 vms-seatplan-btn rounded-lg transition-colors cursor-pointer"
              title="রিফ্রেশ"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} />
            </button>

            {activeTab !== 'create_user' && (
              activeTab === 'users' ? (
                canManageUsers && (
                  <button
                    type="button"
                    onClick={openAddUserModal}
                    className="px-2.5 py-1 vms-seatplan-btn text-[11px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>নতুন ইউজার</span>
                  </button>
                )
              ) : activeTab === 'supervisors' ? (
                canManageStaffDirectory && (
                  <button
                    type="button"
                    onClick={openAddSupModal}
                    className="px-2.5 py-1 vms-seatplan-btn text-[11px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>নতুন সুপারভাইজার</span>
                  </button>
                )
              ) : (
                canManageStaffDirectory && (
                  <button
                    type="button"
                    onClick={openAddDriverModal}
                    className="px-2.5 py-1 vms-seatplan-btn text-[11px] font-extrabold rounded-lg transition-all flex items-center gap-1 cursor-pointer"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>নতুন ড্রাইভার</span>
                  </button>
                )
              )
            )}
          </div>
        </div>
      </div>

      {/* Render internal tabs ONLY when not controlled externally by Sidebar tree */}
      {!subTab && (
        <div className="vms-tab-group p-1.5 rounded-xl shadow-2xs flex flex-wrap gap-1.5">
          {canManageUsers && (
            <>
              <button
                type="button"
                onClick={() => setActiveTab('create_user')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'create_user' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                <UserPlus className="w-3.5 h-3.5" />
                <span>ইউজার ক্রিয়েটর</span>
              </button>

              <button
                type="button"
                onClick={() => setActiveTab('users')}
                className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
                  activeTab === 'users' ? 'vms-tab-selected' : 'vms-tab-idle'
                }`}
              >
                <Shield className="w-3.5 h-3.5" />
                <span>ইউজার ডাটা ({toBengaliDigits(users.length)})</span>
              </button>
            </>
          )}

          <button
            type="button"
            onClick={() => setActiveTab('supervisors')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'supervisors' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            <Briefcase className="w-3.5 h-3.5" />
            <span>সুপারভাইজার ({toBengaliDigits(supervisors.length)})</span>
          </button>

          <button
            type="button"
            onClick={() => setActiveTab('drivers')}
            className={`px-3 py-1.5 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 cursor-pointer ${
              activeTab === 'drivers' ? 'vms-tab-selected' : 'vms-tab-idle'
            }`}
          >
            <Truck className="w-3.5 h-3.5" />
            <span>ড্রাইভার ({toBengaliDigits(drivers.length)})</span>
          </button>
        </div>
      )}

      {/* Messages */}
      {successMsg && (
        <div className="p-2.5 bg-[#eff6ff] text-[#1e3a8a] rounded-xl text-xs font-semibold border border-[#bfdbfe] flex items-center gap-2">
          <CheckCircle className="w-4 h-4 shrink-0 text-[#1d4ed8]" />
          <span>{successMsg}</span>
        </div>
      )}

      {errorMsg && (
        <div className="p-2.5 bg-red-50 text-red-700 rounded-xl text-xs font-semibold border border-red-200 flex items-center gap-2">
          <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
          <span>{errorMsg}</span>
        </div>
      )}

      {/* TAB 0: DEDICATED INLINE USER CREATOR */}
      {activeTab === 'create_user' && canManageUsers && (
        <form
          onSubmit={handleSaveUser}
          className="vms-seatplan-route-card rounded-xl overflow-hidden max-w-2xl"
        >
          <div className="vms-seatplan-route-header px-4 py-2.5 flex items-center justify-between">
            <div className="flex items-center gap-2">
              <UserPlus className="w-4 h-4 text-[#0284c7] dark:text-[#5ceeff]" />
              <span className="text-xs font-bold text-slate-900 dark:text-white">নতুন ইউজার ও রোল তৈরি করুন</span>
            </div>
            <button
              type="button"
              onClick={() => setActiveTab('users')}
              className="text-[11px] font-bold px-2.5 py-1 vms-seatplan-btn rounded-lg cursor-pointer"
            >
              ইউজার ডাটা দেখুন ({toBengaliDigits(users.length)})
            </button>
          </div>
          <div className="p-4 space-y-3.5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  লগইন আইডি (ইউনিক) *
                </label>
                <input
                  type="text"
                  value={loginId ?? ''}
                  onChange={(e) => setLoginId(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                  placeholder="যেমন: advisor01, counter01"
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                  required
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  ব্যবহারকারীর পূর্ণ নাম *
                </label>
                <input
                  type="text"
                  value={name ?? ''}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="যেমন: মোঃ করিম হোসেন"
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-semibold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                  required
                />
              </div>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">ভূমিকা (Role) *</label>
                <select
                  value={role ?? 'booking_point'}
                  onChange={(e) => setRole(e.target.value as any)}
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold focus:bg-white outline-none"
                >
                  <option value="booking_point">কাউন্টার বুকিং পয়েন্ট (Booking Operator)</option>
                  <option value="supervisor">সুপারভাইজার (রোড বুকিং অ্যাক্সেস)</option>
                  <option value="driver">ড্রাইভার (শুধুমাত্র ড্যাশবোর্ড ও ট্রিপ চার্ট)</option>
                  <option value="coordinator">সমন্বয়ক (ট্রিপ তৈরি ও ফিরতি ট্রিপ)</option>
                  <option value="advisor">পরিচালক / এ্যাডভাইজার (ভিউ, রোড বুকিং, প্রিন্ট ও পিডিএফ)</option>
                  <option value="fuel_manager">ফুয়েল ম্যানেজার (Fuel Manager)</option>
                  <option value="checker">চেকার (Checker ও রোড বুকিং)</option>
                  <option value="manager_3">ম্যানেজার</option>
                  <option value="md_1">ব্যবস্থাপনা পরিচালক-১</option>
                  <option value="md_2">ব্যবস্থাপনা পরিচালক-২</option>
                  <option value="md_3">ব্যবস্থাপনা পরিচালক-৩</option>
                  <option value="manager_1">সিস্টেম এডমিনিস্ট্রেটর (পূর্ণ ক্ষমতা)</option>
                </select>
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">মোবাইল ফোন নম্বর</label>
                <input
                  type="tel"
                  value={phone ?? ''}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="017xxxxxxxx"
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono focus:bg-white outline-none"
                />
              </div>
            </div>

            {role === 'booking_point' && (
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">
                  নির্ধারিত কাউন্টার নির্বাচন *
                </label>
                <select
                  value={counterId ?? ''}
                  onChange={(e) => setCounterId(e.target.value)}
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold focus:bg-white outline-none"
                  required
                >
                  <option value="">-- কাউন্টার সিলেক্ট করুন --</option>
                  {counters.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.name} ({c.code}) — {c.counterType === 'master_booking' ? 'মাষ্টার কাউন্টার' : 'রোড কাউন্টার'}
                    </option>
                  ))}
                </select>
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">ইমেইল (ঐচ্ছিক)</label>
                <input
                  type="email"
                  value={email ?? ''}
                  onChange={(e) => {
                    setEmail(e.target.value);
                    setEmailTouched(true);
                  }}
                  placeholder="user@company.com"
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">পাসওয়ার্ড (৪+ অক্ষর)</label>
                <input
                  type="password"
                  value={password ?? ''}
                  onChange={(e) => setPassword(e.target.value)}
                  placeholder="যেমন: Pass@123"
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                />
              </div>
              <div>
                <label className="block text-xs font-bold text-slate-800 mb-1">ঐচ্ছিক পিন (৪-৬ ডিজিট)</label>
                <input
                  type="password"
                  value={pin ?? ''}
                  onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  placeholder="৪-৬ ডিজিট"
                  className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono tracking-widest text-center font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                />
              </div>
            </div>

            <div className="pt-1 flex items-center justify-end gap-2">
              <button
                type="submit"
                className="px-5 py-2.5 min-h-[42px] vms-seatplan-btn rounded-xl text-xs font-bold transition-all flex items-center gap-1.5 cursor-pointer"
              >
                <UserPlus className="w-4 h-4" />
                <span>নতুন ইউজার তৈরি করুন</span>
              </button>
            </div>
          </div>
        </form>
      )}

      {/* Search Input (for directory tabs) */}
      {activeTab !== 'create_user' && (
        <div className="bg-white p-2 rounded-xl border border-slate-200 shadow-2xs flex items-center gap-1.5">
          <div className="relative flex-1">
            <div className="absolute inset-y-0 left-0 pl-2.5 flex items-center pointer-events-none text-slate-400">
              <Search className="w-3.5 h-3.5" />
            </div>
            <input
              type="text"
              value={searchTerm ?? ''}
              onChange={(e) => setSearchTerm(e.target.value)}
              placeholder={
                activeTab === 'users'
                  ? 'ব্যবহারকারীর নাম, লগইন আইডি বা কাউন্টার খুঁজুন...'
                  : activeTab === 'supervisors'
                  ? 'সুপারভাইজারের নাম বা WhatsApp মোবাইল দিয়ে খুঁজুন...'
                  : 'ড্রাইভারের নাম বা WhatsApp মোবাইল দিয়ে খুঁজুন...'
              }
              className="w-full h-8 pl-8 pr-2.5 bg-[#f8fafc] border border-slate-200 rounded-lg text-[11px] text-slate-900 focus:ring-2 focus:ring-[#1d4ed8] focus:bg-white outline-none"
            />
          </div>
        </div>
      )}

      {/* TAB 1: USERS TABLE */}
      {activeTab === 'users' && canManageUsers && (
        <div className="vms-seatplan-route-card rounded-xl overflow-hidden">
          <div className="overflow-x-auto">
            <table className="w-full text-left border-collapse border border-[#b6c5d8] dark:border-[#4163a1] text-xs">
              <thead>
                <tr className="font-bold text-[11px]">
                  <th className="py-1.5 px-2 border-r border-[#b6c5d8] dark:border-[#4163a1]">ব্যবহারকারী</th>
                  <th className="py-1.5 px-2 border-r border-[#b6c5d8] dark:border-[#4163a1]">লগইন আইডি</th>
                  <th className="py-1.5 px-2 border-r border-[#b6c5d8] dark:border-[#4163a1]">ভূমিকা (Role)</th>
                  <th className="py-1.5 px-2 border-r border-[#b6c5d8] dark:border-[#4163a1]">নিযুক্ত কাউন্টার</th>
                  <th className="py-1.5 px-2 border-r border-[#b6c5d8] dark:border-[#4163a1]">মোবাইল</th>
                  <th className="py-1.5 px-2 border-r border-[#b6c5d8] dark:border-[#4163a1] text-center">স্ট্যাটাস</th>
                  {isManager1Only && <th className="py-1.5 px-2 text-center w-[76px]">একশন</th>}
                </tr>
              </thead>
              <tbody className="divide-y divide-[#b6c5d8] dark:divide-[#4163a1] font-medium">
                {filteredUsers.length === 0 ? (
                  <tr>
                    <td colSpan={7} className="py-8 text-center text-slate-400">
                      কোনো ব্যবহারকারী পাওয়া যায়নি।
                    </td>
                  </tr>
                ) : (
                  filteredUsers.map((u) => (
                    <tr key={u.id} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors">
                      <td className="py-1.5 px-2 border-r border-slate-200">
                        <div className="font-bold text-slate-900">{u.name}</div>
                        <div className="text-[10px] text-slate-400 font-mono">
                          তৈরি: {formatBengaliDateTime(u.createdAt)}
                        </div>
                      </td>

                      <td className="py-1.5 px-2 border-r border-slate-200 font-mono font-bold text-slate-700">
                        {u.isCredentialHidden || u.loginId === '••••••••' ? (
                          <span className="inline-flex items-center gap-1 px-2 py-0.5 vms-info-chip text-[11px] font-sans font-bold">
                            <Lock className="w-3 h-3 text-[#1d63ff] dark:text-[#2b95ff]" />
                            <span>গোপন (সুরক্ষিত)</span>
                          </span>
                        ) : (
                          <div>
                            <div>{u.loginId}</div>
                            {u.email && (
                              <div className="text-[10px] font-normal text-[#1d4ed8] truncate max-w-[170px]">
                                {u.email}
                              </div>
                            )}
                          </div>
                        )}
                      </td>

                      <td className="py-1.5 px-2 border-r border-slate-200">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[10px] font-bold border ${
                            u.role === 'manager_1' || u.role === 'master_admin' || u.role === 'company_admin'
                              ? 'bg-slate-800 text-white border-slate-700'
                              : u.role === 'advisor' || u.role === 'supervisor'
                              ? 'bg-emerald-50 text-[#15803d] border-emerald-300'
                              : u.role === 'driver'
                              ? 'bg-amber-50 text-amber-800 border-amber-300'
                              : 'bg-slate-100 text-slate-800 border-[#b6c5d8]'
                          }`}
                        >
                          {u.role === 'manager_1' || u.role === 'master_admin' || u.role === 'company_admin'
                            ? 'সিস্টেম এডমিনিস্ট্রেটর'
                            : u.role === 'md_1' || u.role === 'manager_2' || u.role === 'moderator'
                            ? 'ব্যবস্থাপনা পরিচালক-১'
                            : u.role === 'md_2'
                            ? 'ব্যবস্থাপনা পরিচালক-২'
                            : u.role === 'md_3'
                            ? 'ব্যবস্থাপনা পরিচালক-৩'
                            : u.role === 'manager_3'
                            ? 'ম্যানেজার'
                            : u.role === 'advisor'
                            ? 'পরিচালক (এ্যাডভাইজার)'
                            : u.role === 'coordinator' || u.role === 'down_counter_head'
                            ? 'সমন্বয়ক'
                            : u.role === 'supervisor'
                            ? 'সুপারভাইজার'
                            : u.role === 'driver'
                            ? 'ড্রাইভার'
                            : u.role === 'fuel_manager'
                            ? 'ফুয়েল ম্যানেজার'
                            : u.role === 'checker'
                            ? 'চেকার'
                            : 'কাউন্টার অপারেটর'}
                        </span>
                      </td>

                      <td className="py-1.5 px-2 border-r border-slate-200">
                        <div className="space-y-0.5">
                          {u.counterName ? (
                            <div className="flex items-center gap-1.5 font-bold text-slate-800">
                              <span
                                className="w-2.5 h-2.5 rounded-full shadow-2xs"
                                style={{ backgroundColor: u.counterColor || '#2563EB' }}
                              />
                              <span>{u.counterName}</span>
                              <span className="text-[10px] text-slate-400">({u.counterCode})</span>
                            </div>
                          ) : (
                            <span className="text-slate-600 font-semibold text-[11px]">
                              {u.role === 'manager_1' || u.role === 'master_admin' || u.role === 'company_admin'
                                ? 'সিস্টেম এডমিনিস্ট্রেটর (পূর্ণ ক্ষমতা)'
                                : u.role === 'md_1' ||
                                  u.role === 'md_2' ||
                                  u.role === 'md_3' ||
                                  u.role === 'manager_2' ||
                                  u.role === 'moderator'
                                ? 'ব্যবস্থাপনা পরিচালক'
                                : u.role === 'manager_3'
                                ? 'কোম্পানি ম্যানেজার'
                                : u.role === 'advisor'
                                ? 'ভিউ, রোড বুকিং ও পিডিএফ'
                                : u.role === 'coordinator' || u.role === 'down_counter_head'
                                ? 'ট্রিপ ও ফিরতি ট্রিপ সমন্বয়'
                                : u.role === 'supervisor'
                                ? 'রোড বুকিং ও ট্রিপ চার্ট'
                                : u.role === 'driver'
                                ? 'ড্যাশবোর্ড (ট্রিপ চার্ট ও নোটিশ)'
                                : u.role === 'fuel_manager'
                                ? 'জ্বালানি বিভাগ'
                                : u.role === 'checker'
                                ? 'ট্রিপ চেকিং ও রোড বুকিং'
                                : 'কোম্পানি স্কোপ'}
                            </span>
                          )}
                          {isSystemDeveloper && !activeCompanyId && u.companyName && (
                            <div className="inline-flex items-center gap-1 text-[10px] font-bold text-[#1d4ed8]">
                              <Building2 className="w-3 h-3 shrink-0" />
                              <span>{u.companyName}</span>
                            </div>
                          )}
                        </div>
                      </td>

                      <td className="py-1.5 px-2 border-r border-slate-200 font-mono text-slate-600">
                        {u.phone || 'ফোন নেই'}
                      </td>

                      <td className="py-1.5 px-2 border-r border-slate-200 text-center">
                        <span
                          className={`px-2 py-0.5 vms-info-chip text-[10px] font-bold ${
                            u.status === 'active'
                              ? 'dark:!border-[#00ff7f]/45'
                              : ''
                          }`}
                        >
                          {u.status === 'active' ? 'সক্রিয়' : 'নিষ্ক্রিয়'}
                        </span>
                      </td>

                      {isManager1Only && (
                        <td className="py-1.5 px-1.5 text-center w-[76px]">
                          <div className="flex flex-col gap-1 items-stretch">
                            <button
                              type="button"
                              onClick={() => openEditUserModal(u)}
                              className="w-full px-1.5 py-0.5 text-[#1d4ed8] bg-[#eff6ff] hover:bg-[#dbeafe] border border-[#bfdbfe] rounded text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                              title="সম্পাদনা ও পিন পরিবর্তন"
                            >
                              <Edit className="w-2.5 h-2.5" />
                              <span>এডিট</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteUser(u)}
                              className="w-full px-1.5 py-0.5 text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                              title="মুছে ফেলুন"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                              <span>ডিলিট</span>
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </div>
      )}

      {/* TAB 2: SUPERVISORS DIRECTORY (NAME & WHATSAPP MOBILE) */}
      {activeTab === 'supervisors' && (
        <div className="space-y-4">
          {canManageStaffDirectory && (
            <form
              onSubmit={handleQuickAddSupervisors}
              className="bg-[#eff6ff] border border-[#bfdbfe] rounded-2xl p-4 space-y-2.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <label className="text-xs font-bold text-[#1e3a8a] flex items-center gap-1.5">
                  <Briefcase className="w-4 h-4 text-[#1d4ed8]" />
                  <span>সুপারভাইজার ও WhatsApp মোবাইল নম্বর যুক্ত করুন (কমা দিয়ে একাধিক নাম দেয়া যাবে)</span>
                </label>
                {quickSupNames.trim() && (
                  <span className="text-[11px] font-bold vms-info-chip px-2.5 py-0.5">
                    {toBengaliDigits(parseCommaNames(quickSupNames).length)} টি নাম পাওয়া গেছে
                  </span>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={quickSupNames}
                  onChange={(e) => setQuickSupNames(e.target.value)}
                  placeholder="নাম (যেমন: মোঃ কানন অথবা কানন, সবুজ, সিরাজ)"
                  className="flex-1 px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 placeholder-slate-400 focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                />
                {parseCommaNames(quickSupNames).length <= 1 && (
                  <input
                    type="tel"
                    value={quickSupPhone}
                    onChange={(e) => setQuickSupPhone(e.target.value)}
                    placeholder="WhatsApp মোবাইল (যেমন: 017xxxxxxxx)"
                    className="sm:w-52 px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 placeholder-slate-400 focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                  />
                )}
                <button
                  type="submit"
                  disabled={supSubmitting || parseCommaNames(quickSupNames).length === 0}
                  className="px-5 py-2.5 vms-seatplan-btn text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4" />
                  <span>{supSubmitting ? 'যুক্ত হচ্ছে...' : 'যুক্ত করুন'}</span>
                </button>
              </div>
            </form>
          )}

          <div className="vms-seatplan-route-card rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse border border-[#b6c5d8] dark:border-[#4163a1] text-xs">
                <thead>
                  <tr className="font-bold text-[11px]">
                    <th className="py-1.5 px-2 border-r border-[#b6c5d8] dark:border-[#4163a1] text-center w-12">ক্রম</th>
                    <th className="py-1.5 px-2.5 border-r border-[#b6c5d8] dark:border-[#4163a1]">সুপারভাইজারের নাম</th>
                    <th className="py-1.5 px-2 border-r border-[#b6c5d8] dark:border-[#4163a1]">মোবাইল (WhatsApp)</th>
                    <th className="py-1.5 px-2 border-r border-[#b6c5d8] dark:border-[#4163a1] text-center w-32">
                      মোট পূর্ণাঙ্গ ট্রিপ
                    </th>
                    {canManageStaffDirectory && <th className="py-1.5 px-2 text-center w-[76px]">একশন</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-medium">
                  {filteredSupervisors.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400 border border-slate-200">
                        কোনো সুপারভাইজার পাওয়া যায়নি। নাম ও মোবাইল লিখে যুক্ত করুন।
                      </td>
                    </tr>
                  ) : (
                    filteredSupervisors.map((s, idx) => {
                      const waPhone = normalizeWhatsAppPhone(s.phone || '');
                      return (
                        <tr key={s.id} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors">
                          <td className="py-1.5 px-2 border-r border-slate-200 text-center font-bold text-slate-700 tabular-nums">
                            #{toBengaliDigits(idx + 1)}
                          </td>
                          <td className="py-1.5 px-2.5 border-r border-slate-200">
                            <div className="font-bold text-slate-900">{s.name}</div>
                          </td>
                          <td className="py-1.5 px-2 border-r border-slate-200 font-mono">
                            {s.phone ? (
                              <div className="flex flex-col items-start gap-0.5">
                                <a href={`tel:${s.phone}`} className="text-slate-800 font-bold hover:text-[#1d4ed8] inline-flex items-center gap-1">
                                  <Phone className="w-3 h-3 text-slate-400" />
                                  <span>{s.phone}</span>
                                </a>
                                {waPhone && (
                                  <a
                                    href={buildWhatsAppUrl(
                                      s.phone,
                                      `আসসালামু আলাইকুম ${s.name}, ${currentUser?.company?.name || 'অফিস'} থেকে আপনার সাথে যোগাযোগ করছি।`
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-sans font-bold"
                                    title="WhatsApp-এ মেসেজ দিন"
                                  >
                                    <MessageCircle className="w-2.5 h-2.5" />
                                    <span>WhatsApp</span>
                                  </a>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400 italic text-[11px] font-sans">নম্বর নেই</span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 border-r border-slate-200 text-center font-bold">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 vms-info-chip text-[11px] font-black tabular-nums">
                              {toBengaliDigits(s.totalTrips || 0)} টি ট্রিপ
                            </span>
                          </td>
                          {canManageStaffDirectory && (
                            <td className="py-1.5 px-1.5 text-center w-[76px]">
                              <div className="flex flex-col gap-1 items-stretch">
                                <button
                                  type="button"
                                  onClick={() => openEditSupModal(s)}
                                  className="w-full px-1.5 py-0.5 text-[#1d4ed8] bg-[#eff6ff] hover:bg-[#dbeafe] border border-[#bfdbfe] rounded text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                                  title="নাম ও WhatsApp নম্বর সম্পাদনা"
                                >
                                  <Edit className="w-2.5 h-2.5" />
                                  <span>এডিট</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteSupervisor(s)}
                                  className="w-full px-1.5 py-0.5 text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                                  title="মুছে ফেলুন"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                  <span>ডিলিট</span>
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* TAB 3: DRIVERS DIRECTORY (NAME & WHATSAPP MOBILE) */}
      {activeTab === 'drivers' && (
        <div className="space-y-4">
          {canManageStaffDirectory && (
            <form
              onSubmit={handleQuickAddDrivers}
              className="bg-[#eff6ff] border border-[#bfdbfe] rounded-2xl p-4 space-y-2.5"
            >
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-1">
                <label className="text-xs font-bold text-[#1e3a8a] flex items-center gap-1.5">
                  <Truck className="w-4 h-4 text-[#1d4ed8]" />
                  <span>ড্রাইভারের নাম ও WhatsApp মোবাইল নম্বর যুক্ত করুন (কমা দিয়ে একাধিক নাম দেয়া যাবে)</span>
                </label>
                {quickDriverNames.trim() && (
                  <span className="text-[11px] font-bold vms-info-chip px-2.5 py-0.5">
                    {toBengaliDigits(parseCommaNames(quickDriverNames).length)} টি নাম পাওয়া গেছে
                  </span>
                )}
              </div>
              <div className="flex flex-col sm:flex-row gap-2">
                <input
                  type="text"
                  value={quickDriverNames}
                  onChange={(e) => setQuickDriverNames(e.target.value)}
                  placeholder="নাম (যেমন: জামাল অথবা জামাল, আনু, ফটিক, কুদ্দুস)"
                  className="flex-1 px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-bold text-slate-900 placeholder-slate-400 focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                />
                {parseCommaNames(quickDriverNames).length <= 1 && (
                  <input
                    type="tel"
                    value={quickDriverPhone}
                    onChange={(e) => setQuickDriverPhone(e.target.value)}
                    placeholder="WhatsApp মোবাইল (যেমন: 017xxxxxxxx)"
                    className="sm:w-52 px-3.5 py-2.5 bg-white border border-slate-200 rounded-xl text-xs font-mono font-bold text-slate-900 placeholder-slate-400 focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                  />
                )}
                <button
                  type="submit"
                  disabled={driverSubmitting || parseCommaNames(quickDriverNames).length === 0}
                  className="px-5 py-2.5 vms-seatplan-btn text-xs font-bold rounded-xl transition-all flex items-center justify-center gap-1.5 disabled:opacity-50 cursor-pointer shrink-0"
                >
                  <Plus className="w-4 h-4 text-emerald-700 dark:text-[#22ff66]" />
                  <span>{driverSubmitting ? 'যুক্ত হচ্ছে...' : 'যুক্ত করুন'}</span>
                </button>
              </div>
            </form>
          )}

          <div className="vms-seatplan-route-card rounded-xl overflow-hidden">
            <div className="overflow-x-auto">
              <table className="w-full text-left border-collapse text-xs">
                <thead>
                  <tr>
                    <th className="py-1.5 px-2 text-center w-12">ক্রম</th>
                    <th className="py-1.5 px-2.5">ড্রাইভারের নাম</th>
                    <th className="py-1.5 px-2">মোবাইল (WhatsApp)</th>
                    <th className="py-1.5 px-2 text-center w-32">
                      মোট পূর্ণাঙ্গ ট্রিপ
                    </th>
                    {canManageStaffDirectory && <th className="py-1.5 px-2 text-center w-[76px]">একশন</th>}
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-200 font-medium">
                  {filteredDrivers.length === 0 ? (
                    <tr>
                      <td colSpan={5} className="py-8 text-center text-slate-400 border border-slate-200">
                        কোনো ড্রাইভার পাওয়া যায়নি। নাম ও মোবাইল লিখে যুক্ত করুন।
                      </td>
                    </tr>
                  ) : (
                    filteredDrivers.map((d, idx) => {
                      const waPhone = normalizeWhatsAppPhone(d.phone || '');
                      return (
                        <tr key={d.id} className="odd:bg-white even:bg-[#f1f5f9] hover:bg-[#eff6ff] transition-colors">
                          <td className="py-1.5 px-2 border-r border-slate-200 text-center font-bold text-slate-700 tabular-nums">
                            #{toBengaliDigits(idx + 1)}
                          </td>
                          <td className="py-1.5 px-2.5 border-r border-slate-200">
                            <div className="font-bold text-slate-900">{d.name}</div>
                          </td>
                          <td className="py-1.5 px-2 border-r border-slate-200 font-mono">
                            {d.phone ? (
                              <div className="flex flex-col items-start gap-0.5">
                                <a href={`tel:${d.phone}`} className="text-slate-800 font-bold hover:text-[#1d4ed8] inline-flex items-center gap-1">
                                  <Phone className="w-3 h-3 text-slate-400" />
                                  <span>{d.phone}</span>
                                </a>
                                {waPhone && (
                                  <a
                                    href={buildWhatsAppUrl(
                                      d.phone,
                                      `আসসালামু আলাইকুম ${d.name}, ${currentUser?.company?.name || 'অফিস'} থেকে আপনার সাথে যোগাযোগ করছি।`
                                    )}
                                    target="_blank"
                                    rel="noopener noreferrer"
                                    className="inline-flex items-center gap-1 px-1.5 py-0.5 bg-emerald-600 hover:bg-emerald-700 text-white rounded text-[10px] font-sans font-bold"
                                    title="WhatsApp-এ মেসেজ দিন"
                                  >
                                    <MessageCircle className="w-2.5 h-2.5" />
                                    <span>WhatsApp</span>
                                  </a>
                                )}
                              </div>
                            ) : (
                              <span className="text-slate-400 italic text-[11px] font-sans">নম্বর নেই</span>
                            )}
                          </td>
                          <td className="py-1.5 px-2 border-r border-slate-200 text-center font-bold">
                            <span className="inline-flex items-center gap-1 px-2 py-0.5 vms-info-chip text-[11px] font-black tabular-nums">
                              {toBengaliDigits(d.totalTrips || 0)} টি ট্রিপ
                            </span>
                          </td>
                          {canManageStaffDirectory && (
                            <td className="py-1.5 px-1.5 text-center w-[76px]">
                              <div className="flex flex-col gap-1 items-stretch">
                                <button
                                  type="button"
                                  onClick={() => openEditDriverModal(d)}
                                  className="w-full px-1.5 py-0.5 text-[#1d4ed8] bg-[#eff6ff] hover:bg-[#dbeafe] border border-[#bfdbfe] rounded text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                                  title="নাম ও WhatsApp নম্বর সম্পাদনা"
                                >
                                  <Edit className="w-2.5 h-2.5" />
                                  <span>এডিট</span>
                                </button>
                                <button
                                  type="button"
                                  onClick={() => handleDeleteDriver(d)}
                                  className="w-full px-1.5 py-0.5 text-rose-600 bg-rose-50 hover:bg-rose-100 border border-rose-200 rounded text-[10px] font-bold transition-colors cursor-pointer inline-flex items-center justify-center gap-1"
                                  title="মুছে ফেলুন"
                                >
                                  <Trash2 className="w-2.5 h-2.5" />
                                  <span>ডিলিট</span>
                                </button>
                              </div>
                            </td>
                          )}
                        </tr>
                      );
                    })
                  )}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}

      {/* Add / Edit User Modal */}
      {isUserModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl border border-[#b6c5d8] flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 vms-seatplan-route-header">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {editingUser ? 'ইউজার ও পিন সম্পাদনা' : 'নতুন ইউজার তৈরি করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setIsUserModalOpen(false)}
                className="p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/15 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveUser} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900">
                {errorMsg && (
                  <div className="p-3 bg-red-50 text-red-700 text-xs font-semibold rounded-xl border border-red-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                {!editingUser && (
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      লগইন আইডি (ইউনিক) *
                    </label>
                    <input
                      type="text"
                      value={loginId ?? ''}
                      onChange={(e) => setLoginId(e.target.value.toLowerCase().replace(/\s+/g, ''))}
                      placeholder="e.g. counter01, mod02"
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                      required
                    />
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    ব্যবহারকারীর পূর্ণ নাম *
                  </label>
                  <input
                    type="text"
                    value={name ?? ''}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g. মোঃ করিম হোসেন"
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-semibold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                    required
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">ভূমিকা (Role) *</label>
                  <select
                    value={role ?? 'booking_point'}
                    onChange={(e) => setRole(e.target.value as any)}
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold focus:bg-white outline-none"
                  >
                    <option value="booking_point">কাউন্টার বুকিং পয়েন্ট (Booking Operator)</option>
                    <option value="supervisor">সুপারভাইজার (রোড বুকিং অ্যাক্সেস)</option>
                    <option value="driver">ড্রাইভার (শুধুমাত্র ড্যাশবোর্ড ও ট্রিপ চার্ট)</option>
                    <option value="coordinator">সমন্বয়ক (ট্রিপ তৈরি ও ফিরতি ট্রিপ)</option>
                    <option value="advisor">পরিচালক / এ্যাডভাইজার (ভিউ, রোড বুকিং, প্রিন্ট ও পিডিএফ)</option>
                    <option value="fuel_manager">ফুয়েল ম্যানেজার (Fuel Manager)</option>
                    <option value="checker">চেকার (Checker ও রোড বুকিং)</option>
                    <option value="manager_3">ম্যানেজার</option>
                    <option value="md_1">ব্যবস্থাপনা পরিচালক-১</option>
                    <option value="md_2">ব্যবস্থাপনা পরিচালক-২</option>
                    <option value="md_3">ব্যবস্থাপনা পরিচালক-৩</option>
                    <option value="manager_1">সিস্টেম এডমিনিস্ট্রেটর (পূর্ণ ক্ষমতা)</option>
                  </select>
                </div>

                {role === 'booking_point' && (
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      নির্ধারিত কাউন্টার নির্বাচন *
                    </label>
                    <select
                      value={counterId ?? ''}
                      onChange={(e) => setCounterId(e.target.value)}
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold focus:bg-white outline-none"
                      required
                    >
                      <option value="">-- কাউন্টার সিলেক্ট করুন --</option>
                      {counters.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name} ({c.code}) — {c.counterType === 'master_booking' ? 'মাষ্টার কাউন্টার' : 'রোড কাউন্টার'}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1 flex items-center gap-1">
                    <Mail className="w-3.5 h-3.5 text-[#1d4ed8]" />
                    <span>ইমেইল (ঐচ্ছিক)</span>
                  </label>
                  <input
                    type="email"
                    value={email ?? ''}
                    onChange={(e) => {
                      setEmail(e.target.value);
                      setEmailTouched(true);
                    }}
                    placeholder={editingUser?.isCredentialHidden ? 'পরিবর্তন করতে চাইলে নতুন ইমেইল দিন' : 'যেমন: user@company.com'}
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                  />
                </div>

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">মোবাইল ফোন নম্বর</label>
                  <input
                    type="tel"
                    value={phone ?? ''}
                    onChange={(e) => setPhone(e.target.value)}
                    placeholder="017xxxxxxxx"
                    className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono focus:bg-white outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      {editingUser ? 'নতুন পাসওয়ার্ড (ঐচ্ছিক)' : 'পাসওয়ার্ড (ইচ্ছেমতো, ৪+ অক্ষর)'}
                    </label>
                    <input
                      type="password"
                      value={password ?? ''}
                      onChange={(e) => setPassword(e.target.value)}
                      placeholder={editingUser ? 'বদল না করলে খালি' : 'যেমন: Pass@123'}
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                    />
                  </div>

                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      {editingUser ? 'নতুন পিন (ঐচ্ছিক)' : 'ঐচ্ছিক পিন (৪-৬ ডিজিট)'}
                    </label>
                    <input
                      type="password"
                      value={pin ?? ''}
                      onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 6))}
                      placeholder={editingUser ? 'অপরিবর্তিত রাখতে খালি' : 'ঐচ্ছিক (৪-৬ ডিজিট)'}
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono tracking-widest text-center font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                    />
                  </div>
                </div>

                {editingUser && (
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">স্ট্যাটাস</label>
                    <select
                      value={status ?? 'active'}
                      onChange={(e) => setStatus(e.target.value as any)}
                      className="w-full px-3 py-2 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold focus:bg-white outline-none"
                    >
                      <option value="active">সক্রিয় (Active)</option>
                      <option value="inactive">নিষ্ক্রিয় (Inactive)</option>
                    </select>
                  </div>
                )}
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#eff6ff] border-t border-[#bfdbfe] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setIsUserModalOpen(false)}
                  className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#f8fafc] border border-slate-200 text-[#1e3a8a] rounded-xl text-xs font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  className="flex-1 sm:flex-none px-5 py-2.5 min-h-[44px] vms-seatplan-btn rounded-xl text-xs font-bold transition-all cursor-pointer"
                >
                  {editingUser ? 'তথ্য আপডেট করুন' : 'নতুন ব্যবহারকারী তৈরি করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Supervisor Modal (NAME ONLY, comma-separated bulk supported) */}
      {isSupModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl border border-[#b6c5d8] flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 vms-seatplan-route-header">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {editingSup ? 'সুপারভাইজারের নাম সম্পাদনা' : 'নতুন সুপারভাইজার যোগ করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setIsSupModalOpen(false)}
                className="p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/15 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveSupervisor} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900">
                {errorMsg && (
                  <div className="p-3 bg-red-50 text-red-700 text-xs font-semibold rounded-xl border border-red-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    {editingSup ? 'সুপারভাইজারের নাম *' : 'সুপারভাইজারের নাম (কমা দিয়ে একাধিক নাম লিখুন) *'}
                  </label>
                  {editingSup ? (
                    <input
                      type="text"
                      value={supName ?? ''}
                      onChange={(e) => setSupName(e.target.value)}
                      placeholder="যেমন: মোঃ কানন"
                      className="w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                      required
                    />
                  ) : (
                    <textarea
                      rows={3}
                      value={supName ?? ''}
                      onChange={(e) => setSupName(e.target.value)}
                      placeholder="যেমন: মোঃ কানন, সবুজ, সিরাজ, রফিক"
                      className="w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none resize-none"
                      required
                    />
                  )}
                </div>

                {(editingSup || parseCommaNames(supName).length <= 1) && (
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      মোবাইল / WhatsApp নম্বর (ঐচ্ছিক)
                    </label>
                    <input
                      type="tel"
                      value={supPhone ?? ''}
                      onChange={(e) => setSupPhone(e.target.value)}
                      placeholder="017xxxxxxxx"
                      className="w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                    />
                  </div>
                )}

                {!editingSup && parseCommaNames(supName).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 p-2.5 bg-[#eff6ff] border border-[#bfdbfe] rounded-xl">
                    <span className="text-[11px] font-bold text-[#1e3a8a] w-full">
                      মোট {toBengaliDigits(parseCommaNames(supName).length)} জন যুক্ত হবে:
                    </span>
                    {parseCommaNames(supName).map((n, i) => (
                      <span
                        key={`${n}-${i}`}
                        className="px-2 py-0.5 bg-white text-[#1d4ed8] border border-[#bfdbfe] rounded-md text-[11px] font-bold"
                      >
                        {n}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#eff6ff] border-t border-[#bfdbfe] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setIsSupModalOpen(false)}
                  className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#f8fafc] border border-slate-200 text-[#1e3a8a] rounded-xl text-xs font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={supSubmitting}
                  className="flex-1 sm:flex-none px-5 py-2.5 min-h-[44px] vms-seatplan-btn rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                >
                  {supSubmitting
                    ? 'সংরক্ষণ হচ্ছে...'
                    : editingSup
                    ? 'নাম আপডেট করুন'
                    : 'তালিকায় যুক্ত করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Add / Edit Driver Modal (NAME ONLY, comma-separated bulk supported) */}
      {isDriverModalOpen && (
        <div className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4">
          <div className="bg-white rounded-t-2xl sm:rounded-2xl max-w-md w-full shadow-2xl border border-[#b6c5d8] flex flex-col max-h-[92dvh] sm:max-h-[88dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 vms-seatplan-route-header flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-bold text-slate-900 dark:text-white">
                {editingDriver ? 'ড্রাইভারের নাম সম্পাদনা' : 'নতুন ড্রাইভার যোগ করুন'}
              </h3>
              <button
                type="button"
                onClick={() => setIsDriverModalOpen(false)}
                className="p-1.5 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/15 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveDriver} className="flex-1 flex flex-col min-h-0 overflow-hidden">
              <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-3.5 text-slate-900">
                {errorMsg && (
                  <div className="p-3 bg-red-50 text-red-700 text-xs font-semibold rounded-xl border border-red-200 flex items-center gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 text-red-600" />
                    <span>{errorMsg}</span>
                  </div>
                )}

                <div>
                  <label className="block text-xs font-bold text-slate-800 mb-1">
                    {editingDriver ? 'ড্রাইভারের নাম *' : 'ড্রাইভারের নাম (কমা দিয়ে একাধিক নাম লিখুন) *'}
                  </label>
                  {editingDriver ? (
                    <input
                      type="text"
                      value={driverName ?? ''}
                      onChange={(e) => setDriverName(e.target.value)}
                      placeholder="যেমন: জামাল"
                      className="w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                      required
                    />
                  ) : (
                    <textarea
                      rows={3}
                      value={driverName ?? ''}
                      onChange={(e) => setDriverName(e.target.value)}
                      placeholder="যেমন: জামাল, আনু, ফটিক, কুদ্দুস"
                      className="w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none resize-none"
                      required
                    />
                  )}
                </div>

                {(editingDriver || parseCommaNames(driverName).length <= 1) && (
                  <div>
                    <label className="block text-xs font-bold text-slate-800 mb-1">
                      মোবাইল / WhatsApp নম্বর (ঐচ্ছিক)
                    </label>
                    <input
                      type="tel"
                      value={driverPhone ?? ''}
                      onChange={(e) => setDriverPhone(e.target.value)}
                      placeholder="017xxxxxxxx"
                      className="w-full px-3.5 py-2.5 bg-[#f8fafc] border border-slate-200 rounded-xl text-xs text-slate-900 font-mono font-bold focus:bg-white focus:ring-2 focus:ring-[#1d4ed8] outline-none"
                    />
                  </div>
                )}

                {!editingDriver && parseCommaNames(driverName).length > 0 && (
                  <div className="flex flex-wrap gap-1.5 p-2.5 bg-[#eff6ff] border border-[#bfdbfe] rounded-xl">
                    <span className="text-[11px] font-bold text-[#1e3a8a] w-full">
                      মোট {toBengaliDigits(parseCommaNames(driverName).length)} জন যুক্ত হবে:
                    </span>
                    {parseCommaNames(driverName).map((n, i) => (
                      <span
                        key={`${n}-${i}`}
                        className="px-2 py-0.5 bg-white text-[#1d4ed8] border border-[#bfdbfe] rounded-md text-[11px] font-bold"
                      >
                        {n}
                      </span>
                    ))}
                  </div>
                )}
              </div>

              <div className="shrink-0 px-4 py-3 bg-[#eff6ff] border-t border-[#bfdbfe] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
                <button
                  type="button"
                  onClick={() => setIsDriverModalOpen(false)}
                  className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#f8fafc] border border-slate-200 text-[#1e3a8a] rounded-xl text-xs font-bold cursor-pointer"
                >
                  বাতিল
                </button>
                <button
                  type="submit"
                  disabled={driverSubmitting}
                  className="flex-1 sm:flex-none px-5 py-2.5 min-h-[44px] vms-seatplan-btn rounded-xl text-xs font-bold transition-all cursor-pointer disabled:opacity-50"
                >
                  {driverSubmitting
                    ? 'সংরক্ষণ হচ্ছে...'
                    : editingDriver
                    ? 'নাম আপডেট করুন'
                    : 'তালিকায় যুক্ত করুন'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* In-App Delete Confirmation Modal */}
      {deleteConfirmTarget && (
        <div
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
          role="dialog"
          aria-modal="true"
        >
          <div className="bg-white w-full sm:max-w-sm rounded-t-2xl sm:rounded-2xl shadow-2xl border border-[#b6c5d8] flex flex-col max-h-[90dvh] overflow-hidden">
            <div className="shrink-0 px-4 py-3 vms-seatplan-route-header flex items-center justify-between">
              <div className="flex items-center gap-2">
                <AlertTriangle className="w-4 h-4 shrink-0 text-rose-600 dark:text-[#ff4d6d]" />
                <h3 className="font-bold text-sm text-slate-900 dark:text-white">মুছে ফেলার নিশ্চিতকরণ</h3>
              </div>
              <button
                type="button"
                onClick={() => !deletingTarget && setDeleteConfirmTarget(null)}
                disabled={deletingTarget}
                className="p-1 text-slate-700 dark:text-slate-200 hover:bg-slate-200/70 dark:hover:bg-white/15 rounded-lg cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <div className="flex-1 overflow-y-auto overscroll-contain p-4">
              <p className="text-xs text-slate-800 leading-relaxed">
                আপনি কি নিশ্চিতভাবে{' '}
                <strong className="text-slate-900">"{deleteConfirmTarget.name}"</strong>{' '}
                {deleteConfirmTarget.type === 'user'
                  ? 'ব্যবহারকারীকে'
                  : deleteConfirmTarget.type === 'supervisor'
                  ? 'সুপারভাইজারকে'
                  : 'ড্রাইভারকে'}{' '}
                তালিকা থেকে স্থায়ীভাবে মুছে ফেলতে চান?
              </p>
            </div>
            <div className="shrink-0 px-4 py-3 bg-[#eff6ff] border-t border-[#bfdbfe] flex items-center justify-end gap-2 pb-[max(0.75rem,env(safe-area-inset-bottom))]">
              <button
                type="button"
                onClick={() => setDeleteConfirmTarget(null)}
                disabled={deletingTarget}
                className="px-4 py-2.5 min-h-[44px] bg-white hover:bg-[#f8fafc] border border-slate-200 text-[#1e3a8a] rounded-xl text-xs font-bold cursor-pointer disabled:opacity-50"
              >
                বাতিল
              </button>
              <button
                type="button"
                onClick={confirmDeleteTargetAction}
                disabled={deletingTarget}
                className="px-4 py-2.5 min-h-[44px] bg-red-600 hover:bg-red-700 text-white rounded-xl text-xs font-bold flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>{deletingTarget ? 'মুছে ফেলা হচ্ছে...' : 'মুছে ফেলুন'}</span>
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
