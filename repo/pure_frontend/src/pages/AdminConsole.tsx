import { useEffect, useState } from "react";
import { dal, type RuntimeConfig } from "../db/dal";
import type { PermissionOverrideRecord, SystemSettingRecord, UserRecord, UserRole } from "../db/schema";
import { WOGCError } from "../utils/errors";

type UserRow = UserRecord & { id: number };
type SettingRow = SystemSettingRecord & { id: number };
type OverrideRow = PermissionOverrideRecord & { id: number };

const roles: UserRole[] = ["administrator", "dispatcher", "facilitator", "operator", "viewer", "auditor"];
const ITERATIONS = 120000;

const toBase64 = (bytes: Uint8Array): string => {
  let output = "";
  for (let i = 0; i < bytes.length; i += 1) {
    output += String.fromCharCode(bytes[i]);
  }
  return btoa(output);
};

const hashPassword = async (password: string, salt: Uint8Array): Promise<string> => {
  const keyMaterial = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: "SHA-256",
      iterations: ITERATIONS,
      salt: salt.buffer.slice(salt.byteOffset, salt.byteOffset + salt.byteLength) as ArrayBuffer,
    },
    keyMaterial,
    256,
  );
  return toBase64(new Uint8Array(bits));
};

export default function AdminConsole(): JSX.Element {
  const [users, setUsers] = useState<UserRow[]>([]);
  const [settings, setSettings] = useState<SettingRow[]>([]);
  const [overrides, setOverrides] = useState<OverrideRow[]>([]);
  const [sessions, setSessions] = useState<Array<{ id: number; username: string; role: UserRole; createdAt: string; terminatedAt?: string }>>([]);
  const [toast, setToast] = useState<string | null>(null);
  const [runtimeConfig, setRuntimeConfig] = useState<RuntimeConfig | null>(null);
  const [configFile, setConfigFile] = useState<File | null>(null);

  const [newUser, setNewUser] = useState({ username: "", displayName: "", badgeId: "", role: "viewer" as UserRole, temporaryPassword: "" });
  const [settingDraft, setSettingDraft] = useState({ key: "", value: "" });
  const [overrideDraft, setOverrideDraft] = useState({ role: "viewer" as UserRole, scope: "", canRead: true, canWrite: false });

  const load = async (): Promise<void> => {
    try {
      const [userRows, settingRows, overrideRows, sessionRows] = await Promise.all([
        dal.listUsers(),
        dal.listSystemSettings(),
        dal.listPermissionOverrides(),
        dal.listSessions(),
      ]);
      const cfg = await dal.getPublicConfig();
      setUsers(userRows);
      setSettings(settingRows);
      setOverrides(overrideRows);
      setSessions(sessionRows);
      setRuntimeConfig(cfg);
    } catch (error) {
      if (error instanceof WOGCError) {
        setToast(`${error.code}: ${error.message}`);
      }
    }
  };

  useEffect(() => {
    void load();
  }, []);

  const createUser = async (): Promise<void> => {
    try {
      const existing = await dal.getUserForAuth(newUser.username);
      if (existing) {
        setToast("Username already exists.");
        return;
      }
      const salt = crypto.getRandomValues(new Uint8Array(16));
      const passwordHash = await hashPassword(newUser.temporaryPassword, salt);
      await dal.registerLocalUser({
        username: newUser.username,
        displayName: newUser.displayName,
        badgeId: newUser.badgeId,
        role: newUser.role,
        passwordHash,
        salt: toBase64(salt),
        iterations: ITERATIONS,
        mustResetPassword: true,
      });
      setToast("User created with temporary credential. First login requires password reset.");
      await load();
    } catch (error) {
      if (error instanceof WOGCError) {
        setToast(`${error.code}: ${error.message}`);
      }
    }
  };

  const saveSetting = async (): Promise<void> => {
    try {
      await dal.saveSystemSetting(settingDraft);
      setToast("System setting updated.");
      await load();
    } catch (error) {
      if (error instanceof WOGCError) {
        setToast(`${error.code}: ${error.message}`);
      }
    }
  };

  const saveOverride = async (): Promise<void> => {
    try {
      await dal.savePermissionOverride(overrideDraft);
      setToast("Permission override updated.");
      await load();
    } catch (error) {
      if (error instanceof WOGCError) {
        setToast(`${error.code}: ${error.message}`);
      }
    }
  };

  const terminateSession = async (sessionId: number): Promise<void> => {
    try {
      await dal.terminateSession(sessionId);
      setToast(`Session ${sessionId} terminated.`);
      await load();
    } catch (error) {
      if (error instanceof WOGCError) {
        setToast(`${error.code}: ${error.message}`);
      }
    }
  };

  const importConfig = async (): Promise<void> => {
    if (!configFile) {
      setToast("Choose a JSON config file first.");
      return;
    }
    try {
      const text = await configFile.text();
      const imported = await dal.importRuntimeConfig(text);
      setRuntimeConfig(imported);
      setToast(`Configuration imported (v${imported.version}).`);
      await load();
    } catch (error) {
      if (error instanceof WOGCError) {
        setToast(`${error.code}: ${error.message}`);
      }
    }
  };

  return (
    <main style={{ padding: "1rem", display: "grid", gap: "0.8rem" }}>
      <h2>Administrator Console</h2>
      {toast ? <p className="inline-error">{toast}</p> : null}

      <section className="card-grid">
        <article className="card">
          <h3>User Management</h3>
          <div className="row-wrap">
            <input placeholder="username" value={newUser.username} onChange={(event) => setNewUser((prev) => ({ ...prev, username: event.target.value }))} />
            <input placeholder="display name" value={newUser.displayName} onChange={(event) => setNewUser((prev) => ({ ...prev, displayName: event.target.value }))} />
            <input placeholder="badge id" value={newUser.badgeId} onChange={(event) => setNewUser((prev) => ({ ...prev, badgeId: event.target.value }))} />
            <input type="password" placeholder="temporary password" value={newUser.temporaryPassword} onChange={(event) => setNewUser((prev) => ({ ...prev, temporaryPassword: event.target.value }))} />
            <select value={newUser.role} onChange={(event) => setNewUser((prev) => ({ ...prev, role: event.target.value as UserRole }))}>
              {roles.map((role) => (
                <option key={role} value={role}>{role}</option>
              ))}
            </select>
            <button type="button" onClick={() => void createUser()}>Create User</button>
          </div>
          <table style={{ width: "100%" }}>
            <thead><tr><th>User</th><th>Role</th><th>Reset</th></tr></thead>
            <tbody>
              {users.map((user) => (
                <tr key={user.id}><td>{user.username}</td><td>{user.role}</td><td>{user.mustResetPassword ? "yes" : "no"}</td></tr>
              ))}
            </tbody>
          </table>
        </article>

        <article className="card">
          <h3>Operational Parameters</h3>
          <div className="row-wrap">
            <input value={settingDraft.key} onChange={(event) => setSettingDraft((prev) => ({ ...prev, key: event.target.value }))} />
            <input value={settingDraft.value} onChange={(event) => setSettingDraft((prev) => ({ ...prev, value: event.target.value }))} />
            <button type="button" onClick={() => void saveSetting()}>Save Setting</button>
          </div>
          <ul>
            {settings.map((setting) => (
              <li key={setting.id}><code>{setting.key}</code>: {setting.value}</li>
            ))}
          </ul>
          <h4>JSON Runtime Config Import</h4>
          <div className="row-wrap">
            <input type="file" accept="application/json" onChange={(event) => setConfigFile(event.target.files?.[0] ?? null)} />
            <button type="button" onClick={() => void importConfig()}>Import Config</button>
          </div>
          {runtimeConfig ? <pre style={{ whiteSpace: "pre-wrap" }}>{JSON.stringify(runtimeConfig, null, 2)}</pre> : null}
        </article>

        <article className="card">
          <h3>Permission Overrides</h3>
          <div className="row-wrap">
            <select value={overrideDraft.role} onChange={(event) => setOverrideDraft((prev) => ({ ...prev, role: event.target.value as UserRole }))}>
              {roles.map((role) => (
                <option key={role} value={role}>{role}</option>
              ))}
            </select>
            <input value={overrideDraft.scope} onChange={(event) => setOverrideDraft((prev) => ({ ...prev, scope: event.target.value }))} />
            <label><input type="checkbox" checked={overrideDraft.canRead} onChange={(event) => setOverrideDraft((prev) => ({ ...prev, canRead: event.target.checked }))} /> Read</label>
            <label><input type="checkbox" checked={overrideDraft.canWrite} onChange={(event) => setOverrideDraft((prev) => ({ ...prev, canWrite: event.target.checked }))} /> Write</label>
            <button type="button" onClick={() => void saveOverride()}>Save Override</button>
          </div>
          <ul>
            {overrides.map((override) => (
              <li key={override.id}>{override.role} / {override.scope} {"->"} R:{String(override.canRead)} W:{String(override.canWrite)}</li>
            ))}
          </ul>
        </article>

        <article className="card">
          <h3>Active Sessions</h3>
          <table style={{ width: "100%" }}>
            <thead><tr><th>User</th><th>Role</th><th>Started</th><th>Action</th></tr></thead>
            <tbody>
              {sessions.map((session) => (
                <tr key={session.id}>
                  <td>{session.username}</td>
                  <td>{session.role}</td>
                  <td>{new Date(session.createdAt).toLocaleString()}</td>
                  <td>{session.terminatedAt ? "terminated" : <button type="button" onClick={() => void terminateSession(session.id)}>Terminate</button>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </article>
      </section>
    </main>
  );
}
