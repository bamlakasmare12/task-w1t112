import { createAsyncThunk, createSlice } from "@reduxjs/toolkit";
import { dal } from "../db/dal";
import type { UserRole } from "../db/schema";
import { WOGCError, ensureWOGCError } from "../utils/errors";

const PBKDF2_ITERATIONS = 120000;
const PBKDF2_HASH = "SHA-256";

const bytesToBase64 = (bytes: Uint8Array): string => {
  let output = "";
  for (let i = 0; i < bytes.length; i += 1) {
    output += String.fromCharCode(bytes[i]);
  }
  return btoa(output);
};

const base64ToBytes = (value: string): Uint8Array => {
  const bin = atob(value);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i += 1) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
};

const toArrayBuffer = (bytes: Uint8Array): ArrayBuffer => {
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
};

const derivePasswordHash = async (password: string, salt: Uint8Array, iterations: number): Promise<string> => {
  const keyMaterial = await crypto.subtle.importKey("raw", new TextEncoder().encode(password), "PBKDF2", false, ["deriveBits"]);
  const bits = await crypto.subtle.deriveBits(
    {
      name: "PBKDF2",
      hash: PBKDF2_HASH,
      iterations,
      salt: toArrayBuffer(salt),
    },
    keyMaterial,
    256,
  );
  return bytesToBase64(new Uint8Array(bits));
};

export type AuthState = {
  isAuthenticated: boolean;
  userId: number | null;
  username: string | null;
  displayName: string | null;
  role: UserRole | null;
  sessionId: number | null;
  mustResetPassword: boolean;
  status: "idle" | "loading" | "authenticated";
  error: ReturnType<WOGCError["toJSON"]> | null;
};

const initialState: AuthState = {
  isAuthenticated: false,
  userId: null,
  username: null,
  displayName: null,
  role: null,
  sessionId: null,
  mustResetPassword: false,
  status: "idle",
  error: null,
};

export const registerLocalUser = createAsyncThunk<
  { userId: number; username: string; displayName: string; role: UserRole },
  { username: string; displayName: string; temporaryPassword: string },
  { rejectValue: ReturnType<WOGCError["toJSON"]> }
>("auth/registerLocalUser", async (payload, thunkApi) => {
  try {
    const existing = await dal.getUserForAuth(payload.username);
    if (existing) {
      throw new WOGCError({
        code: "AUTH_EXISTS",
        message: "User already exists",
        context: { username: payload.username },
        retryable: false,
      });
    }

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const passwordHash = await derivePasswordHash(payload.temporaryPassword, salt, PBKDF2_ITERATIONS);
    const userId = await dal.registerLocalUser({
      username: payload.username,
      displayName: payload.displayName,
      passwordHash,
      salt: bytesToBase64(salt),
      iterations: PBKDF2_ITERATIONS,
      role: "viewer",
      mustResetPassword: true,
    });

    return { userId, username: payload.username, displayName: payload.displayName, role: "viewer" };
  } catch (error) {
    return thunkApi.rejectWithValue(
      ensureWOGCError(error, {
        code: "AUTH_REGISTER_FAIL",
        message: "Unable to register user",
        context: { username: payload.username },
        retryable: false,
      }).toJSON(),
    );
  }
});

export const loginLocalUser = createAsyncThunk<
  { userId: number; username: string; displayName: string | null; role: UserRole; sessionId: number | null; mustResetPassword: boolean },
  { username: string; password: string },
  { rejectValue: ReturnType<WOGCError["toJSON"]> }
>("auth/loginLocalUser", async (payload, thunkApi) => {
  try {
    const user = await dal.getUserForAuth(payload.username);
    if (!user || typeof user.id !== "number") {
      throw new WOGCError({
        code: "AUTH_INVALID",
        message: "Invalid username or password",
        context: { username: payload.username },
        retryable: false,
      });
    }

    const derived = await derivePasswordHash(payload.password, base64ToBytes(user.salt), user.iterations || PBKDF2_ITERATIONS);
    if (derived !== user.passwordHash) {
      throw new WOGCError({
        code: "AUTH_INVALID",
        message: "Invalid username or password",
        context: { username: payload.username },
        retryable: false,
      });
    }

    let sessionId: number | null = null;
    try {
      sessionId = await dal.createSession({
        userId: user.id,
        username: user.username,
        role: user.role,
      });
    } catch {
      sessionId = null;
    }

    return {
      userId: user.id,
      username: user.username,
      displayName: user.displayName ?? null,
      role: user.role,
      sessionId,
      mustResetPassword: Boolean(user.mustResetPassword),
    };
  } catch (error) {
    return thunkApi.rejectWithValue(
      ensureWOGCError(error, {
        code: "AUTH_LOGIN_FAIL",
        message: "Unable to log in",
        context: { username: payload.username },
        retryable: false,
      }).toJSON(),
    );
  }
});

export const resetPasswordAfterFirstLogin = createAsyncThunk<
  { userId: number },
  { userId: number; currentPassword: string; nextPassword: string },
  { rejectValue: ReturnType<WOGCError["toJSON"]> }
>("auth/resetPasswordAfterFirstLogin", async (payload, thunkApi) => {
  try {
    const user = await dal.getUserById(payload.userId);
    if (!user || typeof user.id !== "number") {
      throw new WOGCError({
        code: "USER_404",
        message: "User not found",
        context: { userId: payload.userId },
        retryable: false,
      });
    }

    const currentHash = await derivePasswordHash(payload.currentPassword, base64ToBytes(user.salt), user.iterations || PBKDF2_ITERATIONS);
    if (currentHash !== user.passwordHash) {
      throw new WOGCError({
        code: "AUTH_INVALID",
        message: "Current password is invalid",
        context: {},
        retryable: false,
      });
    }

    const salt = crypto.getRandomValues(new Uint8Array(16));
    const passwordHash = await derivePasswordHash(payload.nextPassword, salt, PBKDF2_ITERATIONS);
    await dal.updateUserPassword({
      userId: payload.userId,
      passwordHash,
      salt: bytesToBase64(salt),
      iterations: PBKDF2_ITERATIONS,
      mustResetPassword: false,
    });

    return { userId: payload.userId };
  } catch (error) {
    return thunkApi.rejectWithValue(
      ensureWOGCError(error, {
        code: "AUTH_RESET_FAIL",
        message: "Unable to reset password",
        context: {},
        retryable: false,
      }).toJSON(),
    );
  }
});

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    logout: () => ({ ...initialState }),
    idleLock: () => ({ ...initialState }),
    roleChanged: () => ({ ...initialState }),
    clearAuthError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder.addCase(registerLocalUser.pending, (state) => {
      state.status = "loading";
      state.error = null;
    });
    builder.addCase(registerLocalUser.fulfilled, (state, action) => {
      state.status = "idle";
      state.isAuthenticated = false;
      state.userId = action.payload.userId;
      state.username = action.payload.username;
      state.displayName = action.payload.displayName;
      state.role = action.payload.role;
      state.mustResetPassword = true;
    });
    builder.addCase(registerLocalUser.rejected, (state, action) => {
      state.status = "idle";
      state.error = ensureWOGCError(action.payload ?? action.error).toJSON();
    });

    builder.addCase(loginLocalUser.pending, (state) => {
      state.status = "loading";
      state.error = null;
    });
    builder.addCase(loginLocalUser.fulfilled, (state, action) => {
      state.status = "authenticated";
      state.isAuthenticated = true;
      state.userId = action.payload.userId;
      state.username = action.payload.username;
      state.displayName = action.payload.displayName;
      state.role = action.payload.role;
      state.sessionId = action.payload.sessionId;
      state.mustResetPassword = action.payload.mustResetPassword;
    });
    builder.addCase(loginLocalUser.rejected, (state, action) => {
      state.status = "idle";
      state.error = ensureWOGCError(action.payload ?? action.error).toJSON();
    });

    builder.addCase(resetPasswordAfterFirstLogin.pending, (state) => {
      state.status = "loading";
      state.error = null;
    });
    builder.addCase(resetPasswordAfterFirstLogin.fulfilled, (state) => {
      state.status = "authenticated";
      state.mustResetPassword = false;
    });
    builder.addCase(resetPasswordAfterFirstLogin.rejected, (state, action) => {
      state.status = "idle";
      state.error = ensureWOGCError(action.payload ?? action.error).toJSON();
    });
  },
});

export const { logout, idleLock, roleChanged, clearAuthError } = authSlice.actions;
export default authSlice.reducer;
