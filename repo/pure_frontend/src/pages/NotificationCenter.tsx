import { type CSSProperties, useEffect, useMemo, useState } from "react";
import { useSelector } from "react-redux";
import ExportModal from "../components/ExportModal";
import { dal } from "../db/dal";
import type { NotificationRecord } from "../db/schema";
import type { RootState } from "../store";
import { usePermissions } from "../hooks/usePermissions";
import { useToast } from "../hooks/useToast";
import { maskBadgeIdForRole, maskNameForRole } from "../utils/masking";

type NotificationRow = NotificationRecord & { id: number };

export default function NotificationCenter(): JSX.Element {
  const userId = useSelector((state: RootState) => state.auth.userId);
  const { can } = usePermissions();
  const toast = useToast();
  const [rows, setRows] = useState<NotificationRow[]>([]);
  const [levelFilter, setLevelFilter] = useState<"all" | "info" | "warn" | "error">("all");
  const [categoryFilter, setCategoryFilter] = useState<"all" | NotificationRecord["category"]>("all");
  const [search, setSearch] = useState("");
  const [exportOpen, setExportOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const [recipientByUserId, setRecipientByUserId] = useState<Record<number, { username: string; badgeId: string }>>({});
  const [loading, setLoading] = useState(false);
  const role = useSelector((state: RootState) => state.auth.role);

  const filteredRows = useMemo(() => {
    const needle = search.trim().toLowerCase();
    return rows.filter((row) => {
      const level = row.level ?? "info";
      if (levelFilter !== "all" && level !== levelFilter) {
        return false;
      }
      if (categoryFilter !== "all" && row.category !== categoryFilter) {
        return false;
      }
      if (!needle) {
        return true;
      }
      return row.message.toLowerCase().includes(needle) || (row.eventType ?? "").toLowerCase().includes(needle);
    });
  }, [categoryFilter, levelFilter, rows, search]);

  const loadRows = async (): Promise<void> => {
    if (!userId) {
      return;
    }
    try {
      setLoading(true);
      const [items, unreadCount] = await Promise.all([dal.listNotifications(500, userId), dal.unreadNotificationCount(userId)]);
      setRows(items);
      setUnread(unreadCount);
      const lookup = await Promise.all(items.map(async (row) => {
        const user = await dal.getUserById(row.userId);
        if (!user) {
          return [row.userId, { username: `user-${row.userId}`, badgeId: "" }] as const;
        }
        return [row.userId, { username: user.username, badgeId: user.badgeId }] as const;
      }));
      setRecipientByUserId(Object.fromEntries(lookup));
    } catch (error) {
      toast.fromError(error, "Failed to load notifications.");
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void loadRows();
    const timer = setInterval(() => {
      void loadRows();
    }, 2500);
    return () => clearInterval(timer);
  }, [userId]);

  const markRead = async (notificationId: number): Promise<void> => {
    if (!userId) {
      return;
    }
    try {
      setLoading(true);
      await dal.markNotificationRead(notificationId, userId);
      await loadRows();
      toast.success("Notification marked as read.");
    } catch (error) {
      toast.fromError(error, "Failed to mark notification as read.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <main style={{ padding: "1rem", display: "grid", gap: "0.75rem" }}>
      <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: "0.5rem", flexWrap: "wrap" }}>
        <h2 style={{ margin: 0 }}>Notification Center</h2>
        <div style={{ display: "flex", gap: "0.5rem", alignItems: "center" }}>
          <span style={badgeStyle}>Unread: {unread}</span>
          <button type="button" onClick={() => setExportOpen(true)}>
            Encrypted Backup
          </button>
        </div>
      </header>

      <section style={{ display: "flex", gap: "0.5rem", flexWrap: "wrap" }}>
        <select value={levelFilter} onChange={(event) => setLevelFilter(event.target.value as typeof levelFilter)} style={inputStyle}>
          <option value="all">All Levels</option>
          <option value="info">Info</option>
          <option value="warn">Warn</option>
          <option value="error">Error</option>
        </select>
        <select value={categoryFilter} onChange={(event) => setCategoryFilter(event.target.value as typeof categoryFilter)} style={inputStyle}>
          <option value="all">All Categories</option>
          <option value="task_assignment">Task Assignment</option>
          <option value="equipment_alert">Equipment Alert</option>
          <option value="meeting_reminder">Meeting Reminder</option>
          <option value="system">System</option>
        </select>
        <input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search message/event" style={inputStyle} />
      </section>

      <section style={{ border: "1px solid #ced5de", borderRadius: "0.45rem", overflowX: "auto" }}>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead style={{ background: "#edf2f9" }}>
            <tr>
              <th style={th}>Time</th>
              <th style={th}>Channel</th>
              <th style={th}>Level</th>
              <th style={th}>Category</th>
              <th style={th}>Event</th>
              <th style={th}>Message</th>
              <th style={th}>Recipient</th>
              <th style={th}>Read</th>
            </tr>
          </thead>
          <tbody>
            {filteredRows.map((row) => (
              <tr key={row.id} style={{ background: "#ffffff" }}>
                <td style={td}>{new Date(row.createdAt).toLocaleString()}</td>
                <td style={td}>In-App</td>
                <td style={td}>{row.level ?? "info"}</td>
                <td style={td}>{row.category}</td>
                <td style={td}>{row.eventType ?? "manual"}</td>
                <td style={{ ...td, fontWeight: row.level === "error" ? 700 : 500 }}>{row.message}</td>
                <td style={td}>{`${maskNameForRole(recipientByUserId[row.userId]?.username ?? `user-${row.userId}`, role)} [${maskBadgeIdForRole(recipientByUserId[row.userId]?.badgeId, role)}]`}</td>
                <td style={td}>{can("notifications:mark_read") ? <button type="button" onClick={() => void markRead(row.id)} disabled={loading}>Mark Read</button> : "Read-only"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>

      {loading ? <p className="readonly-note">Loading notifications...</p> : null}

      {!can("notifications:mark_read") ? <p className="readonly-note">Read-only scope: you can view notifications but cannot mutate read state.</p> : null}

      <ExportModal open={exportOpen} onClose={() => setExportOpen(false)} />
    </main>
  );
}

const inputStyle: CSSProperties = {
  border: "1px solid #aab4c1",
  borderRadius: "0.4rem",
  padding: "0.45rem",
};

const badgeStyle: CSSProperties = {
  background: "#e0e7ff",
  color: "#312e81",
  border: "1px solid #c7d2fe",
  borderRadius: "999px",
  padding: "0.2rem 0.6rem",
  fontSize: "0.8rem",
  fontWeight: 700,
};

const th: CSSProperties = {
  textAlign: "left",
  padding: "0.45rem",
  borderBottom: "1px solid #dbe2eb",
};

const td: CSSProperties = {
  padding: "0.45rem",
  borderBottom: "1px solid #eef2f7",
  verticalAlign: "top",
};
