import { getApp, getApps, initializeApp } from 'firebase/app';
import {
  doc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  persistentLocalCache,
  persistentMultipleTabManager,
  type Firestore,
} from 'firebase/firestore';
import firebaseConfig from '../../firebase-applet-config.json';

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);

let firestoreInstance: Firestore;
let cacheEnabled = false;

if (typeof window !== 'undefined' && typeof indexedDB !== 'undefined') {
  try {
    firestoreInstance = initializeFirestore(
      app,
      {
        localCache: persistentLocalCache({
          tabManager: persistentMultipleTabManager(),
        }),
      },
      firebaseConfig.firestoreDatabaseId
    );
    cacheEnabled = true;
  } catch {
    firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
    cacheEnabled = false;
  }
} else {
  firestoreInstance = getFirestore(app, firebaseConfig.firestoreDatabaseId);
}

export const db = firestoreInstance;
export const indexedDbCacheEnabled = cacheEnabled;

export const FIREBASE_PROJECT_ID = firebaseConfig.projectId;
export const FIRESTORE_DATABASE_ID = firebaseConfig.firestoreDatabaseId;

let currentWorkspaceId: string | null = null;

export function setActiveWorkspaceContext(workspaceId: string | null): void {
  currentWorkspaceId = workspaceId;
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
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
  path: string | null,
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: currentWorkspaceId,
      email: null,
      emailVerified: false,
      isAnonymous: true,
      tenantId: null,
      providerInfo: [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

export function parseFirestoreErrorInfo(message: string | undefined | null): FirestoreErrorInfo | null {
  if (!message || !message.startsWith('{')) return null;
  try {
    const parsed = JSON.parse(message) as Partial<FirestoreErrorInfo>;
    if (typeof parsed.error === 'string' && typeof parsed.operationType === 'string' && 'authInfo' in parsed) {
      return parsed as FirestoreErrorInfo;
    }
  } catch {
    // Not a structured FirestoreErrorInfo payload.
  }
  return null;
}

export function isFirestoreQuotaError(message: string): boolean {
  const lower = message.toLowerCase();
  return lower.includes('quota exceeded') || lower.includes('resource-exhausted');
}

export function isFirestoreOfflineError(error: unknown): boolean {
  const msg = error instanceof Error ? error.message.toLowerCase() : String(error).toLowerCase();
  return (
    msg.includes('client is offline') ||
    msg.includes('unavailable') ||
    msg.includes('network-request-failed') ||
    msg.includes('failed to fetch')
  );
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}

if (typeof window !== 'undefined') {
  void testConnection();
}
