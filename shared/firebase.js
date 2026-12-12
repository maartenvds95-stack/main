// Firebase voor de bouwpagina's (tekenen, budget, planning): inloggen + projecten online bewaren.
// Firebase-project "Tekenen" (tekenen-4ec47). Projecten staan in bouwProjecten/{uid}/projecten.
// Deze webconfiguratie is openbaar; de beveiliging zit in de Firestore-regels (ieder ziet alleen zijn eigen projecten).
import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, doc, collection, getDoc, getDocs, writeBatch } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBNT6u9donKGO5Az3nVQPTk-hVc7CItLw4",
  authDomain: "tekenen-4ec47.firebaseapp.com",
  projectId: "tekenen-4ec47",
  storageBucket: "tekenen-4ec47.firebasestorage.app",
  messagingSenderId: "600382244481",
  appId: "1:600382244481:web:cb2165e6dfa2fcd4242f80",
  measurementId: "G-X88GWP4R8L"
};

const app = getApps().find(a => a.name === 'bouw') || initializeApp(firebaseConfig, 'bouw');
export const auth = getAuth(app);
export const db = getFirestore(app);
export { onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail, doc, collection, getDoc, getDocs, writeBatch };
