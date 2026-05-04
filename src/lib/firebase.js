import { initializeApp } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-app.js";
import { getAuth } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-auth.js";
import {
  getFirestore,
  initializeFirestore
} from "https://www.gstatic.com/firebasejs/10.12.5/firebase-firestore.js";
import { getStorage } from "https://www.gstatic.com/firebasejs/10.12.5/firebase-storage.js";

function getFirebaseConfig() {
  const config = window.PDFBUILDER_CONFIG?.firebase;
  return config && Object.values(config).every(Boolean) ? config : null;
}

export function initializeFirebase() {
  const firebaseConfig = getFirebaseConfig();

  if (!firebaseConfig) {
    return {
      status:
        "Firebase config is missing. Update src/config.js with your project values.",
      auth: null,
      db: null,
      storage: null
    };
  }

  const app = initializeApp(firebaseConfig);
  let db;

  try {
    // Avoid flaky HTTP/3/QUIC streaming behavior seen on some networks/browsers.
    db = initializeFirestore(app, {
      experimentalForceLongPolling: true,
      useFetchStreams: false
    });
  } catch {
    db = getFirestore(app);
  }

  return {
    status: "Firebase config loaded.",
    auth: getAuth(app),
    db,
    storage: getStorage(app)
  };
}
