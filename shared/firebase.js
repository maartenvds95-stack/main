// Firebase voor de bouwpagina's (tekenen, budget, planning): inloggen + projecten online bewaren.
// Zelfde Firebase-project als de EMA-pagina. Deze webconfiguratie is openbaar; de beveiliging zit in de Firestore-regels.
import { initializeApp, getApps } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-app.js";
import { getAuth, onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-auth.js";
import { getFirestore, doc, collection, getDoc, getDocs, writeBatch } from "https://www.gstatic.com/firebasejs/12.13.0/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyBJ3guHYxUIGQ0VkN_W7S8eGLtZhdpkjYk",
  authDomain: "ema-af574.firebaseapp.com",
  projectId: "ema-af574",
  storageBucket: "ema-af574.firebasestorage.app",
  messagingSenderId: "759250028637",
  appId: "1:759250028637:web:e1bc13d1fd25f0b960e5b4",
  measurementId: "G-GLKEE0XJZG"
};

const app = getApps().find(a => a.name === 'bouw') || initializeApp(firebaseConfig, 'bouw');
export const auth = getAuth(app);
export const db = getFirestore(app);
export { onAuthStateChanged, signInWithEmailAndPassword, signOut, sendPasswordResetEmail, doc, collection, getDoc, getDocs, writeBatch };
