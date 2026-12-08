import {
  BarChart3,
  Calendar,
  Compass,
  LogOut,
  Moon,
  Radio,
  ShieldAlert,
  SlidersHorizontal,
  Sun,
  X,
  Menu,
} from "lucide-react";

export type AdminDashboardView = "map" | "activity" | "builder" | "simulator" | "profile" | "visitors";

export interface AdminDashboardNavigationProps {
  viewMode: AdminDashboardView;
  onNavigate: (view: AdminDashboardView) => void;
  isMobileMenuOpen: boolean;
  onToggleMobileMenu: () => void;
  currentActiveUsers: number;
  totalUsersToday: number;
  liveItemCount: number;
  isDarkMode: boolean;
  onToggleDarkMode?: () => void;
  onLogout?: () => void;
  onRequestLogout: () => void;
}

function mobileTabClass(active: boolean) {
  return `flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all shrink-0 cursor-pointer ${
    active
      ? "bg-indigo-600 text-white shadow-xs"
      : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
  }`;
}

function desktopTabClass(active: boolean) {
  return `w-full flex items-center justify-between px-3.5 py-2.5 rounded-xl text-xs font-semibold transition-all cursor-pointer ${
    active
      ? "bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border border-indigo-200/80 dark:border-indigo-800 shadow-2xs"
      : "text-slate-600 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-slate-200"
  }`;
}

export default function AdminDashboardNavigation({
  viewMode,
  onNavigate,
  isMobileMenuOpen,
  onToggleMobileMenu,
  currentActiveUsers,
  totalUsersToday,
  liveItemCount,
  isDarkMode,
  onToggleDarkMode,
  onLogout,
  onRequestLogout,
}: AdminDashboardNavigationProps) {
  const sendGateAdvisory = () => {
    window.alert("NOTICE SENT: Campus visitor guidelines broadcasted to gate terminals.");
    onToggleMobileMenu();
  };

  const exportLog = () => {
    window.alert("VISITOR LOG EXPORTED: Activity summary saved to downloads.");
    onToggleMobileMenu();
  };

  return (
    <>
      <div className="md:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0 z-30">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="w-8 h-8 rounded-lg bg-indigo-600 text-white flex items-center justify-center shadow-xs shrink-0">
              <Radio size={16} />
            </div>
            <div>
              <h1 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-1">
                Camp-Navi
                <span className="text-[9px] bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold px-1.5 py-0.2 rounded-full border border-indigo-100 dark:border-indigo-800">
                  Admin
                </span>
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={onToggleMobileMenu}
            className="min-h-11 min-w-11 p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 transition-colors cursor-pointer"
            aria-label="Toggle Mobile Menu"
            aria-expanded={isMobileMenuOpen}
            aria-controls="admin_mobile_menu"
          >
            {isMobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
          </button>
        </div>

        <div className="flex items-center gap-1 px-3 pb-2.5 overflow-x-auto border-t border-slate-100 dark:border-slate-800 pt-2 text-xs">
          <button type="button" onClick={() => onNavigate("map")} className={`${mobileTabClass(viewMode === "map")} min-h-11`}>
            <Compass size={14} />
            <span>Map</span>
            {currentActiveUsers > 0 && <span className="text-[9px] bg-white/20 px-1.5 py-0.2 rounded-full font-extrabold">{currentActiveUsers}</span>}
          </button>
          <button type="button" onClick={() => onNavigate("activity")} className={`${mobileTabClass(viewMode === "activity")} min-h-11`}>
            <BarChart3 size={14} />
            <span>Analytics</span>
            {liveItemCount > 0 && <span className="text-[9px] bg-white/20 px-1.5 py-0.2 rounded-full font-extrabold">{liveItemCount}</span>}
          </button>
          <button type="button" onClick={() => onNavigate("builder")} className={`${mobileTabClass(viewMode === "builder")} min-h-11`}>
            <SlidersHorizontal size={14} />
            <span>Map Builder</span>
          </button>
        </div>

        {isMobileMenuOpen && (
          <div id="admin_mobile_menu" className="border-t border-slate-200 dark:border-slate-800 p-4 bg-white dark:bg-slate-900 space-y-3 animate-in slide-in-from-top-2">
            <div className="grid grid-cols-2 gap-2">
              <button type="button" onClick={sendGateAdvisory} className="min-h-11 py-2.5 px-3 bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 font-bold text-xs rounded-xl border border-indigo-200 dark:border-indigo-800 flex items-center justify-center gap-1.5 cursor-pointer">
                <ShieldAlert size={14} />
                Gate Advisory
              </button>
              <button type="button" onClick={exportLog} className="min-h-11 py-2.5 px-3 bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 cursor-pointer">
                <Calendar size={14} />
                Export Log
              </button>
            </div>

            {onToggleDarkMode && (
              <button type="button" onClick={onToggleDarkMode} className="min-h-11 w-full py-2.5 px-3 bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 transition-colors cursor-pointer">
                {isDarkMode ? <Sun size={14} className="text-amber-400" /> : <Moon size={14} className="text-indigo-600 dark:text-indigo-400" />}
                <span>{isDarkMode ? "Light Mode" : "Dark Mode"}</span>
              </button>
            )}

            {onLogout && (
              <button type="button" onClick={onRequestLogout} className="min-h-11 w-full py-2.5 px-3 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 border border-rose-200 dark:border-rose-900 cursor-pointer">
                <LogOut size={14} />
                Logout Admin Session
              </button>
            )}
          </div>
        )}
      </div>

      <aside className="hidden md:flex w-64 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex-col shrink-0 justify-between p-4 shadow-2xs z-20">
        <div className="space-y-6">
          <div className="flex items-center gap-3 px-2 pt-1">
            <div className="w-10 h-10 rounded-xl bg-indigo-600 text-white flex items-center justify-center shadow-md shadow-indigo-100 dark:shadow-none shrink-0">
              <Radio size={20} />
            </div>
            <div>
              <h1 className="text-base font-black tracking-tight text-slate-900 dark:text-slate-100 flex items-center gap-1.5">
                Camp-Navi
                <span className="text-[10px] bg-indigo-50 dark:bg-indigo-950 text-indigo-700 dark:text-indigo-300 font-bold px-2 py-0.5 rounded-full border border-indigo-100 dark:border-indigo-800">Admin</span>
              </h1>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 font-medium">Campus Visitor Monitor</p>
            </div>
          </div>

          <nav className="space-y-1">
            <p className="px-2 text-[10px] font-bold uppercase tracking-wider text-slate-400 dark:text-slate-500 mb-2">Dashboard Modules</p>
            <button type="button" onClick={() => onNavigate("map")} className={`${desktopTabClass(viewMode === "map")} min-h-11`}>
              <span className="flex items-center gap-2.5"><Compass size={16} className={viewMode === "map" ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-slate-500"} />Visitor Map</span>
              {currentActiveUsers > 0 && <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${viewMode === "map" ? "bg-indigo-600 text-white" : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"}`}>{currentActiveUsers}</span>}
            </button>
            <button type="button" onClick={() => onNavigate("activity")} className={`${desktopTabClass(viewMode === "activity")} min-h-11`}>
              <span className="flex items-center gap-2.5"><BarChart3 size={16} className={viewMode === "activity" ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-slate-500"} />Analytics</span>
              {liveItemCount > 0 && <span className={`text-[10px] px-2 py-0.5 rounded-full font-bold ${viewMode === "activity" ? "bg-indigo-600 text-white" : "bg-slate-200 dark:bg-slate-700 text-slate-700 dark:text-slate-300"}`}>{liveItemCount}</span>}
            </button>
            <button type="button" onClick={() => onNavigate("builder")} className={`${desktopTabClass(viewMode === "builder")} min-h-11`}>
              <span className="flex items-center gap-2.5"><SlidersHorizontal size={16} className={viewMode === "builder" ? "text-indigo-600 dark:text-indigo-400" : "text-slate-400 dark:text-slate-500"} />Map Builder</span>
            </button>
          </nav>
        </div>

        <div className="pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
          {onToggleDarkMode && (
            <button type="button" onClick={onToggleDarkMode} className="min-h-11 w-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer" id="admin_sidebar_theme_toggle_btn">
              {isDarkMode ? <Sun size={14} className="text-amber-400" /> : <Moon size={14} className="text-indigo-600 dark:text-indigo-400" />}
              <span>{isDarkMode ? "Light Mode" : "Dark Mode"}</span>
            </button>
          )}
          {onLogout && (
            <button type="button" onClick={onRequestLogout} className="min-h-11 w-full bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold py-2.5 px-3 rounded-xl text-xs flex items-center justify-center gap-2 transition-colors cursor-pointer" id="admin_logout_btn">
              <LogOut size={14} className="text-rose-500" />
              <span>Logout</span>
            </button>
          )}
        </div>
      </aside>
    </>
  );
}
