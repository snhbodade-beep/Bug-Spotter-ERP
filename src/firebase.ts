import { initializeApp, getApps, getApp } from "firebase/app";
import {
  browserLocalPersistence,
  createUserWithEmailAndPassword,
  getAuth,
  GoogleAuthProvider,
  onAuthStateChanged,
  sendPasswordResetEmail,
  setPersistence,
  signInWithEmailAndPassword,
  signInWithPopup,
  signOut,
  updateProfile,
  type User as FirebaseUser
} from "firebase/auth";
import {
  getFirestore,
  doc,
  getDocFromServer
} from "firebase/firestore";
import { getFunctions, httpsCallable } from "firebase/functions";
import { getDownloadURL, getStorage, ref, uploadBytes } from "firebase/storage";
import firebaseConfig from "../firebase-applet-config.json";

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

// CRITICAL: Always pass the provisioned named database ID from firebase-applet-config.json
export const db = getFirestore(app, firebaseConfig.firestoreDatabaseId);
export const auth = getAuth(app);
export const storage = getStorage(app);
export const functions = getFunctions(app, "asia-east1");
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });

if (typeof window !== "undefined") {
  setPersistence(auth, browserLocalPersistence).catch(() => {
    // fallback if persistence is unavailable in restricted storage context
  });
}

export const BOOTSTRAPPED_ADMIN_EMAIL = "snhbodade@gmail.com";

export enum OperationType {
  CREATE = "create",
  UPDATE = "update",
  DELETE = "delete",
  LIST = "list",
  GET = "get",
  WRITE = "write"
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid ?? null,
      email: auth.currentUser?.email ?? null,
      emailVerified: auth.currentUser?.emailVerified ?? null,
      isAnonymous: auth.currentUser?.isAnonymous ?? null,
      tenantId: auth.currentUser?.tenantId ?? null,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email
        })) || []
    },
    operationType,
    path
  };
  console.error("Firestore Error: ", JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export async function testConnection(): Promise<void> {
  try {
    await getDocFromServer(doc(db, "test", "connection"));
  } catch (error) {
    if (error instanceof Error && error.message.includes("the client is offline")) {
      console.error("Please check your Firebase configuration.");
    }
  }
}

if (typeof window !== "undefined") {
  testConnection();
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function signInWithEmail(email: string, password: string) {
  return signInWithEmailAndPassword(auth, email.trim(), password);
}

export async function registerWithEmail(name: string, email: string, password: string) {
  const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
  if (cred.user && name.trim()) {
    try {
      await updateProfile(cred.user, { displayName: name.trim() });
    } catch {
      // non-fatal if displayName profile update fails
    }
  }
  return cred;
}

export async function sendPasswordReset(email: string) {
  return sendPasswordResetEmail(auth, email.trim());
}

export async function logOutFirebase() {
  return signOut(auth);
}

export function mapFirebaseAuthError(err: unknown): string {
  const code = String((err as any)?.code || "");
  const message = String((err as any)?.message || "");

  switch (code) {
    case "auth/wrong-password":
    case "auth/invalid-credential":
    case "auth/invalid-login-credentials":
      return "Incorrect email or password. Please verify your credentials and try again.";
    case "auth/user-not-found":
      return "No account found for this email address.";
    case "auth/email-already-in-use":
      return "This email address is already registered. Please sign in or reset your password.";
    case "auth/weak-password":
      return "Weak password: please enter at least 6 characters.";
    case "auth/invalid-email":
      return "Please enter a valid email address.";
    case "auth/user-disabled":
      return "This account has been disabled in Firebase Authentication. Contact a Super Admin.";
    case "auth/too-many-requests":
      return "Too many unsuccessful attempts. Please wait a few minutes and try again.";
    case "auth/operation-not-allowed":
      return "Email/Password sign-in is not yet enabled in Firebase Console (Authentication -> Sign-in method). Enable Email/Password there or use Sign in with Google.";
    case "auth/popup-closed-by-user":
      return "Google sign-in popup was closed before completing authentication.";
    case "auth/cancelled-popup-request":
      return "";
    case "auth/network-request-failed":
      return "Network error contacting Firebase Authentication. Please check your connection.";
    default:
      return message || "Authentication failed. Please try again.";
  }
}

export { onAuthStateChanged };
export type { FirebaseUser };

export async function sha256Hex(value: string): Promise<string> {
  const normalized = value.trim().toLowerCase();
  const data = new TextEncoder().encode(normalized);
  const hashBuffer = await crypto.subtle.digest("SHA-256", data);
  return Array.from(new Uint8Array(hashBuffer))
    .map((b) => b.toString(16).padStart(2, "0"))
    .join("");
}

export function sanitizeStr(val: unknown, maxLen: number): string {
  return String(val ?? "").trim().slice(0, maxLen);
}

export function isValidFirestoreId(id: string): boolean {
  return typeof id === "string" && id.length >= 1 && id.length <= 128 && /^[a-zA-Z0-9_-]+$/.test(id);
}

export async function getAuthCustomClaims(forceRefresh = false): Promise<Record<string, any>> {
  const user = auth.currentUser;
  if (!user) return {};
  try {
    const res = await user.getIdTokenResult(forceRefresh);
    return (res.claims || {}) as Record<string, any>;
  } catch {
    return {};
  }
}

export { httpsCallable };

export async function uploadTeacherAsset(
  uid: string,
  kind: "photo" | "resume",
  file: File
): Promise<{ url: string; fileName: string; storageUploaded: boolean }> {
  const safeName = file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) || `${kind}-${Date.now()}`;
  const isPhoto = kind === "photo";
  const maxBytes = isPhoto ? 2 * 1024 * 1024 : 5 * 1024 * 1024;
  if (file.size > maxBytes) {
    throw new Error(
      isPhoto ? "Profile photo must be 2 MB or smaller." : "Resume file must be 5 MB or smaller."
    );
  }

  if (isPhoto && !file.type.startsWith("image/")) {
    throw new Error("Profile photo must be an image file (PNG, JPG, WEBP).");
  }

  if (!isPhoto) {
    const allowedDocs = [
      "application/pdf",
      "application/msword",
      "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
    ];
    const extOk = /\.(pdf|doc|docx)$/i.test(file.name);
    if (!allowedDocs.includes(file.type) && !extOk) {
      throw new Error("Resume must be a PDF, DOC, or DOCX document.");
    }
  }

  try {
    const path = `teachers/${uid}/${kind}/${Date.now()}_${safeName}`;
    const storageRef = ref(storage, path);
    const uploadPromise = uploadBytes(storageRef, file, {
      contentType: file.type || (isPhoto ? "image/png" : "application/pdf")
    }).then(() => getDownloadURL(storageRef));

    const timeoutPromise = new Promise<string>((_, reject) =>
      setTimeout(() => reject(new Error("Storage upload timed out")), 10000)
    );
    const downloadUrl = await Promise.race([uploadPromise, timeoutPromise]);
    return {
      url: downloadUrl.slice(0, 990),
      fileName: safeName,
      storageUploaded: true
    };
  } catch {
    // Graceful fallback if Firebase Storage bucket CORS/setup isn't initialized in preview
    return {
      url: "",
      fileName: safeName,
      storageUploaded: false
    };
  }
}

export const EXPENSE_RECEIPT_MAX_BYTES = 5 * 1024 * 1024;

export function validateExpenseReceiptFile(file: File): {
  isImage: boolean;
  isPdf: boolean;
  mimeType: string;
  safeName: string;
} {
  if (!file) {
    throw new Error("Please select a receipt file to upload.");
  }
  if (file.size > EXPENSE_RECEIPT_MAX_BYTES) {
    throw new Error("Receipt file must be 5 MB or smaller.");
  }

  const lowerName = file.name.toLowerCase();
  const isImage =
    file.type.startsWith("image/") || /\.(png|jpe?g|webp|gif|bmp)$/i.test(lowerName);
  const isPdf = file.type === "application/pdf" || /\.pdf$/i.test(lowerName);

  if (!isImage && !isPdf) {
    throw new Error("Receipt must be a PDF or image file (PDF, PNG, JPG, WEBP, GIF).");
  }

  const safeName =
    file.name.replace(/[^a-zA-Z0-9._-]/g, "_").slice(0, 120) ||
    `receipt-${Date.now()}.${isPdf ? "pdf" : "png"}`;

  const mimeType =
    file.type ||
    (isPdf
      ? "application/pdf"
      : lowerName.endsWith(".jpg") || lowerName.endsWith(".jpeg")
      ? "image/jpeg"
      : lowerName.endsWith(".webp")
      ? "image/webp"
      : lowerName.endsWith(".gif")
      ? "image/gif"
      : "image/png");

  return { isImage, isPdf, mimeType, safeName };
}

export async function uploadExpenseReceipt(
  expenseId: string,
  file: File
): Promise<{ url: string; fileName: string; mimeType: string }> {
  const { mimeType, safeName } = validateExpenseReceiptFile(file);
  const cleanId = isValidFirestoreId(expenseId) ? expenseId : `exp-${Date.now()}`;
  const path = `expenses/${cleanId}/${Date.now()}_${safeName}`;
  const storageRef = ref(storage, path);

  try {
    const uploadPromise = uploadBytes(storageRef, file, {
      contentType: mimeType
    }).then(() => getDownloadURL(storageRef));

    const timeoutPromise = new Promise<string>((_, reject) =>
      setTimeout(() => reject(new Error("Receipt upload timed out. Please check your connection and retry.")), 20000)
    );

    const downloadUrl = await Promise.race([uploadPromise, timeoutPromise]);
    return {
      url: downloadUrl.slice(0, 1990),
      fileName: safeName,
      mimeType
    };
  } catch (err: any) {
    const code = String(err?.code || "");
    if (code === "storage/unauthorized") {
      throw new Error(
        "Permission denied uploading receipt to Firebase Storage. Verify Storage rules are deployed for /expenses."
      );
    }
    if (code === "storage/bucket-not-found" || code === "storage/project-not-found") {
      throw new Error("Firebase Storage bucket is not initialized for this project.");
    }
    if (code === "storage/canceled") {
      throw new Error("Receipt upload was canceled.");
    }
    throw new Error(err?.message || "Failed to upload receipt to Firebase Storage.");
  }
}

