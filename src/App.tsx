import React, { useState, useEffect, useMemo, useRef } from 'react';
import {
  Book,
  Member,
  Loan,
  LibrarySettings,
} from './types/library';
import {
  loadLibraryData,
  saveLibraryData,
  calculateLibraryStats,
} from './utils/storage';
import { loadCloudLibraryData, saveCloudLibraryData, LIBRARY_OWNER_EMAIL, supabase } from './utils/supabaseStorage';
import { LibrarySignIn } from './components/auth/LibrarySignIn';
import { PasswordSetup } from './components/auth/PasswordSetup';

// Layout Components
import { Navbar } from './components/layout/Navbar';
import { MobileNav } from './components/layout/MobileNav';

// Views
import { DashboardView } from './components/dashboard/DashboardView';
import { BookCatalogView } from './components/books/BookCatalogView';
import { LoansView } from './components/loans/LoansView';
import { MembersView } from './components/members/MembersView';
import { LabelMakerView } from './components/labels/LabelMakerView';

// Modals
import { BookFormModal } from './components/books/BookFormModal';
import { BookDetailModal } from './components/books/BookDetailModal';
import { NewLoanModal } from './components/loans/NewLoanModal';
import { ReturnModal } from './components/loans/ReturnModal';
import { MemberFormModal } from './components/members/MemberFormModal';
import { MemberDetailModal } from './components/members/MemberDetailModal';
import { SettingsModal } from './components/settings/SettingsModal';
import { UserGuideModal } from './components/guide/UserGuideModal';
import { NotificationsModal } from './components/notifications/NotificationsModal';

import { CheckCircle2, AlertCircle, Info, LogOut } from 'lucide-react';

export default function App() {
  // The local cache keeps the library usable offline; Supabase is the shared source of truth.
  const [data, setData] = useState(() => loadLibraryData());
  const [authReady, setAuthReady] = useState(false);
  const [isAuthorized, setIsAuthorized] = useState(false);
  const [cloudHydrated, setCloudHydrated] = useState(false);
  const [syncStatus, setSyncStatus] = useState<'loading' | 'synced' | 'saving' | 'error'>('loading');
  const lastRemoteUpdatedAt = useRef('');
  const lastSerializedSnapshot = useRef(JSON.stringify(data));
  const pendingLocalSave = useRef(false);
  const saveGeneration = useRef(0);
  const { books, members, loans, settings } = data;

  // Active navigation tab: 'dashboard' | 'catalog' | 'loans' | 'members' | 'labels'
  const [activeTab, setActiveTab] = useState<string>('dashboard');
  const [searchQuery, setSearchQuery] = useState<string>('');

  // Toast notifications
  const [toast, setToast] = useState<{ type: 'success' | 'info' | 'error'; message: string } | null>(null);

  const showToast = (message: string, type: 'success' | 'info' | 'error' = 'success') => {
    setToast({ message, type });
    setTimeout(() => setToast(null), 3500);
  };

  // Require a verified Supabase session for the single authorized library account.
  useEffect(() => {
    let active = true;
    const acceptSession = (session: any) => {
      if (!active) return;
      const email = session?.user?.email?.toLowerCase();
      if (session && email !== LIBRARY_OWNER_EMAIL) {
        setIsAuthorized(false);
        window.setTimeout(() => { void supabase.auth.signOut(); }, 0);
      } else setIsAuthorized(email === LIBRARY_OWNER_EMAIL);
      setAuthReady(true);
    };
    supabase.auth.getSession().then(({ data: { session }, error }) => {
      if (error) console.error('No se pudo recuperar la sesión:', error);
      acceptSession(session);
    });
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event, session) => acceptSession(session));
    return () => { active = false; subscription.unsubscribe(); };
  }, []);

  // Load the authorized shared library snapshot; never expose cached data before authentication.
  useEffect(() => {
    if (!isAuthorized) {
      setCloudHydrated(false);
      return;
    }
    let active = true;
    loadCloudLibraryData()
      .then((snapshot) => {
        if (!active) return;
        lastRemoteUpdatedAt.current = snapshot.updatedAt;
        lastSerializedSnapshot.current = JSON.stringify(snapshot.data);
        pendingLocalSave.current = false;
        setData(snapshot.data);
        setSyncStatus('synced');
      })
      .catch((error) => {
        console.error('No se pudo cargar la biblioteca desde Supabase:', error);
        if (active) setSyncStatus('error');
      })
      .finally(() => { if (active) setCloudHydrated(true); });
    return () => { active = false; };
  }, [isAuthorized]);

  // Persist locally immediately, then sync to Supabase 3 seconds after the last edit.
  useEffect(() => {
    if (!isAuthorized || !cloudHydrated) return;
    saveLibraryData(books, members, loans, settings);
    const serialized = JSON.stringify(data);
    if (serialized === lastSerializedSnapshot.current) return;

    lastSerializedSnapshot.current = serialized;
    pendingLocalSave.current = true;
    const generation = ++saveGeneration.current;
    setSyncStatus('saving');
    const timer = window.setTimeout(() => {
      saveCloudLibraryData(data, lastRemoteUpdatedAt.current)
        .then((updatedAt) => {
          if (generation !== saveGeneration.current) return;
          lastRemoteUpdatedAt.current = updatedAt;
          pendingLocalSave.current = false;
          setSyncStatus('synced');
        })
        .catch(async (error) => {
          console.error('No se pudo sincronizar la biblioteca con Supabase:', error);
          if (generation !== saveGeneration.current) return;
          if (String(error?.message || '').toLowerCase().includes('conflicto de sincronización')) {
            try {
              const latest = await loadCloudLibraryData();
              lastRemoteUpdatedAt.current = latest.updatedAt;
              lastSerializedSnapshot.current = JSON.stringify(latest.data);
              pendingLocalSave.current = false;
              setData(latest.data);
              setSyncStatus('synced');
              showToast('La biblioteca se actualizó desde otro dispositivo. Volvé a aplicar tu cambio.', 'info');
              return;
            } catch { /* keep local cache and show error below */ }
          }
          setSyncStatus('error');
        });
    }, 3000);
    return () => window.clearTimeout(timer);
  }, [books, members, loans, settings, data, cloudHydrated, isAuthorized]);

  // Poll the shared snapshot to pick up changes made from another device.
  useEffect(() => {
    if (!isAuthorized || !cloudHydrated) return;
    let active = true;
    const refreshFromCloud = async () => {
      if (pendingLocalSave.current) return;
      try {
        const snapshot = await loadCloudLibraryData();
        if (!active || !snapshot.updatedAt || snapshot.updatedAt === lastRemoteUpdatedAt.current) return;
        lastRemoteUpdatedAt.current = snapshot.updatedAt;
        const serialized = JSON.stringify(snapshot.data);
        if (serialized !== lastSerializedSnapshot.current) {
          lastSerializedSnapshot.current = serialized;
          setData(snapshot.data);
        }
        setSyncStatus('synced');
      } catch (error) {
        console.warn('No se pudo actualizar desde Supabase:', error);
      }
    };
    const timer = window.setInterval(refreshFromCloud, 3000);
    return () => { active = false; window.clearInterval(timer); };
  }, [cloudHydrated, isAuthorized]);

  // Modals state
  const [isSettingsOpen, setIsSettingsOpen] = useState(false);
  const [isGuideOpen, setIsGuideOpen] = useState(false);
  const [isNotificationsOpen, setIsNotificationsOpen] = useState(false);
  const [isPasswordSetupOpen, setIsPasswordSetupOpen] = useState(false);

  // Book modals
  const [isBookFormOpen, setIsBookFormOpen] = useState(false);
  const [editingBook, setEditingBook] = useState<Book | null>(null);
  const [selectedBookDetail, setSelectedBookDetail] = useState<Book | null>(null);

  // Loan modals
  const [isNewLoanOpen, setIsNewLoanOpen] = useState(false);
  const [preselectedLoanBook, setPreselectedLoanBook] = useState<Book | null>(null);
  const [preselectedLoanMember, setPreselectedLoanMember] = useState<Member | null>(null);
  const [selectedReturnLoan, setSelectedReturnLoan] = useState<Loan | null>(null);

  // Member modals
  const [isMemberFormOpen, setIsMemberFormOpen] = useState(false);
  const [editingMember, setEditingMember] = useState<Member | null>(null);
  const [selectedMemberDetail, setSelectedMemberDetail] = useState<Member | null>(null);

  // Label maker preselection
  const [labelPreselectedBookIds, setLabelPreselectedBookIds] = useState<string[]>([]);

  // Derived library statistics
  const stats = useMemo(() => {
    return calculateLibraryStats(books, members, loans);
  }, [books, members, loans]);

  // Active notifications count
  const unreadNotificationsCount = useMemo(() => {
    const today = new Date();
    today.setHours(0, 0, 0, 0);

    let count = 0;
    loans.forEach((l) => {
      if (l.status === 'devuelto') return;
      const due = new Date(l.dueDate);
      due.setHours(0, 0, 0, 0);
      const diffDays = Math.ceil((due.getTime() - today.getTime()) / (1000 * 60 * 60 * 24));
      if (diffDays < 0 || (diffDays >= 0 && diffDays <= 3)) {
        count += 1;
      }
    });
    return count;
  }, [loans]);

  // Highest book and member numbers for sequential autogeneration
  const highestBookNumber = useMemo(() => {
    let max = 0;
    books.forEach((b) => {
      const num = parseInt(b.bookNumber?.replace(/\D/g, '') || '0', 10);
      if (num > max) max = num;
    });
    return max;
  }, [books]);

  const highestMemberNumber = useMemo(() => {
    let max = 0;
    members.forEach((m) => {
      const num = parseInt(m.memberNumber?.replace(/\D/g, '') || '0', 10);
      if (num > max) max = num;
    });
    return max;
  }, [members]);

  // --- BOOK ACTIONS ---
  const handleSaveBook = (savedBook: Book) => {
    setData((prev) => {
      const exists = prev.books.some((b) => b.id === savedBook.id);
      const updatedBooks = exists
        ? prev.books.map((b) => (b.id === savedBook.id ? savedBook : b))
        : [savedBook, ...prev.books];
      return { ...prev, books: updatedBooks };
    });
    showToast(editingBook ? `Libro "${savedBook.title}" actualizado` : `Libro "${savedBook.title}" registrado con éxito`);
    setEditingBook(null);
  };

  const handleDeleteBook = (bookId: string) => {
    setData((prev) => ({
      ...prev,
      books: prev.books.filter((b) => b.id !== bookId),
    }));
    showToast('Libro eliminado del catálogo', 'info');
  };

  // --- MEMBER ACTIONS ---
  const handleSaveMember = (savedMember: Member) => {
    setData((prev) => {
      const exists = prev.members.some((m) => m.id === savedMember.id);
      const updatedMembers = exists
        ? prev.members.map((m) => (m.id === savedMember.id ? savedMember : m))
        : [savedMember, ...prev.members];
      return { ...prev, members: updatedMembers };
    });
    showToast(editingMember ? `Lector "${savedMember.name}" actualizado` : `Lector "${savedMember.name}" registrado`);
    setEditingMember(null);
  };

  const handleDeleteMember = (memberId: string) => {
    setData((prev) => ({
      ...prev,
      members: prev.members.filter((m) => m.id !== memberId),
    }));
    showToast('Lector eliminado del registro', 'info');
  };

  // --- LOAN ACTIONS ---
  const handleRegisterLoan = (newLoan: Loan) => {
    setData((prev) => {
      // 1. Add new loan
      const updatedLoans = [newLoan, ...prev.loans];

      // 2. Decrement available copies on Book
      const updatedBooks = prev.books.map((b) => {
        if (b.id === newLoan.bookId) {
          const newAvail = Math.max(0, b.availableCopies - 1);
          return {
            ...b,
            availableCopies: newAvail,
            status: (newAvail === 0 ? 'agotado' : 'disponible') as any,
          };
        }
        return b;
      });

      // 3. Increment member loans count
      const updatedMembers = prev.members.map((m) => {
        if (m.id === newLoan.memberId) {
          return { ...m, currentLoansCount: m.currentLoansCount + 1 };
        }
        return m;
      });

      return {
        ...prev,
        loans: updatedLoans,
        books: updatedBooks,
        members: updatedMembers,
      };
    });

    showToast(`Préstamo registrado a ${newLoan.memberName} (${newLoan.memberPavilion} - ${newLoan.memberCell})`);
    setPreselectedLoanBook(null);
    setPreselectedLoanMember(null);
  };

  const handleConfirmReturn = (
    loanId: string,
    returnData: { notes: string }
  ) => {
    const todayStr = new Date().toISOString().split('T')[0];

    setData((prev) => {
      const targetLoan = prev.loans.find((l) => l.id === loanId);
      if (!targetLoan) return prev;

      // 1. Update loan status to 'devuelto'
      const updatedLoans = prev.loans.map((l) =>
        l.id === loanId
          ? {
              ...l,
              status: 'devuelto' as const,
              returnDate: todayStr,
              notes: returnData.notes ? `${l.notes || ''} [Devuelto: ${returnData.notes}]` : l.notes,
            }
          : l
      );

      // 2. Increment book available copies
      const updatedBooks = prev.books.map((b) => {
        if (b.id === targetLoan.bookId) {
          const newAvail = Math.min(b.totalCopies, b.availableCopies + 1);
          return {
            ...b,
            availableCopies: newAvail,
            status: 'disponible' as any,
          };
        }
        return b;
      });

      // 3. Decrement member active loans
      const updatedMembers = prev.members.map((m) => {
        if (m.id === targetLoan.memberId) {
          return { ...m, currentLoansCount: Math.max(0, m.currentLoansCount - 1) };
        }
        return m;
      });

      return {
        ...prev,
        loans: updatedLoans,
        books: updatedBooks,
        members: updatedMembers,
      };
    });

    showToast(`Devolución confirmada. El libro reingresó a la biblioteca.`);
    setSelectedReturnLoan(null);
  };

  const handleRenewLoan = (loanId: string, additionalDays: number = 7) => {
    setData((prev) => {
      const updatedLoans = prev.loans.map((l) => {
        if (l.id === loanId) {
          const currentDue = new Date(l.dueDate);
          currentDue.setDate(currentDue.getDate() + additionalDays);
          const newDueDateStr = currentDue.toISOString().split('T')[0];

          return {
            ...l,
            dueDate: newDueDateStr,
            renewalsCount: (l.renewalsCount || 0) + 1,
            status: 'renovado' as const,
          };
        }
        return l;
      });
      return { ...prev, loans: updatedLoans };
    });

    showToast(`Plazo extendido por ${additionalDays} días`);
  };

  // --- SHORTCUT ACTIONS ---
  const handleOpenLoanForBook = (book: Book) => {
    setPreselectedLoanBook(book);
    setPreselectedLoanMember(null);
    setIsNewLoanOpen(true);
  };

  const handleOpenLoanForMember = (member: Member) => {
    setPreselectedLoanMember(member);
    setPreselectedLoanBook(null);
    setIsNewLoanOpen(true);
  };

  const handlePrintLabelsForBook = (book: Book) => {
    setLabelPreselectedBookIds([book.id]);
    setActiveTab('labels');
  };

  const handlePrintBatchLabels = (selectedBookIds: string[]) => {
    setLabelPreselectedBookIds(selectedBookIds);
    setActiveTab('labels');
  };

  const handleUpdateSettings = (newSettings: LibrarySettings) => {
    setData((prev) => ({ ...prev, settings: newSettings }));
    showToast('Configuración actualizada');
  };

  const handleDataRestored = (restoredData: {
    books: Book[];
    members: Member[];
    loans: Loan[];
    settings: LibrarySettings;
  }) => {
    setData(restoredData);
    showToast('Base de datos restaurada correctamente');
  };

  const handleCloudBackup = async (backupSettings: LibrarySettings) => {
    const latest = await loadCloudLibraryData();
    if (lastRemoteUpdatedAt.current && latest.updatedAt !== lastRemoteUpdatedAt.current) {
      lastRemoteUpdatedAt.current = latest.updatedAt;
      lastSerializedSnapshot.current = JSON.stringify(latest.data);
      pendingLocalSave.current = false;
      setData(latest.data);
      throw new Error('La biblioteca cambió en otro dispositivo. Se actualizó la pantalla; volvé a intentar el respaldo.');
    }
    const snapshot = { books, members, loans, settings: backupSettings };
    const updatedAt = await saveCloudLibraryData(snapshot, latest.updatedAt);
    lastRemoteUpdatedAt.current = updatedAt;
    lastSerializedSnapshot.current = JSON.stringify(snapshot);
    pendingLocalSave.current = false;
    saveLibraryData(snapshot.books, snapshot.members, snapshot.loans, snapshot.settings);
    setData(snapshot);
    setSyncStatus('synced');
  };

  if (!authReady) return <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center text-sm">Verificando acceso seguro…</main>;
  if (!isAuthorized) return <LibrarySignIn />;
  if (!cloudHydrated && syncStatus === 'loading') return <main className="min-h-screen bg-slate-950 text-slate-100 flex items-center justify-center text-sm">Conectando con la biblioteca segura…</main>;

  return (
    <div className="min-h-screen bg-slate-950 text-slate-100 flex flex-col font-sans selection:bg-amber-500 selection:text-slate-950 w-full max-w-full overflow-x-hidden">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed top-20 right-4 z-50 animate-slide-in-right max-w-sm">
          <div
            className={`p-3.5 rounded-2xl shadow-2xl border flex items-center gap-2.5 text-xs font-bold ${
              toast.type === 'success'
                ? 'bg-emerald-950/90 border-emerald-500/50 text-emerald-300'
                : toast.type === 'error'
                ? 'bg-rose-950/90 border-rose-500/50 text-rose-300'
                : 'bg-slate-900/90 border-slate-700 text-slate-200'
            }`}
          >
            {toast.type === 'success' && <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />}
            {toast.type === 'error' && <AlertCircle className="w-4 h-4 text-rose-400 shrink-0" />}
            {toast.type === 'info' && <Info className="w-4 h-4 text-cyan-400 shrink-0" />}
            <span>{toast.message}</span>
          </div>
        </div>
      )}

      {/* Main Navbar */}
      <Navbar
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        stats={stats}
        settings={settings}
        unreadNotificationsCount={unreadNotificationsCount}
        hasOverdueAlerts={stats.overdueLoans > 0}
        onOpenNewLoan={() => {
          setPreselectedLoanBook(null);
          setPreselectedLoanMember(null);
          setIsNewLoanOpen(true);
        }}
        onOpenNewBook={() => {
          setEditingBook(null);
          setIsBookFormOpen(true);
        }}
        onOpenNotifications={() => setIsNotificationsOpen(true)}
        onOpenGuide={() => setIsGuideOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
      />

      <div className="w-full max-w-7xl mx-auto px-3 sm:px-6 lg:px-8 pt-3" aria-live="polite">
        <div className={`text-[11px] px-3 py-2 rounded-xl border flex items-center justify-between gap-3 ${syncStatus === 'error' ? 'border-rose-500/30 bg-rose-950/30 text-rose-200' : syncStatus === 'saving' || syncStatus === 'loading' ? 'border-amber-500/30 bg-amber-950/20 text-amber-200' : 'border-emerald-500/30 bg-emerald-950/20 text-emerald-200'}`}>
          <span>
            {syncStatus === 'loading' && 'Conectando con la base privada de Supabase…'}
            {syncStatus === 'saving' && 'Guardando cambios en Supabase…'}
            {syncStatus === 'synced' && 'Biblioteca privada sincronizada entre dispositivos.'}
            {syncStatus === 'error' && 'No se pudo sincronizar. Se conservan los datos locales; revisá la conexión antes de seguir editando.'}
          </span>
          <div className="flex shrink-0 items-center gap-2"><button onClick={() => setIsPasswordSetupOpen(true)} className="rounded-lg border border-slate-700 px-2 py-1 text-slate-300 hover:text-white">Configurar contraseña</button><button onClick={() => void supabase.auth.signOut()} className="flex items-center gap-1 rounded-lg border border-slate-700 px-2 py-1 text-slate-300 hover:text-white" aria-label="Cerrar sesión"><LogOut className="h-3 w-3" /> Salir</button></div>
        </div>
      </div>

      {isPasswordSetupOpen && <PasswordSetup onClose={() => setIsPasswordSetupOpen(false)} />}

      {/* Main Content Area */}
      <main className="flex-1 max-w-7xl w-full mx-auto px-3 sm:px-6 lg:px-8 pt-4 sm:pt-6 pb-20 md:pb-8 overflow-x-hidden">
        {activeTab === 'dashboard' && (
          <DashboardView
            stats={stats}
            settings={settings}
            books={books}
            members={members}
            loans={loans}
            onNavigate={setActiveTab}
            onOpenNewLoan={() => {
              setPreselectedLoanBook(null);
              setPreselectedLoanMember(null);
              setIsNewLoanOpen(true);
            }}
            onOpenNewBook={() => {
              setEditingBook(null);
              setIsBookFormOpen(true);
            }}
            onOpenNewMember={() => {
              setEditingMember(null);
              setIsMemberFormOpen(true);
            }}
            onOpenReturn={(loan) => {
              if (loan) setSelectedReturnLoan(loan);
            }}
            onSelectBook={(book) => setSelectedBookDetail(book)}
            onSelectLoan={(loan) => setSelectedReturnLoan(loan)}
            onOpenGuide={() => setIsGuideOpen(true)}
            onOpenSettings={() => setIsSettingsOpen(true)}
          />
        )}

        {activeTab === 'catalog' && (
          <BookCatalogView
            books={books}
            settings={settings}
            onOpenNewBook={() => {
              setEditingBook(null);
              setIsBookFormOpen(true);
            }}
            onSelectBook={(book) => setSelectedBookDetail(book)}
            onEditBook={(book) => {
              setEditingBook(book);
              setIsBookFormOpen(true);
            }}
            onLoanBook={handleOpenLoanForBook}
            onPrintLabelForBook={handlePrintLabelsForBook}
            onPrintBatchLabels={handlePrintBatchLabels}
            searchQuery={searchQuery}
            setSearchQuery={setSearchQuery}
          />
        )}

        {activeTab === 'loans' && (
          <LoansView
            loans={loans}
            settings={settings}
            onOpenNewLoan={() => {
              setPreselectedLoanBook(null);
              setPreselectedLoanMember(null);
              setIsNewLoanOpen(true);
            }}
            onOpenReturnModal={(loan) => setSelectedReturnLoan(loan)}
            onRenewLoan={handleRenewLoan}
          />
        )}

        {activeTab === 'members' && (
          <MembersView
            members={members}
            settings={settings}
            onOpenNewMember={() => {
              setEditingMember(null);
              setIsMemberFormOpen(true);
            }}
            onSelectMember={(member) => setSelectedMemberDetail(member)}
            onEditMember={(member) => {
              setEditingMember(member);
              setIsMemberFormOpen(true);
            }}
            onNewLoanForMember={handleOpenLoanForMember}
          />
        )}

        {activeTab === 'labels' && (
          <LabelMakerView
            books={books}
            members={members}
            settings={settings}
            preselectedBookIds={labelPreselectedBookIds}
          />
        )}
      </main>

      {/* Mobile Bottom Navigation */}
      <MobileNav
        activeTab={activeTab}
        setActiveTab={setActiveTab}
        stats={stats}
        onOpenNewLoan={() => {
          setPreselectedLoanBook(null);
          setPreselectedLoanMember(null);
          setIsNewLoanOpen(true);
        }}
      />

      {/* MODALS */}
      {/* Book Form Modal (New / Edit) */}
      <BookFormModal
        isOpen={isBookFormOpen}
        onClose={() => {
          setIsBookFormOpen(false);
          setEditingBook(null);
        }}
        onSaveBook={handleSaveBook}
        bookToEdit={editingBook}
        existingBooks={books}
        highestBookNumber={highestBookNumber}
      />

      {/* Book Detail Modal */}
      <BookDetailModal
        isOpen={!!selectedBookDetail}
        onClose={() => setSelectedBookDetail(null)}
        book={selectedBookDetail}
        loans={loans}
        onEdit={(book) => {
          setSelectedBookDetail(null);
          setEditingBook(book);
          setIsBookFormOpen(true);
        }}
        onDelete={handleDeleteBook}
        onLoanBook={handleOpenLoanForBook}
        onPrintLabels={handlePrintLabelsForBook}
      />

      {/* Member Form Modal (New / Edit) */}
      <MemberFormModal
        isOpen={isMemberFormOpen}
        onClose={() => {
          setIsMemberFormOpen(false);
          setEditingMember(null);
        }}
        onSaveMember={handleSaveMember}
        memberToEdit={editingMember}
        highestMemberNumber={highestMemberNumber}
      />

      {/* Member Detail Modal */}
      <MemberDetailModal
        isOpen={!!selectedMemberDetail}
        onClose={() => setSelectedMemberDetail(null)}
        member={selectedMemberDetail}
        loans={loans}
        settings={settings}
        onEdit={(member) => {
          setSelectedMemberDetail(null);
          setEditingMember(member);
          setIsMemberFormOpen(true);
        }}
        onDelete={handleDeleteMember}
        onNewLoanForMember={handleOpenLoanForMember}
        onReturnLoan={(loan) => setSelectedReturnLoan(loan)}
      />

      {/* New Loan Modal */}
      <NewLoanModal
        isOpen={isNewLoanOpen}
        onClose={() => {
          setIsNewLoanOpen(false);
          setPreselectedLoanBook(null);
          setPreselectedLoanMember(null);
        }}
        books={books}
        members={members}
        settings={settings}
        preselectedBook={preselectedLoanBook}
        preselectedMember={preselectedLoanMember}
        onRegisterLoan={handleRegisterLoan}
      />

      {/* Return Loan Modal */}
      <ReturnModal
        isOpen={!!selectedReturnLoan}
        onClose={() => setSelectedReturnLoan(null)}
        loan={selectedReturnLoan}
        settings={settings}
        onConfirmReturn={handleConfirmReturn}
        onRenewLoan={handleRenewLoan}
      />

      {/* Settings Modal */}
      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        settings={settings}
        onUpdateSettings={handleUpdateSettings}
        books={books}
        members={members}
        loans={loans}
        onDataRestored={handleDataRestored}
        onCloudBackup={handleCloudBackup}
      />

      {/* User Guide Modal */}
      <UserGuideModal
        isOpen={isGuideOpen}
        onClose={() => setIsGuideOpen(false)}
        onNavigate={(tab) => {
          setIsGuideOpen(false);
          setActiveTab(tab);
        }}
      />

      {/* Notifications and Alerts Modal */}
      <NotificationsModal
        isOpen={isNotificationsOpen}
        onClose={() => setIsNotificationsOpen(false)}
        loans={loans}
        books={books}
        members={members}
        onOpenReturnModal={(loan) => {
          setIsNotificationsOpen(false);
          setSelectedReturnLoan(loan);
        }}
        onRenewLoan={(loan) => {
          handleRenewLoan(loan);
        }}
      />
    </div>
  );
}
