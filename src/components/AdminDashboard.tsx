import { useIncomingVisitors } from "../hooks/useIncomingVisitors";
import "./admin/admin-workspace.css";
import {
  buildExpectedVisitorsMetric,
  buildVisitorMapArrivalMetric,
  canAccessVisitorArrivals,
  canEditMaps,
  canViewAnalyticsArrivals,
  isStaffUser,
  staffRole,
  staffRoleLabel,
  canOpenStaffView,
  type StaffRole,
} from "../contracts/staffAccess";
import StaffVisitorsPanel from "./admin/StaffVisitorsPanel";
import { useCallback, useEffect, useMemo, useRef, useState, lazy, Suspense } from "react";
import { 
  Users, 
  AlertTriangle, 
  RefreshCw, 
  BarChart3, 
  ShieldAlert, 
  QrCode,
  SlidersHorizontal,
  ChevronRight,
  Compass,
  Inbox,
  LayoutDashboard,
  CheckCircle2,
  Clock,
  Building,
  LogOut,
  WifiOff,
  Menu,
  X,
  Phone,
  PanelLeftClose,
  PanelLeftOpen,
  Moon,
  Navigation,
  Sun,
} from "lucide-react";
import crameLogo from "../../assets/crame-logo.png";
import { ActiveSession, AlertNotification, AnalyticsSummary } from "../types";
import type { Coordinate, NavigationNetwork } from "../features/network/types";
import type { BuilderSaveState } from "../features/network/establishedMap";
import { useBuilderMapSource } from "../hooks/useBuilderMapSource";
import { useNavigationNetwork } from "../hooks/useNavigationNetwork";
import {
  connectionStatusForSession,
  filterLiveSessions,
  isCurrentLiveSession,
  mergeOperationalAlert,
} from "../features/live/liveOperationsState";
import { countVisitorMovement, filterVisitorMovement, type VisitorMovementFilter } from "../features/live/visitorMovement";
import { createEphemeralAuthClient, supabase } from "../lib/supabase";
import { readPhoneContact } from "../contracts/adminAccounts";
import { requestStaffEmailChange, verifyStaffEmailChange } from "../lib/staffEmailChange";
import { sendStaffPasswordChangeCode, verifyAndUpdateStaffPassword } from "../lib/staffPasswordChange";
import {
  CAMP_NAVI_WS_PROTOCOL,
  type OperationalErrorResponse,
} from "../contracts/operationalAuth";
import {
  MAP_BUILDER_NAVIGATION_REQUEST_EVENT,
  MAP_BUILDER_OPEN_VERSIONS_EVENT,
  type MapBuilderNavigationRequestDetail,
} from "../contracts/mapBuilderEvents";

const AdminGpsSimulator = lazy(() => import("./admin/AdminGpsSimulator"));
const AdminAccountsPanel = lazy(() => import("./admin/AdminAccountsPanel"));
const AdminMapBuilder = lazy(() => import("./network/NetworkMapBuilder"));
const VisitorNetworkMap = lazy(() => import("./network/NetworkVisitorMap"));
import LobbyContactsPanel from "./admin/LobbyContactsPanel";
import StaffSosNotifications from "./admin/StaffSosNotifications";
import VisitorLogExportPanel from "./admin/VisitorLogExportPanel";
import LiveActivityStream, { type LiveActivityCategory, type LiveActivityLog } from "./admin/LiveActivityStream";
import { loadActivityHistoryPage, loadActivitySummary } from "../lib/activityHistory";
import { activityDay } from "../contracts/activityHistory";
import { useActivitySummary } from "../hooks/useActivitySummary";
import { useActivityHistory } from "../hooks/useActivityHistory";
import { dailyActivityLogs } from "../features/live/activityLog";
import AdminLiveAnalytics from "./admin/AdminLiveAnalytics";
import VisitorProfilePanel, { type VisitorCredentialsSelection } from "./admin/VisitorProfilePanel";
import { RecentVisitorArrivals, VisitorMapArrivalNotice } from "./admin/VisitorArrivalNotifications";
import VisitorAccessQrPanel, { type VisitorAccessQrPayload } from "./admin/VisitorAccessQrPanel";
import TacticalRoadblocksPanel from "./admin/TacticalRoadblocksPanel";
import LogoutConfirmationDialog from "./LogoutConfirmationDialog";
import type { AdminDashboardView } from "./admin/AdminDashboardNavigation";
import AdminAccountShortcut from "./admin/AdminAccountShortcut";
import AdminProfilePage from "./admin/AdminProfilePage";
import AdminVisitorSidebar, { liveConnectionLabel } from "./admin/AdminVisitorSidebar";
import VisitorActivityModal from "./admin/VisitorActivityModal";
import { visitorLedgerForActivity, type VisitorLedgerRecord, type VisitorLedgerEntry } from "../features/live/visitorLedger";
import { loadVisitorActivityPage } from "../lib/activityHistory";
import { loadVisitorLedgerRecords, markVisitorRead, type IncomingVisitor } from "../lib/staffVisitors";

interface AdminDashboardProps {
  isDarkMode?: boolean;
  onToggleDarkMode?: () => void;
  onLogout?: () => void;
  networkSaveState: BuilderSaveState;
  onNetworkSaveStateChange: (state: BuilderSaveState) => void;
  networkDraft: NavigationNetwork | null;
  onNetworkDraftChange: (network: NavigationNetwork) => void;
}

type OperationalConnectionState =
  | "checking"
  | "connecting"
  | "connected"
  | "reconnecting"
  | "offline"
  | "signed_out"
  | "expired"
  | "forbidden";

const operationalConnectionLabel: Record<OperationalConnectionState, string> = {
  checking: "Checking access",
  connecting: "Connecting",
  connected: "Online",
  reconnecting: "Reconnecting",
  offline: "Feed offline",
  signed_out: "Signed out",
  expired: "Session expired",
  forbidden: "Access forbidden",
};


export default function AdminDashboard({ isDarkMode = false, onToggleDarkMode, onLogout, networkDraft, onNetworkDraftChange, networkSaveState, onNetworkSaveStateChange }: AdminDashboardProps) {
  const [mapFocus, setMapFocus] = useState<Coordinate | null>(null);
  const socketRef = useRef<WebSocket | null>(null);
  const reconnectTimerRef = useRef<number | null>(null);
  const reconnectAttemptsRef = useRef(0);
  const onLogoutRef = useRef(onLogout);
  const logoutRequestedRef = useRef(false);

  // View States - Side Tab Navigation
  const [viewMode, setViewMode] = useState<AdminDashboardView>("map");
  const [arrivalInboxFilter, setArrivalInboxFilter] = useState<"all" | "unread">("all");

  // Live Data States
  const [sessions, setSessions] = useState<ActiveSession[]>([]);
  const [alerts, setAlerts] = useState<AlertNotification[]>([]);
  const [visitorLedger, setVisitorLedger] = useState<{ actor: string; records: VisitorLedgerRecord[] }>({ actor: "", records: [] });
  const [visitorLedgerRevision, setVisitorLedgerRevision] = useState(0);
  const [visitorLedgerError, setVisitorLedgerError] = useState<string | null>(null);
  const [analytics, setAnalytics] = useState<AnalyticsSummary>({
    totalUsersToday: 0,
    currentActiveUsers: 0,
    civilianCount: 0,
    asOf: new Date(0).toISOString(),
    businessTimezone: "Asia/Manila",
    activeMapCanvasId: null,
    activeMapVersion: null,
    outsideBoundaryCount: 0,
    routeNoticeCount: 0,
    gateTraffic: [],
    facilityAreas: [],
    geofenceViolations: 0,
    restrictedIntrusions: 0,
  });
  const [hasLiveSnapshot, setHasLiveSnapshot] = useState(false);
  const [selectedSessionId, setSelectedSessionId] = useState<string | null>(null);
  const [credentials, setCredentials] = useState<VisitorCredentialsSelection | null>(null);
  const [selectedVisit, setSelectedVisit] = useState<VisitorLedgerEntry | null>(null);
  const [adminEmail, setAdminEmail] = useState("");
  const [adminName, setAdminName] = useState("");
  const [adminDepartment, setAdminDepartment] = useState("");
  const [adminPhone, setAdminPhone] = useState("");
  const [adminLastSignInAt, setAdminLastSignInAt] = useState<string | null>(null);
  const [pendingAdminEmail, setPendingAdminEmail] = useState("");
  const [personnelRevision, setPersonnelRevision] = useState(0);
  const [currentRole, setCurrentRole] = useState<StaffRole | null>(null);
  const [currentUserId, setCurrentUserId] = useState("");
  const [showNotificationHistory, setShowNotificationHistory] = useState(false);
  const canManageSystem = currentRole === "admin";
  const canBuildMaps = canEditMaps({ app_metadata: { role: currentRole } });
  const isOfficerRole = currentRole === "gate_officer" || currentRole === "lobby_officer";
  const builderSource = useBuilderMapSource(networkDraft, onNetworkDraftChange, onNetworkSaveStateChange, canBuildMaps);
  const publishedSource = useNavigationNetwork(currentRole !== null && !canBuildMaps);
  const staffNetwork = canBuildMaps ? networkDraft : publishedSource.value?.network ?? null;
  const staffMapLoading = canBuildMaps ? builderSource.loading : publishedSource.loading;
  const staffMapError = canBuildMaps ? builderSource.error : publishedSource.error
    ?? (!staffMapLoading && !staffNetwork ? "No visitor map has been published." : null);
  const arrivalRole = canAccessVisitorArrivals(currentRole) ? currentRole : null;
  const incomingVisitors = useIncomingVisitors(currentUserId, arrivalRole);
  const [connectionState, setConnectionState] = useState<OperationalConnectionState>("checking");
  const [connectionMessage, setConnectionMessage] = useState("Verifying the administrator session…");
  const [connectionAttempt, setConnectionAttempt] = useState(0);
  // Search and filter states
  const [trackerSearch, setTrackerSearch] = useState("");
  const [movementFilter, setMovementFilter] = useState<VisitorMovementFilter>("all");
  const [logSearch, setLogSearch] = useState("");
  const [logCategory, setLogCategory] = useState<LiveActivityCategory>("all");
  const [operationsClock, setOperationsClock] = useState(() => Date.now());
  const today = activityDay(operationsClock);
  const movementFeedReady = connectionState === "connected" && hasLiveSnapshot;
  useEffect(() => {
    if (!movementFeedReady) setMovementFilter("all");
  }, [movementFeedReady]);
  const [reportDay, setReportDay] = useState(today);
  const previousToday = useRef(today);
  useEffect(() => {
    const previous = previousToday.current;
    previousToday.current = today;
    setReportDay(day => day === previous ? today : day);
  }, [today]);

  const liveSessions = useMemo(
    () => sessions.filter((session) => isCurrentLiveSession(session, operationsClock)),
    [operationsClock, sessions],
  );
  const liveCivilianCount = useMemo(
    () => liveSessions.filter((session) => session.userType === "civilian").length,
    [liveSessions],
  );
  const liveOutsideBoundaryCount = useMemo(
    () => liveSessions.filter((session) => !session.isGeofenced).length,
    [liveSessions],
  );
  const attentionCount = useMemo(
    () => liveSessions.filter(session => session.isInRestrictedZone || !session.isGeofenced).length,
    [liveSessions],
  );
  const selectedSession = liveSessions.find(session => session.sessionId === selectedSessionId);
  useEffect(() => {
    if (connectionState === "connected" && hasLiveSnapshot && selectedSessionId && !selectedSession) {
      setSelectedSessionId(null);
    }
  }, [connectionState, hasLiveSnapshot, selectedSessionId, selectedSession]);

  // Mobile responsive view states
  const [isMobileMenuOpen, setIsMobileMenuOpen] = useState(false);
  const [isModulesHidden, setIsModulesHidden] = useState(false);
  const [sidebarExpanded, setSidebarExpanded] = useState(true);
  const [mobileMapTab, setMobileMapTab] = useState<"map" | "list">("map");
  const [isLobbyPanelOpen, setIsLobbyPanelOpen] = useState(false);
  const [isVisitorExportPanelOpen, setIsVisitorExportPanelOpen] = useState(false);
  const [isVisitorQrPanelOpen, setIsVisitorQrPanelOpen] = useState(false);
  const [isRoadblocksPanelOpen, setIsRoadblocksPanelOpen] = useState(false);
  const [visitorQrPayload, setVisitorQrPayload] = useState<VisitorAccessQrPayload | null>(null);
  const [visitorQrLoading, setVisitorQrLoading] = useState(false);
  const [visitorQrError, setVisitorQrError] = useState<string | null>(null);
  const [isLogoutDialogOpen, setIsLogoutDialogOpen] = useState(false);

  const openLobbyPanel = useCallback(() => {
    setIsLobbyPanelOpen(true);
    setIsMobileMenuOpen(false);
  }, []);

  const openVisitorExportPanel = useCallback(() => {
    setIsVisitorExportPanelOpen(true);
    setIsMobileMenuOpen(false);
  }, []);

  const navigateToView = useCallback((nextView: AdminDashboardView) => {
    if (!canOpenStaffView({ app_metadata: { role: currentRole } }, nextView)) return;
    if (nextView === viewMode) {
      setIsMobileMenuOpen(false);
      if (nextView === "builder") window.dispatchEvent(new Event(MAP_BUILDER_OPEN_VERSIONS_EVENT));
      return;
    }
    const continueNavigation = () => {
      setViewMode(nextView);
      setIsMobileMenuOpen(false);
    };
    const event = new CustomEvent<MapBuilderNavigationRequestDetail>(
      MAP_BUILDER_NAVIGATION_REQUEST_EVENT,
      { cancelable: true, detail: { continueNavigation } },
    );
    if (window.dispatchEvent(event)) continueNavigation();
  }, [viewMode, currentRole]);

  useEffect(() => {
    onLogoutRef.current = onLogout;
  }, [onLogout]);

  const notifyLogout = useCallback(() => {
    if (logoutRequestedRef.current || !onLogoutRef.current) return;
    logoutRequestedRef.current = true;
    onLogoutRef.current();
  }, []);

  const requestAdminLogout = useCallback(() => {
    setIsLogoutDialogOpen(true);
  }, []);

  const confirmAdminLogout = useCallback(() => {
    setIsLogoutDialogOpen(false);
    const continueNavigation = () => {
      setIsMobileMenuOpen(false);
      notifyLogout();
    };
    const event = new CustomEvent<MapBuilderNavigationRequestDetail>(
      MAP_BUILDER_NAVIGATION_REQUEST_EVENT,
      { cancelable: true, detail: { continueNavigation } },
    );
    if (window.dispatchEvent(event)) continueNavigation();
  }, [notifyLogout]);

  useEffect(() => {
    const interval = window.setInterval(() => setOperationsClock(Date.now()), 15_000);
    return () => window.clearInterval(interval);
  }, []);

  // 1. Authenticated WebSocket connection for live visitor tracking.
  // The server verifies this token and derives admin access from app_metadata;
  // no client-supplied identity is used as proof of authorization.
  useEffect(() => {
    let disposed = false;
    let activeSocket: WebSocket | null = null;
    const protocol = window.location.protocol === "https:" ? "wss:" : "ws:";
    const wsUrl = `${protocol}//${window.location.host}/ws`;

    const clearReconnectTimer = () => {
      if (reconnectTimerRef.current !== null) {
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = null;
      }
    };

    const leaveAdminConsole = (
      state: Extract<OperationalConnectionState, "signed_out" | "expired" | "forbidden">,
      message: string,
    ) => {
      if (disposed) return;
      clearReconnectTimer();
      setConnectionState(state);
      setConnectionMessage(message);
      activeSocket?.close(4000, "Admin access ended");
      activeSocket = null;
      socketRef.current = null;
      // The parent owns the application view and Supabase sign-out operation.
      // Calling it immediately prevents protected dashboard data remaining on
      // screen after the session or immutable admin role is lost.
      queueMicrotask(notifyLogout);
    };

    const scheduleReconnect = (message: string, delayOverride?: number) => {
      if (disposed || reconnectTimerRef.current !== null) return;
      const attempt = reconnectAttemptsRef.current + 1;
      reconnectAttemptsRef.current = attempt;
      const delay = delayOverride ?? Math.min(15_000, 1_000 * 2 ** Math.min(attempt - 1, 4));
      setConnectionState("reconnecting");
      setConnectionMessage(`${message} Retrying in ${Math.max(1, Math.ceil(delay / 1000))}s…`);
      reconnectTimerRef.current = window.setTimeout(() => {
        reconnectTimerRef.current = null;
        void connect(true);
      }, delay);
    };

    const handleServerMessage = (event: MessageEvent<string>) => {
      try {
        const message = JSON.parse(event.data) as {
          type?: string;
          payload?: unknown;
        };

        if (message.type === "unauthorized") {
          const error = message.payload as Partial<OperationalErrorResponse>;
          if (error.code === "ADMIN_REQUIRED") {
            leaveAdminConsole("forbidden", "This account no longer has access to the admin console.");
          } else if (error.code === "AUTH_REQUIRED" || error.code === "AUTH_INVALID") {
            leaveAdminConsole("expired", "Your administrator session expired. Sign in again to continue.");
          } else {
            setConnectionState("offline");
            setConnectionMessage(error.message || "The live feed rejected an invalid request.");
          }
          return;
        }

        if (message.type === "live_feed_update") {
          const { sessions: activeSessions, alerts: systemAlerts, analytics: liveStats } = message.payload as {
            sessions: ActiveSession[];
            alerts: AlertNotification[];
            analytics: AnalyticsSummary;
          };
          setOperationsClock(Date.now());
          setSessions(activeSessions);
          setAlerts((previous) => systemAlerts.map((incoming) => mergeOperationalAlert(
            incoming,
            previous.find((alert) => alert.id === incoming.id),
          )));
          setAnalytics(liveStats);
          setHasLiveSnapshot(true);
        } else if (message.type === "alert_broadcast") {
          const newAlert = message.payload as AlertNotification;
          setAlerts((previous) => [mergeOperationalAlert(newAlert, previous.find((alert) => alert.id === newAlert.id)), ...previous.filter((alert) => alert.id !== newAlert.id)].slice(0, 100));
        }
      } catch (error) {
        console.error("Error parsing admin WS payload:", error);
      }
    };

    const refreshExpiredSession = async () => {
      setConnectionState("expired");
      setConnectionMessage("The live-feed token expired. Refreshing the administrator session…");
      const { data, error } = await supabase.auth.refreshSession();
      if (disposed) return;
      if (error || !data.session) {
        leaveAdminConsole("expired", "Your administrator session expired. Sign in again to continue.");
        return;
      }
      if (!isStaffUser(data.session.user)) {
        leaveAdminConsole("forbidden", "This account no longer has access to the admin console.");
        return;
      }
      scheduleReconnect("Administrator session refreshed.", 0);
    };

    async function connect(isReconnect: boolean) {
      if (disposed) return;
      clearReconnectTimer();
      setHasLiveSnapshot(false);
      setConnectionState(isReconnect ? "reconnecting" : "connecting");
      setConnectionMessage(isReconnect ? "Reconnecting to the protected live feed…" : "Connecting to the protected live feed…");

      const { data, error } = await supabase.auth.getSession();
      if (disposed) return;
      const session = data.session;
      if (error || !session) {
        leaveAdminConsole("signed_out", "Your administrator session ended. Sign in again to continue.");
        return;
      }
      if (!isStaffUser(session.user)) {
        leaveAdminConsole("forbidden", "This account is not authorized for the admin console.");
        return;
      }
      setAdminEmail(session.user.email || "");
      setAdminName(typeof session.user.user_metadata?.full_name === "string" ? session.user.user_metadata.full_name.trim() : "");
      setAdminDepartment(typeof session.user.user_metadata?.department === "string" ? session.user.user_metadata.department.trim() : "");
      setAdminPhone(readPhoneContact(session.user.user_metadata?.work_phone));
      setAdminLastSignInAt(session.user.last_sign_in_at ?? null);
      setPendingAdminEmail(session.user.new_email || "");
      setCurrentRole(staffRole(session.user));
      setCurrentUserId(session.user.id);
      setViewMode(current => canOpenStaffView(session.user, current) ? current : "map");
      setCredentials(null);

      try {
        const socket = new WebSocket(wsUrl, [CAMP_NAVI_WS_PROTOCOL, session.access_token]);
        activeSocket = socket;
        socketRef.current = socket;

        socket.onopen = () => {
          if (disposed || socket !== activeSocket) return;
          reconnectAttemptsRef.current = 0;
          setConnectionState("connected");
          setConnectionMessage("Protected live telemetry is connected.");
        };
        socket.onmessage = handleServerMessage;
        socket.onerror = () => {
          if (disposed || socket !== activeSocket) return;
          setConnectionState("offline");
          setConnectionMessage("The protected live feed could not be reached.");
        };
        socket.onclose = (event) => {
          if (socketRef.current === socket) socketRef.current = null;
          if (socket === activeSocket) activeSocket = null;
          if (disposed || event.code === 1000 || event.code === 4000) return;
          if (event.code === 4401) {
            void refreshExpiredSession();
            return;
          }
          scheduleReconnect("The live feed disconnected.");
        };
      } catch (error) {
        console.error("Unable to create the admin WebSocket:", error);
        scheduleReconnect("The live feed could not be opened.");
      }
    }

    const { data: authListener } = supabase.auth.onAuthStateChange((event, session) => {
      if (disposed) return;
      if (event === "SIGNED_OUT" || !session) {
        leaveAdminConsole("signed_out", "You signed out of the administrator console.");
        return;
      }
      if (!isStaffUser(session.user)) {
        leaveAdminConsole("forbidden", "This account no longer has access to the admin console.");
        return;
      }
      setAdminEmail(session.user.email || "");
      setAdminName(typeof session.user.user_metadata?.full_name === "string" ? session.user.user_metadata.full_name.trim() : "");
      setAdminDepartment(typeof session.user.user_metadata?.department === "string" ? session.user.user_metadata.department.trim() : "");
      setAdminPhone(readPhoneContact(session.user.user_metadata?.work_phone));
      setAdminLastSignInAt(session.user.last_sign_in_at ?? null);
      setPendingAdminEmail(session.user.new_email || "");
      setCurrentRole(staffRole(session.user));
      setCurrentUserId(session.user.id);
      setViewMode(current => canOpenStaffView(session.user, current) ? current : "map");
      setCredentials(null);
      if (event === "TOKEN_REFRESHED" || event === "USER_UPDATED") {
        // Defer Supabase work until after the auth callback completes.
        window.setTimeout(() => {
          if (disposed) return;
          activeSocket?.close(4000, "Session token refreshed");
          activeSocket = null;
          socketRef.current = null;
          void connect(true);
        }, 0);
      }
    });

    const handleOnline = () => {
      if (activeSocket?.readyState !== WebSocket.OPEN) {
        scheduleReconnect("Network connection restored.", 0);
      }
    };
    window.addEventListener("online", handleOnline);
    void connect(false);

    return () => {
      disposed = true;
      clearReconnectTimer();
      authListener.subscription.unsubscribe();
      window.removeEventListener("online", handleOnline);
      activeSocket?.close(1000, "Admin dashboard closed");
      activeSocket = null;
      socketRef.current = null;
    };
  }, [connectionAttempt, notifyLogout]);

  // Action: focus map on selected user
  const focusOnUser = (session: ActiveSession) => {
    setSelectedSessionId(session.sessionId);
    setMobileMapTab("map");
    if (session.latitude !== undefined && session.longitude !== undefined) setMapFocus([session.longitude, session.latitude]);
  };

  const openMapCredentials = (session: ActiveSession) => {
    focusOnUser(session);
    setCredentials({ visitId: session.visitorVisitId, sessionId: session.sessionId, name: session.userName });
  };

  const locateActivity = (log: LiveActivityLog) => {
    navigateToView("map");
    const matchingSession = liveSessions.find((session) => session.sessionId === log.rawObj.sessionId);
    if (matchingSession) focusOnUser(matchingSession);
  };

  const endAdminAccess = useCallback((
    state: Extract<OperationalConnectionState, "signed_out" | "expired" | "forbidden">,
    message: string,
  ) => {
    setConnectionState(state);
    setConnectionMessage(message);
    socketRef.current?.close(4000, "Admin access ended");
    socketRef.current = null;
    notifyLogout();
  }, [notifyLogout]);

  const fetchAsAdmin = useCallback(async (
    input: RequestInfo | URL,
    init: RequestInit = {},
    allowRefresh = true,
  ): Promise<Response> => {
    const { data, error } = await supabase.auth.getSession();
    const session = data.session;
    if (error || !session) {
      endAdminAccess("signed_out", "Your administrator session ended. Sign in again to continue.");
      throw new Error("AUTH_REQUIRED");
    }
    if (!isStaffUser(session.user)) {
      endAdminAccess("forbidden", "This account is not authorized for the admin console.");
      throw new Error("ADMIN_REQUIRED");
    }

    const headers = new Headers(init.headers);
    headers.set("Authorization", `Bearer ${session.access_token}`);
    const response = await fetch(input, { ...init, headers });

    if (response.status === 401 && allowRefresh) {
      const { data: refreshed, error: refreshError } = await supabase.auth.refreshSession();
      if (!refreshError && isStaffUser(refreshed.session?.user)) {
        return fetchAsAdmin(input, init, false);
      }
      endAdminAccess("expired", "Your administrator session expired. Sign in again to continue.");
      throw new Error("AUTH_INVALID");
    }

    if (response.status === 401) {
      endAdminAccess("expired", "Your administrator session expired. Sign in again to continue.");
      throw new Error("AUTH_INVALID");
    }

    return response;
  }, [endAdminAccess]);

  const loadActivityPage = useCallback((day: string, cursor: string | null, signal?: AbortSignal) => (
    loadActivityHistoryPage(fetchAsAdmin, day, cursor, signal)
  ), [fetchAsAdmin]);
  const loadDailySummary = useCallback((day: string, signal?: AbortSignal) => loadActivitySummary(fetchAsAdmin, day, signal), [fetchAsAdmin]);
  const dailyReport = useActivitySummary(reportDay, loadDailySummary, reportDay === today ? alerts.map(event => `${event.id}:${event.timestamp}`).join("|") : "");
  const dailyHistory = useActivityHistory(reportDay, loadActivityPage);
  const loadVisitorPage = useCallback((sessionId: string, cursor: string | null, signal?: AbortSignal) => (
    loadVisitorActivityPage(fetchAsAdmin, sessionId, cursor, signal)
  ), [fetchAsAdmin]);

  const generateVisitorAccessQr = async () => {
    setVisitorQrLoading(true);
    setVisitorQrError(null);
    try {
      const response = await fetchAsAdmin("/api/qr-payload");
      const body = await response.json().catch(() => ({})) as {
        scanUrl?: unknown;
        issuedAt?: unknown;
        expiresAt?: unknown;
        message?: unknown;
      };
      if (!response.ok) {
        throw new Error(typeof body.message === "string" ? body.message : "Unable to generate the civilian access QR code.");
      }
      if (typeof body.scanUrl !== "string" || typeof body.issuedAt !== "string" || typeof body.expiresAt !== "string") {
        throw new Error("The civilian access QR response was invalid.");
      }
      setVisitorQrPayload({
        scanUrl: new URL(body.scanUrl, window.location.origin).toString(),
        issuedAt: body.issuedAt,
        expiresAt: body.expiresAt,
      });
    } catch (error: unknown) {
      setVisitorQrError(error instanceof Error ? error.message : "Unable to generate the civilian access QR code.");
    } finally {
      setVisitorQrLoading(false);
    }
  };

  const openVisitorQrPanel = () => {
    setIsVisitorQrPanelOpen(true);
    setVisitorQrPayload(null);
    setVisitorQrError(null);
    void generateVisitorAccessQr();
  };

  const retryOperationalConnection = () => {
    setConnectionMessage("Retrying the protected live feed…");
    setConnectionAttempt((attempt) => attempt + 1);
  };

  const movementCounts = useMemo(() => countVisitorMovement(liveSessions, operationsClock), [liveSessions, operationsClock]);
  const selectedMovementFilter = movementFeedReady ? movementFilter : "all";
  const filteredSessions = useMemo(() => filterVisitorMovement(
    filterLiveSessions(liveSessions, trackerSearch, "all", operationsClock), selectedMovementFilter, operationsClock,
  ), [liveSessions, trackerSearch, selectedMovementFilter, operationsClock]);
  const dailyEvents = useMemo(() => dailyActivityLogs(dailyHistory.items, reportDay === today ? alerts : [], reportDay, "", "all").map(log => log.rawObj), [dailyHistory.items, reportDay, today, alerts]);
  const activitySessionIds = useMemo(() => new Set(dailyEvents.map(event => event.sessionId).filter(Boolean)), [dailyEvents]);
  const ledgerSessionKey = [...activitySessionIds].sort().join(",");
  const ledgerVisitKey = [...new Set(sessions.flatMap(session => activitySessionIds.has(session.sessionId) && session.visitorVisitId ? [session.visitorVisitId] : []))].sort().join(",");
  const ledgerActor = currentUserId && currentRole ? `${currentUserId}:${currentRole}` : "";

  useEffect(() => {
    if (!ledgerActor || viewMode !== "activity") return;
    const controller = new AbortController();
    setVisitorLedgerError(null);
    const sessionIds = ledgerSessionKey ? ledgerSessionKey.split(",") : [];
    const visitIds = ledgerVisitKey ? ledgerVisitKey.split(",") : [];
    void loadVisitorLedgerRecords(sessionIds, visitIds, controller.signal).then(records => {
      if (!controller.signal.aborted) setVisitorLedger({ actor: ledgerActor, records });
    }).catch((error: Error) => {
      if (!controller.signal.aborted) setVisitorLedgerError(error.message);
    });
    return () => controller.abort();
  }, [ledgerActor, ledgerSessionKey, ledgerVisitKey, visitorLedgerRevision, viewMode]);

  const visitorEntries = useMemo(() => visitorLedgerForActivity(visitorLedger.actor === ledgerActor ? visitorLedger.records : [], sessions, dailyEvents), [visitorLedger, ledgerActor, sessions, dailyEvents]);
  const activityVisits = useMemo(() => new Map(visitorEntries.flatMap(entry => entry.sessionId ? [[entry.sessionId, entry] as const] : [])), [visitorEntries]);
  const liveSessionsByVisitId = useMemo(() => {
    const map = new Map<string, ActiveSession>();
    const liveBySessionId = new Map(liveSessions.map(session => [session.sessionId, session]));
    for (const session of liveSessions) {
      if (session.visitorVisitId) map.set(session.visitorVisitId, session);
    }
    for (const entry of visitorEntries) {
      if (!entry.visitId || !entry.sessionId || map.has(entry.visitId)) continue;
      const liveSession = liveBySessionId.get(entry.sessionId);
      if (liveSession) map.set(entry.visitId, liveSession);
    }
    return map;
  }, [liveSessions, visitorEntries]);
  const liveArrivalVisitIds = useMemo(() => new Set(liveSessionsByVisitId.keys()), [liveSessionsByVisitId]);
  const locateArrival = (visitor: IncomingVisitor) => {
    const matchingSession = liveSessionsByVisitId.get(visitor.id);
    if (!matchingSession) return;
    navigateToView("map");
    focusOnUser(matchingSession);
  };
  const openActivityVisit = (log: LiveActivityLog) => {
    const entry = activityVisits.get(log.rawObj.sessionId);
    if (entry) setSelectedVisit(entry);
  };
  const onArrivalProfileViewed = useCallback((visitId: string) => {
    void markVisitorRead(visitId).then(incomingVisitors.refresh).catch(() => undefined);
  }, [incomingVisitors.refresh]);
  const openArrivalInbox = (filter: "all" | "unread" = "all") => {
    setArrivalInboxFilter(filter);
    navigateToView("visitors");
  };
  const arrivalNotificationProps = {
    inbox: incomingVisitors.inbox,
    error: incomingVisitors.error,
    onOpenProfile: (visitor: IncomingVisitor) => setCredentials({ visitId: visitor.id, name: visitor.name }),
    onOpenInbox: () => openArrivalInbox(),
    onRefresh: incomingVisitors.refresh,
  };
  const arrivalListVersion = incomingVisitors.inbox
    ? `${incomingVisitors.inbox.unreadCount}:${incomingVisitors.inbox.items.map(visitor => `${visitor.id}:${visitor.unread}`).join(",")}`
    : "";
  const themeLabel = isDarkMode ? "Switch to light mode" : "Switch to dark mode";
  const arrivalMetric = buildVisitorMapArrivalMetric(arrivalRole, incomingVisitors.inbox, incomingVisitors.error);
  const selectedVisitorOverlay = selectedSession && <section className="admin-map-selected" aria-label="Selected visitor" data-map-occlusion>
    <div className="admin-map-selected-header" data-tone={selectedSession.isInRestrictedZone ? "restricted" : !selectedSession.isGeofenced ? "outside" : "active"}>
      <span>{selectedSession.isInRestrictedZone ? "Restricted area notice" : !selectedSession.isGeofenced ? "Outside boundary" : "Active visitor"}</span>
      <button type="button" onClick={() => setSelectedSessionId(null)} aria-label="Close selected visitor details">Close</button>
    </div>
    <div className="admin-map-selected-body">
      <h3>{selectedSession.userName}</h3>
      <dl>
        <div><dt>Entrance gate</dt><dd>{selectedSession.gateCode || "Unavailable"}</dd></div>
        <div><dt>Connection</dt><dd>{liveConnectionLabel[connectionStatusForSession(selectedSession, operationsClock)]}</dd></div>
        {selectedSession.lastLocationAt && <div><dt>Last GPS report</dt><dd><time dateTime={selectedSession.lastLocationAt}>{new Date(selectedSession.lastLocationAt).toLocaleTimeString("en-PH", { timeZone: "Asia/Manila", hour: "2-digit", minute: "2-digit" })} PHT</time></dd></div>}
      </dl>
      <button type="button" aria-haspopup="dialog" className="admin-map-selected-action" onClick={() => openMapCredentials(selectedSession)}>Open visitor credentials</button>
    </div>
  </section>;
  const unreadArrivalsCount = incomingVisitors.inbox?.unreadCount ?? 0;
  const railExpanded = sidebarExpanded;
  const analyticsSectionActive = viewMode === "activity" || (!isOfficerRole && viewMode === "visitors");
  const builderSectionActive = viewMode === "builder" || viewMode === "simulator";
  const sidebarToggleLabel = railExpanded ? "Minimize sidebar" : "Expand sidebar";
  const handleSidebarSelection = (nextView: AdminDashboardView) => {
    if (nextView === viewMode) {
      setSidebarExpanded(expanded => !expanded);
      return;
    }
    navigateToView(nextView);
  };
  const desktopModuleClass = `flex min-h-10 items-center rounded-lg border transition-colors cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 ${
    railExpanded ? "w-full gap-3 px-3 py-2 text-left text-sm font-semibold" : "w-10 justify-center"
  }`;
  const themeToggle = onToggleDarkMode && (
    <button
      type="button"
      onClick={onToggleDarkMode}
      title={themeLabel}
      className={`admin-theme-toggle flex min-h-11 w-full cursor-pointer items-center gap-2 rounded-xl px-3 text-xs font-semibold text-slate-600 transition-colors hover:bg-slate-100 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:text-slate-300 dark:hover:bg-slate-800 ${railExpanded ? "" : "md:w-11 md:justify-center md:px-0"}`}
    >
      {isDarkMode ? <Sun size={16} aria-hidden="true" /> : <Moon size={16} aria-hidden="true" />}
      <span className={railExpanded ? undefined : "md:sr-only"}>{themeLabel}</span>
    </button>
  );

  return (
    <div className="h-full flex flex-col md:flex-row bg-slate-50 dark:bg-slate-950 text-slate-800 dark:text-slate-100 font-sans transition-colors duration-200" id="admin_dashboard_root" data-view={viewMode}>
      {connectionState !== "connected" && (
        <div
          role={connectionState === "forbidden" || connectionState === "expired" ? "alert" : "status"}
          aria-live={connectionState === "forbidden" || connectionState === "expired" ? "assertive" : "polite"}
          className={`fixed left-1/2 top-3 z-[1000] flex w-[calc(100%-1.5rem)] max-w-xl -translate-x-1/2 items-center gap-3 rounded-xl border px-4 py-3 shadow-xl backdrop-blur-md ${
            connectionState === "forbidden" || connectionState === "expired" || connectionState === "signed_out"
              ? "border-rose-200 bg-rose-50/95 text-rose-900 dark:border-rose-800 dark:bg-rose-950/95 dark:text-rose-100"
              : "border-amber-200 bg-amber-50/95 text-amber-900 dark:border-amber-800 dark:bg-amber-950/95 dark:text-amber-100"
          }`}
        >
          {connectionState === "reconnecting" || connectionState === "connecting" || connectionState === "checking" ? (
            <RefreshCw size={18} className="shrink-0 animate-spin" aria-hidden="true" />
          ) : (
            <WifiOff size={18} className="shrink-0" aria-hidden="true" />
          )}
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold">{operationalConnectionLabel[connectionState]}</p>
            <p className="truncate text-[11px] opacity-80">{connectionMessage}</p>
          </div>
          {(connectionState === "offline" || connectionState === "reconnecting") && (
            <button
              type="button"
              onClick={retryOperationalConnection}
              className="shrink-0 rounded-lg border border-current/20 bg-white/60 px-3 py-1.5 text-[11px] font-bold hover:bg-white dark:bg-slate-900/40 dark:hover:bg-slate-900"
            >
              Retry now
            </button>
          )}
        </div>
      )}

      {isLobbyPanelOpen && <LobbyContactsPanel canManage={currentRole === "admin"} onClose={() => setIsLobbyPanelOpen(false)} />}
      {currentUserId && currentRole && <StaffSosNotifications key={currentUserId} userId={currentUserId}
        role={currentRole} showHistory={showNotificationHistory} onCloseHistory={() => setShowNotificationHistory(false)}
        onLocateSession={(alert) => {
          const match = liveSessions.find((session) =>
            (alert.visitId && session.visitorVisitId === alert.visitId)
            || (alert.sessionId && session.sessionId === alert.sessionId),
          );
          navigateToView("map");
          if (match) focusOnUser(match);
        }}
        onOpenCredentials={(alert) => {
          setCredentials({
            visitId: alert.visitId,
            sessionId: alert.sessionId,
            name: alert.visitor ?? undefined,
          });
        }} />}
      {isVisitorExportPanelOpen && (
        <VisitorLogExportPanel
          sessions={sessions}
          alerts={alerts}
          onClose={() => setIsVisitorExportPanelOpen(false)}
        />
      )}
      {isVisitorQrPanelOpen && (
        <VisitorAccessQrPanel
          payload={visitorQrPayload}
          loading={visitorQrLoading}
          error={visitorQrError}
          onGenerate={() => void generateVisitorAccessQr()}
          onClose={() => setIsVisitorQrPanelOpen(false)}
        />
      )}
      <TacticalRoadblocksPanel
        isOpen={isRoadblocksPanelOpen}
        onClose={() => setIsRoadblocksPanelOpen(false)}
        isDarkMode={isDarkMode}
        fetchAsAdmin={fetchAsAdmin}
        currentUserId={currentUserId} canManageAll={currentRole === "admin"}
        network={staffNetwork}
      />
      
      {/* ========================================================================= */}
      {/* MOBILE TOP NAVIGATION BAR (< md) */}
      {/* ========================================================================= */}
      <div className="md:hidden bg-white dark:bg-slate-900 border-b border-slate-200 dark:border-slate-800 shrink-0 z-30">
        <div className="flex items-center justify-between px-4 py-3">
          <div className="flex items-center gap-2.5">
            <div className="flex size-9 shrink-0 items-center justify-center rounded-lg border border-slate-200 bg-slate-50 p-0.5 shadow-xs dark:border-slate-700 dark:bg-slate-950">
              <img src={crameLogo} alt="" aria-hidden="true" className="size-full object-contain" />
            </div>
            <div>
              <h1 className="text-sm font-black text-slate-900 dark:text-slate-100 flex items-center gap-1">
                Camp-Navi
              </h1>
            </div>
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => setIsModulesHidden((hidden) => !hidden)}
              className="camp-interactive min-h-11 min-w-11 p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border border-slate-200 dark:border-slate-700 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              aria-label={isModulesHidden ? "Show dashboard modules" : "Hide dashboard modules"}
              title={isModulesHidden ? "Show dashboard modules" : "Hide dashboard modules"}
              aria-pressed={isModulesHidden}
            >
              {isModulesHidden ? <PanelLeftOpen size={18} /> : <PanelLeftClose size={18} />}
            </button>
            <button
              type="button"
              onClick={() => setIsMobileMenuOpen(!isMobileMenuOpen)}
              className="camp-interactive p-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 border border-indigo-200 dark:border-indigo-800 cursor-pointer focus:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500"
              aria-label="Toggle Mobile Menu"
              aria-expanded={isMobileMenuOpen}
              aria-controls="admin_mobile_menu"
            >
              {isMobileMenuOpen ? <X size={18} /> : <Menu size={18} />}
            </button>
          </div>
        </div>

        {/* Mobile Horizontal Module Switcher Bar */}
        {!isModulesHidden && <div className="flex items-center gap-1 px-3 pb-2.5 overflow-x-auto border-t border-slate-100 dark:border-slate-800 pt-2 text-xs" id="admin_mobile_dashboard_modules">
          <button
            onClick={() => navigateToView("map")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all shrink-0 cursor-pointer ${
              viewMode === "map"
                ? "bg-indigo-600 text-white shadow-xs"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
            }`}
          >
            <Compass size={14} />
            <span>Map</span>
            {liveSessions.length > 0 && (
              <span className="text-[9px] bg-white/20 px-1.5 py-0.2 rounded-full font-extrabold">
                {liveSessions.length}
              </span>
            )}
          </button>

          {isOfficerRole && (
            <button
              onClick={() => navigateToView("visitors")}
              className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all shrink-0 cursor-pointer ${
                viewMode === "visitors"
                  ? "bg-indigo-600 text-white shadow-xs"
                  : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
              }`}
            >
              <Inbox size={14} />
              <span>Visitor arrivals</span>
              {unreadArrivalsCount > 0 && (
                <span className="text-[9px] bg-white/20 px-1.5 py-0.2 rounded-full font-extrabold">
                  {unreadArrivalsCount}
                </span>
              )}
            </button>
          )}

          <button
            onClick={() => navigateToView("activity")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all shrink-0 cursor-pointer ${
              analyticsSectionActive
                ? "bg-indigo-600 text-white shadow-xs"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
            }`}
          >
            <BarChart3 size={14} />
            <span>Analytics</span>
            {alerts.length > 0 && (
              <span className="text-[9px] bg-white/20 px-1.5 py-0.2 rounded-full font-extrabold">
                {alerts.length}
              </span>
            )}
          </button>

          {canBuildMaps ? <button
            onClick={() => navigateToView("builder")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all shrink-0 cursor-pointer ${
              builderSectionActive
                ? "bg-indigo-600 text-white shadow-xs"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
            }`}
          >
            <SlidersHorizontal size={14} />
            <span>Map Builder</span>
          </button> : isOfficerRole && <button
            onClick={() => navigateToView("simulator")}
            className={`flex items-center gap-1.5 px-3 py-1.5 rounded-xl font-bold transition-all shrink-0 cursor-pointer ${
              viewMode === "simulator"
                ? "bg-indigo-600 text-white shadow-xs"
                : "bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-400"
            }`}
          >
            <Navigation size={14} />
            <span>GPS Simulator</span>
          </button>}

        </div>}

        {/* Expandable Mobile Menu Drawer */}
        {isMobileMenuOpen && (
          <div id="admin_mobile_menu" className="camp-menu-enter border-t border-slate-200 dark:border-slate-800 p-4 bg-white dark:bg-slate-900 space-y-3">
            {themeToggle}
            {currentRole && <AdminAccountShortcut name={adminName} email={adminEmail} active={viewMode === "profile"} onOpen={() => navigateToView("profile")} />}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled
                title="Gate broadcasts are not available in this release."
                className="min-h-11 px-2 py-2.5 bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 font-bold text-[10px] sm:text-xs rounded-xl border border-indigo-200 dark:border-indigo-800 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <ShieldAlert size={14} />
                Gate Advisory · unavailable
              </button>
              <button
                type="button"
                onClick={openLobbyPanel}
                className="min-h-11 px-2 py-2.5 bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 font-bold text-[10px] sm:text-xs rounded-xl border border-indigo-200 dark:border-indigo-800 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <Phone size={14} />
                Lobby
              </button>
              <button
                type="button"
                onClick={openVisitorQrPanel}
                className="min-h-11 px-2 py-2.5 bg-indigo-50 dark:bg-indigo-950/80 text-indigo-700 dark:text-indigo-300 font-bold text-[10px] sm:text-xs rounded-xl border border-indigo-200 dark:border-indigo-800 flex items-center justify-center gap-1.5 cursor-pointer"
              >
                <QrCode size={14} />
                Visitor QR
              </button>
            </div>


            {onLogout && (
              <button
                onClick={requestAdminLogout}
                className="w-full py-2.5 px-3 bg-rose-50 dark:bg-rose-950/60 text-rose-700 dark:text-rose-300 font-bold text-xs rounded-xl flex items-center justify-center gap-1.5 border border-rose-200 dark:border-rose-900 cursor-pointer"
              >
                <LogOut size={14} />
                Logout Admin Session
              </button>
            )}
          </div>
        )}
      </div>

      {/* ========================================================================= */}
      {/* DESKTOP SIDEBAR NAVIGATION (hidden on mobile) */}
      {/* ========================================================================= */}
      <aside id="admin_dashboard_sidebar" data-expanded={railExpanded} title={sidebarToggleLabel}
        onClick={event => {
          if ((event.target as Element).closest("button, a, input, select, textarea, summary, [role='button']")) return;
          setSidebarExpanded(expanded => !expanded);
        }}
        className={`hidden md:flex p-2 bg-white dark:bg-slate-900 border-r border-slate-200 dark:border-slate-800 flex-col shrink-0 justify-between shadow-2xs z-20 cursor-pointer ${railExpanded ? "w-64" : "w-16"}`}>
        <div className="space-y-4">
          
          {/* Header Brand */}
          <div className={`flex items-center gap-2 pt-1 ${railExpanded ? "px-1" : "flex-col"}`}>
            <button type="button" aria-label={sidebarToggleLabel} aria-expanded={railExpanded} aria-controls="admin_dashboard_modules"
              onClick={() => setSidebarExpanded(expanded => !expanded)}
              className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-slate-200 bg-slate-50 p-0.5 shadow-xs focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-indigo-500 dark:border-slate-700 dark:bg-slate-950">
              <img src={crameLogo} alt="" aria-hidden="true" className="size-full object-contain" />
            </button>
            {railExpanded && <span className="min-w-0 flex-1 text-sm font-bold">Camp-Navi{viewMode === "builder" && <small className="admin-builder-brand-caption">PNP CAMP CRAME</small>}</span>}
          </div>

          {/* Module Navigation Tabs */}
          <nav
            className="flex flex-col items-center gap-1"
            id="admin_dashboard_modules"
            aria-label="Dashboard modules"
          >
            <button
              type="button"
              onClick={() => handleSidebarSelection("map")}
              className={`${desktopModuleClass} ${
                viewMode === "map"
                  ? "border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300"
                  : "border-transparent text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              }`}
              aria-label="Visitor Map"
              title={viewMode === "map" ? `Visitor Map · ${sidebarToggleLabel}` : "Visitor Map"}
              aria-description={viewMode === "map" ? sidebarToggleLabel : undefined}
              aria-current={viewMode === "map" ? "page" : undefined}
            >
              <Compass size={16} className="shrink-0" aria-hidden="true" />
              {railExpanded && <span>Visitor Map</span>}
              {viewMode === "map" && railExpanded && hasLiveSnapshot && <span className="admin-rail-count">{liveSessions.length}</span>}
            </button>
            {isOfficerRole && (
              <button
                type="button"
                onClick={() => handleSidebarSelection("visitors")}
                className={`${desktopModuleClass} ${
                  viewMode === "visitors"
                    ? "border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300"
                    : "border-transparent text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
                }`}
                aria-label="Visitor arrivals"
                title={viewMode === "visitors" ? `Visitor arrivals · ${sidebarToggleLabel}` : "Visitor arrivals"}
                aria-description={viewMode === "visitors" ? sidebarToggleLabel : undefined}
                aria-current={viewMode === "visitors" ? "page" : undefined}
              >
                <Inbox size={16} className="shrink-0" aria-hidden="true" />
                {railExpanded && <span>Visitor arrivals</span>}
                {railExpanded && unreadArrivalsCount > 0 && <span className="admin-rail-count">{unreadArrivalsCount}</span>}
              </button>
            )}
            <button
              type="button"
              onClick={() => handleSidebarSelection("activity")}
              className={`${desktopModuleClass} ${
                analyticsSectionActive
                  ? "border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300"
                  : "border-transparent text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              }`}
              aria-label="Analytics"
              title={viewMode === "activity" ? `Analytics · ${sidebarToggleLabel}` : "Analytics"}
              aria-description={viewMode === "activity" ? sidebarToggleLabel : undefined}
              aria-current={analyticsSectionActive ? viewMode === "activity" ? "page" : "location" : undefined}
            >
              <BarChart3 size={16} className="shrink-0" aria-hidden="true" />
              {railExpanded && <span>Analytics</span>}
            </button>
            {canBuildMaps ? <button
              type="button"
              onClick={() => handleSidebarSelection("builder")}
              className={`${desktopModuleClass} ${
                builderSectionActive
                  ? "border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300"
                  : "border-transparent text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              }`}
              aria-label="Map Builder"
              title={viewMode === "builder" ? `Map Builder · ${sidebarToggleLabel}` : "Map Builder"}
              aria-description={viewMode === "builder" ? sidebarToggleLabel : undefined}
              aria-current={builderSectionActive ? viewMode === "builder" ? "page" : "location" : undefined}
            >
              <SlidersHorizontal size={16} className="shrink-0" aria-hidden="true" />
              {railExpanded && <span>Map Builder</span>}
            </button> : isOfficerRole && <button
              type="button"
              onClick={() => handleSidebarSelection("simulator")}
              className={`${desktopModuleClass} ${
                viewMode === "simulator"
                  ? "border-indigo-200 bg-indigo-50 text-indigo-600 dark:border-indigo-800 dark:bg-indigo-950/80 dark:text-indigo-300"
                  : "border-transparent text-slate-400 hover:bg-slate-100 hover:text-slate-700 dark:text-slate-500 dark:hover:bg-slate-800 dark:hover:text-slate-200"
              }`}
              aria-label="GPS Simulator"
              title={viewMode === "simulator" ? `GPS Simulator · ${sidebarToggleLabel}` : "GPS Simulator"}
              aria-description={viewMode === "simulator" ? sidebarToggleLabel : undefined}
              aria-current={viewMode === "simulator" ? "page" : undefined}
            >
              <Navigation size={16} className="shrink-0" aria-hidden="true" />
              {railExpanded && <span>GPS Simulator</span>}
            </button>}
          </nav>
        </div>

        {/* Sidebar Footer Controls */}
        <div className="admin-rail-footer flex flex-col items-center pt-4 border-t border-slate-100 dark:border-slate-800 space-y-2">
          {themeToggle}
          {currentRole && <AdminAccountShortcut name={adminName} email={adminEmail} active={viewMode === "profile"} compact={!railExpanded} actionHint={viewMode === "profile" ? sidebarToggleLabel : undefined} onOpen={() => handleSidebarSelection("profile")} />}

          {onLogout && (
            <button
              type="button"
              onClick={requestAdminLogout}
              className={`bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-300 font-semibold py-2.5 rounded-xl text-xs flex items-center gap-2 transition-colors cursor-pointer ${railExpanded ? "w-full px-3" : "w-10 justify-center"}`}
              id="admin_logout_btn"
              aria-label="Logout"
              title="Logout"
            >
              <LogOut size={14} className="text-rose-500" aria-hidden="true" />
              {railExpanded && <span>Logout</span>}
            </button>
          )}
        </div>
      </aside>

      {/* ========================================================================= */}
      {/* MAIN VIEWPORT WORKSPACE */}
      {/* ========================================================================= */}
      <main className="flex-1 flex flex-col min-h-0 min-w-0 overflow-hidden bg-slate-50 dark:bg-slate-950">
        
        {/* View Content */}
        {viewMode === "profile" && currentRole ? (
          <AdminProfilePage
            key={currentUserId}
            name={adminName}
            email={adminEmail}
            department={adminDepartment}
            workPhone={adminPhone}
            lastSignInAt={adminLastSignInAt}
            facilities={networkDraft?.places}
            emailChange={currentUserId ? {
              pendingEmail: pendingAdminEmail,
              request: async email => {
                const pending = await requestStaffEmailChange(supabase.auth, currentUserId, email);
                setPendingAdminEmail(pending);
                return pending;
              },
              verify: async (email, inbox, code) => {
                const complete = await verifyStaffEmailChange(supabase.auth, currentUserId, email, inbox, code);
                if (complete) {
                  setAdminEmail(email);
                  setPendingAdminEmail("");
                  setPersonnelRevision(revision => revision + 1);
                  setConnectionAttempt(attempt => attempt + 1);
                }
                return complete;
              },
            } : undefined}
            passwordChange={currentUserId ? {
              update: (password, code) =>
                verifyAndUpdateStaffPassword(supabase.auth, () => createEphemeralAuthClient().auth, currentUserId, password, code),
              sendCode: () =>
                sendStaffPasswordChangeCode(supabase.auth, () => createEphemeralAuthClient().auth, currentUserId),
            } : undefined}
            roleLabel={staffRoleLabel(currentRole)}
            onSave={async ({ name, department, workPhone }) => {
              const { error } = await supabase.auth.updateUser({ data: { full_name: name, department, work_phone: workPhone } });
              if (error) throw error;
              setPersonnelRevision(revision => revision + 1);
            }}
            staffAccounts={currentRole === "admin" && (
              <Suspense fallback={<p role="status" className="text-sm text-slate-600 dark:text-slate-400">Loading staff accounts…</p>}>
                <AdminAccountsPanel fetchAsAdmin={fetchAsAdmin} currentUserId={currentUserId} refreshKey={personnelRevision} departmentFacilities={networkDraft?.places} />
              </Suspense>
            )}
          />
        ) : viewMode === "visitors" && arrivalRole ? (
          <StaffVisitorsPanel key={`${currentUserId}:${arrivalRole}:${arrivalInboxFilter}`} initialFilter={arrivalInboxFilter}
            initialInbox={incomingVisitors.inbox}
            liveVisitIds={liveArrivalVisitIds}
            onLocate={locateArrival}
            liveFeedState={connectionState === "connected" ? hasLiveSnapshot ? "live" : "waiting" : "unavailable"}
            onOpenProfile={arrivalNotificationProps.onOpenProfile} refreshKey={arrivalListVersion}
            backLabel={isOfficerRole ? "Visitor Map" : "Analytics"}
            onBack={() => navigateToView(isOfficerRole ? "map" : "activity")} />
        ) : (viewMode === "simulator" && currentRole) || (viewMode === "builder" && isOfficerRole) ? (
          <div className="flex-1 min-h-0 overflow-hidden" id="admin_gps_simulator"><Suspense fallback={<p role="status" className="p-6">Loading GPS Simulator…</p>}><AdminGpsSimulator isDarkMode={isDarkMode} network={staffNetwork} loading={staffMapLoading} error={staffMapError} onOpenBuilder={canBuildMaps ? () => navigateToView("builder") : undefined} /></Suspense></div>
        ) : viewMode === "builder" && canBuildMaps ? (
          <div className="flex-1 min-h-0 overflow-hidden bg-slate-50 dark:bg-slate-950">
            <Suspense
              fallback={
                <div className="flex-1 h-full flex items-center justify-center bg-slate-50 dark:bg-slate-950 text-slate-500 text-sm font-medium">
                  Loading GIS Map Builder…
                </div>
              }
            >
              {networkDraft ? <AdminMapBuilder isDarkMode={isDarkMode} initialNetwork={networkDraft} onNetworkChange={onNetworkDraftChange} saveState={networkSaveState} onSaveStateChange={onNetworkSaveStateChange} onOpenSimulator={() => navigateToView("simulator")} /> : <p role="status" className="p-6">Loading your saved builder map…</p>}
            </Suspense>
          </div>
        ) : viewMode === "activity" ? (
          /* ======================================================================= */
          /* 2. ACTIVITY STREAM MODULE */
          /* ======================================================================= */
          <div className="admin-workspace flex-1 min-h-0 overflow-y-auto" id="admin_activity_workspace">
            <LiveActivityStream
                visitorArrivals={canViewAnalyticsArrivals(currentRole) ? <RecentVisitorArrivals key={`${currentUserId}:${arrivalRole}`} {...arrivalNotificationProps} liveVisitIds={liveArrivalVisitIds} onLocate={locateArrival} /> : undefined}
                onExportSnapshot={openVisitorExportPanel}
                onOpenNotifications={() => setShowNotificationHistory(true)}
                onOpenVisitorQr={openVisitorQrPanel}
                liveFeedState={connectionState === "connected" ? hasLiveSnapshot ? "live" : "waiting" : "unavailable"}
                liveAnalytics={<AdminLiveAnalytics activeCount={liveSessions.length} civilianCount={liveCivilianCount} outsideCount={liveOutsideBoundaryCount}
                  routeNoticeCount={analytics.routeNoticeCount} facilityAreas={analytics.facilityAreas}
                  feedState={connectionState === "connected" ? hasLiveSnapshot ? "live" : "waiting" : "unavailable"} />}
                reportDay={reportDay} onReportDayChange={setReportDay} dailyReport={dailyReport} sharedHistory={dailyHistory}
                expectedVisitors={buildExpectedVisitorsMetric(arrivalRole, incomingVisitors.inbox, incomingVisitors.error)}
                alerts={alerts}
                sessions={liveSessions}
                nowMs={operationsClock}
                loadPage={loadActivityPage}
                logSearch={logSearch}
                onLogSearchChange={setLogSearch}
                logCategory={logCategory}
                onLogCategoryChange={setLogCategory}
                onLocate={locateActivity}
                onOpenVisitor={openActivityVisit}
                activityVisits={activityVisits}
                visitorRecordsError={visitorLedgerError}
                onRefreshVisitorRecords={() => setVisitorLedgerRevision(revision => revision + 1)}
            />
          </div>
        ) : viewMode === "map" ? (
          /* ======================================================================= */
          /* 1. VISITOR MAP MODULE */
          /* ======================================================================= */
          <div className="admin-workspace flex-1 min-h-0 flex flex-col overflow-hidden" id="admin_map_workspace">
            <Suspense fallback={<p role="status" className="p-6">Loading the Map Builder network…</p>}>
              <VisitorNetworkMap network={staffNetwork} loading={staffMapLoading} error={staffMapError}
                sessions={liveSessions} locate={mapFocus} dark={isDarkMode} onOpenLobby={openLobbyPanel}
                onOpenRoadblocks={() => setIsRoadblocksPanelOpen(true)} onOpenVisitorQr={openVisitorQrPanel}
                onOpenNotifications={() => setShowNotificationHistory(true)}
                onOpenActivity={() => navigateToView("activity")} onOpenArrivals={() => openArrivalInbox(unreadArrivalsCount > 0 ? "unread" : "all")}
                arrivalMetric={arrivalMetric} totalToday={analytics.totalUsersToday} routeNoticeCount={analytics.routeNoticeCount}
                hasLiveSnapshot={hasLiveSnapshot} connected={connectionState === "connected"}
                selectedOverlay={selectedVisitorOverlay}
                onSelectVisitor={id => {
                  const session = liveSessions.find(item => item.sessionId === id);
                  if (session) openMapCredentials(session);
                }}
                renderLayout={map => <>
                  {arrivalRole && <VisitorMapArrivalNotice {...arrivalNotificationProps} />}
                  {/* Mobile Sub-Tab Controller Bar (< lg) */}
                  <div className="lg:hidden bg-slate-100 dark:bg-slate-800/80 p-1.5 border-b border-slate-200 dark:border-slate-800 flex gap-1 shrink-0">
                    <button
                      onClick={() => setMobileMapTab("map")}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        mobileMapTab === "map"
                          ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                      }`}
                    >
                      <Compass size={14} />
                      <span>Map Canvas</span>
                    </button>

                    <button
                      onClick={() => setMobileMapTab("list")}
                      className={`flex-1 py-1.5 px-3 rounded-lg text-xs font-bold flex items-center justify-center gap-1.5 transition-all cursor-pointer ${
                        mobileMapTab === "list"
                          ? "bg-white dark:bg-slate-900 text-indigo-600 dark:text-indigo-400 shadow-2xs"
                          : "text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200"
                      }`}
                    >
                      <Users size={14} />
                      <span>Visitors ({filteredSessions.length})</span>
                    </button>
                  </div>

                  <div className="flex flex-1 min-h-0 flex-col overflow-hidden lg:flex-row">

                    <AdminVisitorSidebar visibleOnPhone={mobileMapTab === "list"} activeCount={liveSessions.length} attentionCount={attentionCount}
                      hasLiveSnapshot={hasLiveSnapshot} connected={connectionState === "connected"} sessions={filteredSessions} search={trackerSearch} onSearch={setTrackerSearch}
                      movementCounts={movementCounts} movementFilter={selectedMovementFilter} onMovementFilterChange={setMovementFilter}
                      now={operationsClock} selectedId={selectedSession?.sessionId} onOpen={openMapCredentials}
                      onViewAlerts={() => navigateToView("activity")} onViewAll={() => navigateToView("visitors")} />

                    <div className={`min-w-0 min-h-0 flex-1 flex-col overflow-hidden ${mobileMapTab === "map" ? "flex" : "hidden lg:flex"}`}>
                      {/* MAP CANVAS VIEWPORT */}
                      <div className="relative isolate min-h-0 flex-1 overflow-hidden bg-slate-900">
                        <div className="absolute inset-0" id="admin_network_map">{map}</div>

                      </div>

                    </div>

                  </div>
                </>} />
            </Suspense>
          </div>
        ) : null}


      {credentials && (() => {
        const credentialsLiveSession =
          (credentials.visitId ? liveSessionsByVisitId.get(credentials.visitId) : undefined)
          ?? (credentials.sessionId ? liveSessions.find(session => session.sessionId === credentials.sessionId) : undefined);
        return (
          <VisitorProfilePanel
            key={credentials.visitId || credentials.sessionId}
            selection={credentials}
            onClose={() => setCredentials(null)}
            onViewed={arrivalRole ? onArrivalProfileViewed : undefined}
            onLocate={credentialsLiveSession ? () => {
              setCredentials(null);
              navigateToView("map");
              focusOnUser(credentialsLiveSession);
            } : undefined}
          />
        );
      })()}
      {selectedVisit && <VisitorActivityModal key={selectedVisit.key} entry={visitorEntries.find(entry => entry.key === selectedVisit.key) || selectedVisit} liveEvents={alerts} loadPage={loadVisitorPage} onClose={() => setSelectedVisit(null)} onOpenProfile={entry => { setSelectedVisit(null); setCredentials(entry); }} />}
      </main>
      <LogoutConfirmationDialog
        open={isLogoutDialogOpen}
        message="Are you sure you want to log out of the admin console?"
        onConfirm={confirmAdminLogout}
        onCancel={() => setIsLogoutDialogOpen(false)}
      />
    </div>
  );
}
