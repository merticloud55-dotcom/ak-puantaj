// Firebase bağlantısı — esbuild ile app/src/assets/cloud.bundle.js dosyasına paketlenir
import { initializeApp } from 'firebase/app';
import {
  initializeAuth, indexedDBLocalPersistence, browserLocalPersistence, connectAuthEmulator,
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut,
  updatePassword, EmailAuthProvider, reauthenticateWithCredential
} from 'firebase/auth';
import {
  initializeFirestore, persistentLocalCache, persistentSingleTabManager, memoryLocalCache, connectFirestoreEmulator,
  doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, onSnapshot,
  query, where, deleteField, serverTimestamp, documentId
} from 'firebase/firestore';

const cfg = window.AKP_CONFIG || {};
const app = initializeApp(cfg.firebase);
const auth = initializeAuth(app, { persistence: [indexedDBLocalPersistence, browserLocalPersistence] });
let cache;
try { cache = persistentLocalCache({ tabManager: persistentSingleTabManager({ forceOwnership: true }) }); }
catch (e) { cache = memoryLocalCache(); }
const db = initializeFirestore(app, { localCache: cache, experimentalAutoDetectLongPolling: true });
if (cfg.emulator) {
  connectAuthEmulator(auth, 'http://' + cfg.emulator + ':9099', { disableWarnings: true });
  connectFirestoreEmulator(db, cfg.emulator, 8080);
}

window.FB = {
  app, auth, db,
  onAuthStateChanged, signInWithEmailAndPassword, createUserWithEmailAndPassword, signOut,
  updatePassword, EmailAuthProvider, reauthenticateWithCredential,
  doc, collection, getDoc, getDocs, setDoc, updateDoc, deleteDoc, writeBatch, onSnapshot,
  query, where, deleteField, serverTimestamp, documentId
};
